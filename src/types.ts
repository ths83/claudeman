export type Kind =
  | 'skill' | 'command' | 'agent' | 'hook' | 'plugin' | 'mcp';
export type Scope = 'user' | 'plugin' | 'synced' | 'project' | 'managed' | 'app';
export type Origin = 'notes' | 'declared' | 'text';
/** The page changes a code to a sentence. The server never sends file text in a warning. */
export type Warning = 'frontmatter-start' | 'secret-hidden' | 'json-invalid' | 'read-failed' | 'config-invalid';

export type Option = { syntax: string; description: string; origin: Origin; stale: boolean };

export type Item = {
  id: string;
  kind: Kind;
  name: string;
  description: string;
  scope: Scope;
  /** The plugin name, the project name, the app name, or an empty string. */
  source: string;
  /** The folder that the item comes from: `~/.claude`, the project folder or the plugin folder. */
  root: string;
  /** The project folder, for a plugin that is installed for one project only. */
  project: string;
  path: string;
  /** True for an item of claude.ai, or of a plugin from an Anthropic marketplace. */
  fromClaude: boolean;
  status: 'active' | 'disabled';
  /** The text that the user types, or an empty string when the user cannot start the item. */
  invocation: string;
  options: Option[];
  meta: Record<string, string>;
  warnings: Warning[];
  hasBody: boolean;
  /** A hash of the file, so that a change in the full text is also a change of the item. */
  revision: string;
};

export type Problem = { path: string; warning: Warning };
export type ScanResult = { items: Item[]; problems: Problem[]; watchPaths: string[]; retry: boolean };

export type Config = {
  home: string;
  /** `~/.claude`, or the folder that CLAUDE_CONFIG_DIR gives. */
  claudeDir: string;
  stateFile: string;
  projectFolders: string[];
  managedSettings: string;
  /** Folders with the settings files that an app gives to Claude Code with `--settings`. */
  appSettings: { name: string; dir: string }[];
  /** A note in a later file has priority. */
  notesPaths: string[];
  port: number;
  problems: Problem[];
};
