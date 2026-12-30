import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { asText, readFrontmatter } from './frontmatter.ts';
import { resolveOptions, type Notes } from './options.ts';
import { hasSecret } from './redact.ts';
import { findProjects, listDir, markdownFiles, newestJson, projectNames, skillFiles } from './sources.ts';
import type { Config, Item, Kind, Problem, ScanResult, Scope, Warning } from './types.ts';

type Json = Record<string, any>;
type Place = { scope: Scope; source: string; root: string; project?: string; disabled?: boolean; prefix?: string; fromClaude?: boolean };

export const hashText = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);
/** Two versions of one plugin share a note, because the note has a hash for each version. */
export const noteKey = (place: { scope: Scope; source: string }, name: string) =>
  `${place.source.replace(/ \(.*\)$/, '') || place.scope}/${name}`;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The owner of the repository is the test, because a list of marketplace names becomes out of date. */
export function isAnthropic(marketplace: unknown): boolean {
  const source = isObject(marketplace) && isObject(marketplace.source) ? marketplace.source : {};
  return /^anthropics\//i.test(asText(source.repo))
    || /^(?:https:\/\/|(?:ssh:\/\/)?git@)github\.com[/:]anthropics\//i.test(asText(source.url));
}

export function createScanner(config: Config): () => ScanResult {
  // A save can leave a half-written file for a moment. The last good value prevents an empty page.
  const lastGood = new Map<string, Json>();

  return function scan(): ScanResult {
    const items: Item[] = [];
    const problems: Problem[] = [...config.problems];
    const watchPaths = new Set<string>();
    let retry = false;

    const readJson = (file: string): Json => {
      let raw: string;
      try {
        raw = fs.readFileSync(file, 'utf8');
      } catch {
        lastGood.delete(file);
        return {};
      }
      try {
        const value: unknown = JSON.parse(raw);
        const json = isObject(value) ? value : {};
        lastGood.set(file, json);
        return json;
      } catch {
        retry = true;
        problems.push({ path: file, warning: 'json-invalid' });
        return lastGood.get(file) ?? {};
      }
    };

    const add = (kind: Kind, place: Place, file: string, name: string, rest: Partial<Item> & { key?: string } = {}) => {
      const { key = '', ...fields } = rest;
      items.push({
        id: hashText([kind, place.scope, place.source, file, name, key].join('\0')),
        kind, name, description: '', scope: place.scope, source: place.source,
        root: place.root, project: place.project ?? '', path: file,
        fromClaude: place.scope === 'synced' || place.fromClaude === true,
        status: place.disabled ? 'disabled' : 'active',
        invocation: '', options: [], meta: {}, warnings: [], hasBody: false, revision: '',
        ...fields,
      });
    };

    const notes: Notes = Object.assign({}, ...config.notesPaths.map(readJson));

    const addDocument = (kind: 'skill' | 'command' | 'agent', place: Place, file: string, fallback: string) => {
      let raw: string;
      try {
        raw = fs.readFileSync(file, 'utf8');
        const real = fs.realpathSync(file);
        if (real !== file) watchPaths.add(path.dirname(real));
      } catch {
        problems.push({ path: file, warning: 'read-failed' });
        return;
      }
      const { data, body, badStart } = readFrontmatter(raw);
      const warnings: Warning[] = [];
      if (badStart) warnings.push('frontmatter-start');
      if (hasSecret(raw)) warnings.push('secret-hidden');
      const name = (kind !== 'command' && asText(data.name)) || fallback;
      const firstLine = body.split('\n').find((l) => l.trim() && !/^(#|---|```|<)/.test(l.trim())) ?? '';
      const description = asText(data.description) || asText(firstLine).slice(0, 200);
      const starts = kind === 'skill' || kind === 'command';
      const automatic = asText(data['user-invocable']) === 'false';
      const hash = hashText(raw);
      const meta: Record<string, string> = {
        model: asText(data.model), effort: asText(data.effort), tools: asText(data.tools ?? data['allowed-tools']),
      };
      add(kind, place, file, name, {
        description, warnings, meta, hasBody: true, revision: hash,
        invocation: starts && !automatic ? `/${place.prefix ? `${place.prefix}:` : ''}${name}` : '',
        options: starts && !automatic
          ? resolveOptions({
              name, description, body, hash, hint: asText(data['argument-hint']),
              note: notes[noteKey(place, name)],
            })
          : [],
      });
      if (isObject(data.hooks)) addHooks(data.hooks, place, file);
    };

    const addHooks = (hooks: unknown, place: Place, file: string) => {
      if (!isObject(hooks)) return;
      for (const [event, groups] of Object.entries(hooks)) {
        if (!Array.isArray(groups)) continue;
        groups.forEach((group, g) => {
          if (!Array.isArray(group?.hooks)) return;
          group.hooks.forEach((hook: Json, h: number) => {
            const type = asText(hook?.type) || 'command';
            const command = type === 'command' ? asText(hook.command) : '';
            const script = command.match(/[\w.-]+\.(?:sh|mjs|cjs|js|ts|py|rb|cmd)\b/)?.[0];
            add('hook', place, file, script ?? `${event} ${type}`, {
              key: `${event}:${g}:${h}`,
              meta: { event, type, command, matcher: asText(group.matcher) },
            });
          });
        });
      }
    };

    const addMcp = (servers: unknown, place: Place, file: string, disabled: unknown = []) => {
      if (!isObject(servers)) return;
      for (const [name, server] of Object.entries(servers)) {
        const off = Array.isArray(disabled) && disabled.includes(name);
        add('mcp', { ...place, disabled: place.disabled || off }, file, name, {
          meta: { transport: asText(server?.type) || (server?.command ? 'stdio' : 'http') },
        });
      }
    };

    const addSettings = (file: string, place: Place): Json => {
      const settings = readJson(file);
      addHooks(settings.hooks, { ...place, disabled: place.scope === 'managed' && settings.disableAllHooks === true }, file);
      return settings;
    };

    const addFolder = (dir: string, place: Place) => {
      for (const file of skillFiles(path.join(dir, 'skills'))) addDocument('skill', place, file, path.basename(path.dirname(file)));
      for (const { file, name } of markdownFiles(path.join(dir, 'commands'))) addDocument('command', place, file, name);
      for (const { file, name } of markdownFiles(path.join(dir, 'agents'))) addDocument('agent', place, file, name);
    };

    const claude = config.claudeDir;
    const user: Place = { scope: 'user', source: '', root: claude };
    addFolder(claude, user);
    for (const file of skillFiles(path.join(claude, 'skills-disabled'))) {
      addDocument('skill', { ...user, disabled: true }, file, path.basename(path.dirname(file)));
    }
    const userSettings = addSettings(path.join(claude, 'settings.json'), user);
    const localSettings = addSettings(path.join(claude, 'settings.local.json'), user);
    if (config.managedSettings) addSettings(config.managedSettings, { scope: 'managed', source: '', root: path.dirname(config.managedSettings) });
    for (const { name, dir } of config.appSettings) {
      const file = newestJson(dir);
      if (file) addSettings(file, { scope: 'app', source: name, root: dir });
    }

    for (const account of listDir(path.join(claude, 'skills', 'synced'))) {
      if (!account.isDirectory() || account.name.startsWith('.')) continue;
      for (const file of skillFiles(path.join(claude, 'skills', 'synced', account.name))) {
        addDocument('skill', { scope: 'synced', source: '', root: path.join(claude, 'skills', 'synced'), prefix: 'anthropic-skills' }, file, path.basename(path.dirname(file)));
      }
    }

    const { stateFile } = config;
    const state = readJson(stateFile);
    const stateProjects: Json = isObject(state.projects) ? state.projects : {};
    addMcp(state.mcpServers, user, stateFile);

    const projects = findProjects(config, Object.keys(stateProjects));
    const names = projectNames(projects);
    const projectPlugins = new Map<string, Json>();
    const projectSwitch = new Map<string, unknown>();
    for (const project of projects) {
      const dir = path.join(project, '.claude');
      const place: Place = { scope: 'project', source: names.get(project)!, root: project };
      addFolder(dir, place);
      const shared = addSettings(path.join(dir, 'settings.json'), place);
      const local = addSettings(path.join(dir, 'settings.local.json'), place);
      projectPlugins.set(project, { ...shared.enabledPlugins, ...local.enabledPlugins });
      projectSwitch.set(project, local.disableAllHooks ?? shared.disableAllHooks);
      const mcpFile = path.join(project, '.mcp.json');
      const saved = stateProjects[project];
      addMcp(readJson(mcpFile).mcpServers, place, mcpFile, local.disabledMcpjsonServers ?? saved?.disabledMcpjsonServers);
      addMcp(saved?.mcpServers, place, stateFile, saved?.disabledMcpServers);
      watchPaths.add(project);
    }

    const userPlugins: Json = { ...userSettings.enabledPlugins, ...localSettings.enabledPlugins };
    const installed = readJson(path.join(claude, 'plugins', 'installed_plugins.json')).plugins;
    const marketplaces = readJson(path.join(claude, 'plugins', 'known_marketplaces.json'));
    for (const [id, installs] of Object.entries(isObject(installed) ? installed : {})) {
      if (!Array.isArray(installs)) continue;
      for (const install of installs) {
        const root = asText(install?.installPath);
        if (!root) continue;
        const plugin = id.split('@')[0]!;
        const project = install.scope === 'user' ? undefined : asText(install.projectPath);
        const enabled = (project ? projectPlugins.get(project)?.[id] : undefined) ?? userPlugins[id];
        const label = project ? `${plugin} (${names.get(project) ?? path.basename(project)})` : plugin;
        const place: Place = { scope: 'plugin', source: label, root, project: project ?? '', disabled: enabled !== true, prefix: plugin, fromClaude: isAnthropic(marketplaces[id.slice(id.lastIndexOf('@') + 1)]) };
        const manifestFile = path.join(root, '.claude-plugin', 'plugin.json');
        const manifest = readJson(manifestFile);
        add('plugin', place, manifestFile, plugin, {
          description: asText(manifest.description), meta: { version: asText(install.version) },
        });
        addFolder(root, place);
        for (const field of ['skills', 'commands', 'agents'] as const) {
          for (const extra of [manifest[field]].flat()) {
            if (typeof extra !== 'string' || path.resolve(root, extra) === path.join(root, field)) continue;
            const target = path.resolve(root, extra);
            if (field === 'skills') for (const file of skillFiles(target)) addDocument('skill', place, file, path.basename(path.dirname(file)));
            else if (target.endsWith('.md')) addDocument(field === 'agents' ? 'agent' : 'command', place, target, path.basename(target, '.md'));
            else for (const { file, name } of markdownFiles(target)) addDocument(field === 'agents' ? 'agent' : 'command', place, file, name);
          }
        }
        const hookFile = path.join(root, typeof manifest.hooks === 'string' ? manifest.hooks : 'hooks/hooks.json');
        addHooks(readJson(hookFile).hooks, place, hookFile);
        if (isObject(manifest.hooks)) addHooks(manifest.hooks.hooks ?? manifest.hooks, place, manifestFile);
        const mcpFile = path.join(root, '.mcp.json');
        const mcp = readJson(mcpFile);
        addMcp(mcp.mcpServers ?? mcp, place, mcpFile);
        addMcp(manifest.mcpServers, place, manifestFile);
      }
    }

    // This switch of the user has an effect on the hooks of all sources, but not on the managed hooks.
    // A project can set its own value, and that value has priority.
    for (const i of items) {
      if (i.kind !== 'hook' || i.scope === 'managed') continue;
      const own = projectSwitch.get(i.scope === 'project' ? i.root : i.project);
      if ((own ?? userSettings.disableAllHooks) === true) i.status = 'disabled';
    }

    // The same skill can come from two paths of one plugin. The id is then equal.
    const unique = [...new Map(items.map((i) => [i.id, i])).values()];
    return { items: unique, problems, watchPaths: [...watchPaths], retry };
  };
}
