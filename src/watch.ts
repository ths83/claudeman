import fs from 'node:fs';
import path from 'node:path';
import type { Config, Item, ScanResult } from './types.ts';

const DEBOUNCE_MS = 150;
const RETRY_MS = 250;
const BACKSTOP_MS = 60_000;
const STATE_FILE_MS = 300;

const USER_ENTRIES = new Set([
  'skills', 'skills-disabled', 'commands', 'agents', 'settings.json', 'settings.local.json',
]);
const IGNORED = /(^|\/)(node_modules|\.git|\.worktrees|\.in_use|\.staging|\.trash)(\/|$)/;
const PROJECT_FILE = /(^|\/)(\.claude(\/|$)|\.mcp\.json$)/;

const isInside = (file: string, dir: string) => file === dir || file.startsWith(dir + path.sep);

export function isRelevant(file: string, config: Config, links: Iterable<string> = []): boolean {
  if (IGNORED.test(file)) return false;
  if (config.notesPaths.includes(file)) return true;
  if (config.appSettings.some(({ dir }) => file === dir || (path.dirname(file) === dir && file.endsWith('.json')))) return true;
  for (const link of links) if (isInside(file, link)) return true;
  const claude = config.claudeDir;
  if (isInside(file, claude)) {
    const [first, second] = path.relative(claude, file).split(path.sep);
    return USER_ENTRIES.has(first!) || (first === 'plugins' && (second === 'installed_plugins.json' || second === 'cache'));
  }
  return PROJECT_FILE.test(file);
}

export type Change = { added: string[]; changed: string[]; removed: string[] };

export function diff(before: Item[], after: Item[]): Change {
  const old = new Map(before.map((i) => [i.id, JSON.stringify(i)]));
  const change: Change = { added: [], changed: [], removed: [] };
  for (const item of after) {
    const value = old.get(item.id);
    if (value === undefined) change.added.push(item.id);
    else if (value !== JSON.stringify(item)) change.changed.push(item.id);
    old.delete(item.id);
  }
  change.removed = [...old.keys()];
  return change;
}

/** Claude Code writes ~/.claude.json all the time, but only these parts change the page. */
function stateKey(file: string): string {
  try {
    const { mcpServers, projects } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return JSON.stringify([mcpServers, Object.entries(projects ?? {}).map(([name, p]: [string, any]) =>
      [name, p?.mcpServers, p?.disabledMcpServers, p?.disabledMcpjsonServers])]);
  } catch {
    return '';
  }
}

export type Live = { current: () => ScanResult; close: () => void };

export function startLive(config: Config, scan: () => ScanResult, onChange: (change: Change) => void): Live {
  let result = scan();
  let timer: NodeJS.Timeout | undefined;
  let due = Infinity;
  const watchers = new Map<string, fs.FSWatcher>();
  let links: string[] = [];
  const { stateFile } = config;
  let state = stateKey(stateFile);
  let stateTimer: NodeJS.Timeout | undefined;

  const checkState = () => {
    stateTimer = undefined;
    const next = stateKey(stateFile);
    if (next === state) return;
    state = next;
    schedule(0);
  };

  const schedule = (ms: number) => {
    const at = Date.now() + ms;
    // A burst of events must not move the scan later and later.
    if (at >= due) return;
    clearTimeout(timer);
    due = at;
    timer = setTimeout(run, ms);
  };

  const appRoots = config.appSettings.map(({ dir }) => path.dirname(dir));
  // Each folder has one watcher only, so all folders use this handler.
  const onFile = (file: string) => {
    if (file === stateFile) stateTimer ??= setTimeout(checkState, STATE_FILE_MS);
    // The first start of Claude Code or of an app makes its folder, and it has no watcher before that.
    const isNew = (file === config.claudeDir && !watchers.has(`true:${file}`)) || (appRoots.includes(file) && !watchers.has(`false:${file}`));
    if (isNew || isRelevant(file, config, links)) schedule(DEBOUNCE_MS);
  };

  const watch = (dir: string, recursive: boolean) => {
    const key = `${recursive}:${dir}`;
    if (watchers.has(key) || !fs.existsSync(dir)) return;
    try {
      const watcher = fs.watch(dir, { recursive }, (_event, name) => onFile(name ? path.join(dir, name) : dir));
      watcher.on('error', () => {
        watcher.close();
        watchers.delete(key);
      });
      watchers.set(key, watcher);
    } catch {
      // The scan at each minute finds the changes in a folder that has no watcher.
    }
  };

  const update = () => {
    const claude = config.claudeDir;
    watch(claude, true);
    for (const folder of config.projectFolders) watch(folder, true);
    for (const file of config.notesPaths) watch(path.dirname(file), false);
    for (const { dir } of config.appSettings) for (const d of [dir, path.dirname(dir)]) watch(d, false);
    for (const dir of [path.dirname(stateFile), config.home]) watch(dir, false);
    // FSEvents gives the real path only, so a linked skill needs its target in the filter.
    links = result.watchPaths.filter((p) => !fs.existsSync(path.join(p, '.claude')) && fs.existsSync(path.join(p, 'SKILL.md')));
    for (const dir of result.watchPaths) {
      if (!config.projectFolders.some((f) => isInside(dir, f)) && !isInside(dir, claude) && !isInside(config.home, dir)) watch(dir, true);
    }
  };

  function run() {
    timer = undefined;
    due = Infinity;
    const next = scan();
    const change = diff(result.items, next.items);
    const sameProblems = JSON.stringify(result.problems) === JSON.stringify(next.problems);
    result = next;
    update();
    if (next.retry && !sameProblems) schedule(RETRY_MS);
    if (!sameProblems || change.added.length || change.changed.length || change.removed.length) onChange(change);
  }

  update();
  const backstop = setInterval(run, BACKSTOP_MS);
  return {
    current: () => result,
    close: () => {
      clearInterval(backstop);
      clearTimeout(timer);
      clearTimeout(stateTimer);
      for (const w of watchers.values()) w.close();
    },
  };
}
