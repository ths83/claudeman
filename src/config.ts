import fs from 'node:fs';
import path from 'node:path';
import type { Config } from './types.ts';

const DEFAULT_PORT = 4500;
const USUAL_FOLDERS = ['Projects', 'projects', 'code', 'Code', 'dev', 'Developer', 'src', 'repos', 'work', 'workspace'];
const MANAGED: Partial<Record<NodeJS.Platform, string>> = {
  darwin: '/Library/Application Support/ClaudeCode/managed-settings.json',
  linux: '/etc/claude-code/managed-settings.json',
};

const isPort = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0 && Number(value) < 65_536;
const isFolders = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string' && v !== '');

/** Two names can be one folder, because the usual file system of macOS ignores the case of letters. */
function existingFolders(folders: string[]): string[] {
  const found = new Map<string, string>();
  for (const folder of folders) {
    try {
      const real = fs.realpathSync.native(folder);
      if (fs.statSync(real).isDirectory() && !found.has(real)) found.set(real, real === folder ? folder : matchCase(folder, real));
    } catch {
      // A folder that does not exist now has no projects.
    }
  }
  return [...found.values()];
}

/** Keeps the path of a link, but uses the letters that the disk has. */
const matchCase = (folder: string, real: string) => (folder.toLowerCase() === real.toLowerCase() ? real : folder);

/** The values for one user. The environment has priority over `~/.config/claudeman/config.json`. */
export function loadConfig(env: NodeJS.ProcessEnv, home: string, platform = process.platform): Config {
  const own = path.join(home, '.config', 'claudeman');
  const file = path.join(own, 'config.json');
  const absolute = (folder: string) => path.resolve(home, folder.replace(/^~(?=\/|$)/, home));
  const problems: Config['problems'] = [];

  let saved: { projectFolders?: unknown; port?: unknown } = {};
  try {
    saved = Object(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') problems.push({ path: file, warning: 'config-invalid' });
  }
  const goodFolders = isFolders(saved.projectFolders) ? saved.projectFolders : undefined;
  const goodPort = isPort(saved.port) ? saved.port : undefined;
  if ((saved.projectFolders !== undefined && !goodFolders) || (saved.port !== undefined && !goodPort)) {
    problems.push({ path: file, warning: 'config-invalid' });
  }
  if (env.PORT && !isPort(Number(env.PORT))) throw new Error('PORT must be a number from 1 to 65535.');

  const claudeDir = env.CLAUDE_CONFIG_DIR ? absolute(env.CLAUDE_CONFIG_DIR) : path.join(home, '.claude');
  return {
    home,
    claudeDir,
    // Claude Code keeps this file beside ~/.claude, but inside a folder that CLAUDE_CONFIG_DIR gives.
    stateFile: path.join(env.CLAUDE_CONFIG_DIR ? claudeDir : home, '.claude.json'),
    projectFolders: existingFolders((goodFolders ?? USUAL_FOLDERS).map(absolute)),
    managedSettings: MANAGED[platform] ?? '',
    appSettings: [{ name: 'cmux', dir: path.join(home, '.cmuxterm', 'claude-settings') }],
    notesPaths: [path.resolve(import.meta.dirname, '../notes/options.json'), path.join(own, 'notes.json')],
    port: env.PORT ? Number(env.PORT) : goodPort ?? DEFAULT_PORT,
    problems,
  };
}
