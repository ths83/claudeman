// All text of the page is here, so that test/ste.test.ts can examine it.
export const KINDS = {
  skill: { label: 'Skills', one: 'Skill', about: 'Instructions that Claude loads for a type of work. You can also type the command.' },
  command: { label: 'Commands', one: 'Command', about: 'Prompts that you start with a slash.' },
  agent: { label: 'Agents', one: 'Agent', about: 'Specialists that do a task in their own context.' },
  hook: { label: 'Hooks', one: 'Hook', about: 'Scripts that run automatically when an event occurs.' },
  plugin: { label: 'Plugins', one: 'Plugin', about: 'Packages that add skills, agents and hooks.' },
  mcp: { label: 'MCP servers', one: 'MCP server', about: 'Connections that give more tools to Claude.' },
};

export const EVENTS = {
  SessionStart: 'When a session starts',
  SessionEnd: 'When a session ends',
  UserPromptSubmit: 'When you send a message',
  PreToolUse: 'Before Claude uses a tool',
  PostToolUse: 'After Claude uses a tool',
  Notification: 'When Claude sends a notification',
  Stop: 'When Claude completes a reply',
  SubagentStart: 'When an agent starts',
  SubagentStop: 'When an agent completes its task',
  PreCompact: 'Before Claude makes the context shorter',
  PermissionRequest: 'When Claude asks for a permission',
};

export const WARNINGS = {
  'frontmatter-start': 'The first line has text before the three dashes. Claude Code then ignores the settings of this file. Remove that text.',
  'secret-hidden': 'This file contains text that looks like a secret. The page does not show the full text. Move the secret out of the file.',
  'json-invalid': 'This file is not correct JSON. The page shows the last correct version.',
  'config-invalid': 'This configuration is not correct, so the app uses the default values. Correct the file, then start the app again.',
  'read-failed': 'The server cannot read this file. Examine its permissions.',
};

export const ORIGINS = {
  user: { one: 'Root', about: 'Your setup for all projects.' },
  project: { one: 'Project', about: 'Only for this project.' },
  plugin: { one: 'Plugin', about: 'From a plugin that you installed.' },
  synced: { one: 'claude.ai', about: 'Synchronized from your claude.ai account.' },
  managed: { one: 'Managed', about: 'From the administrator of this Mac.' },
};

export const SCOPES = {
  all: 'All',
  user: 'Root',
  synced: 'claude.ai',
  managed: 'Managed',
  projects: 'Projects',
  plugins: 'Plugins',
  allProjects: 'All projects',
  allPlugins: 'All plugins',
};

export const UI = {
  title: 'claudeman',
  search: 'Search',
  searchHint: 'Name or option',
  scope: 'Show',
  view: 'View',
  viewType: 'By type',
  viewProject: 'By project',
  shared: 'For all projects',
  sharedNote: 'Each project also uses the items of Root, claude.ai and the plugins.',
  mode: 'Color mode',
  modeAuto: 'Automatic',
  modeLight: 'Light',
  modeDark: 'Dark',
  problems: 'Problems',
  problemsAbout: 'Files that need your attention.',
  noProblems: 'There are no problems. All files are correct.',
  live: 'Live',
  offline: 'No connection. The page tries again automatically.',
  loading: 'The page loads your setup.',
  lastChange: 'Last change:',
  back: 'Back to the index',
  origin: 'Origin',
  copyPath: 'Copy the path',
  forProject: 'For the project',
  openPlugin: 'Show this plugin',
  synopsis: 'Synopsis',
  options: 'Options',
  description: 'Description',
  details: 'Details',
  files: 'File',
  fullText: 'Full text',
  contains: 'Contents',
  copy: 'Copy',
  copied: 'Copied:',
  copyFailed: 'The browser did not permit the copy. Select the text and copy it.',
  copyOption: 'Copy the command with this option:',
  noOptions: 'No declared options. You can add free text after the name.',
  stale: 'This description can be out of date, because the skill file changed.',
  automatic: 'Claude uses this skill automatically. You cannot start it with a command.',
  disabled: 'Disabled',
  noResults: 'No item contains this text.',
  nothing: 'There are no Claude Code items on this computer now. Add a skill, a command or an agent, and it appears here immediately.',
  noResultsScope: 'No item contains this text in the selected group.',
  clear: 'Clear the search and show all items',
  removed: 'This item is not available now. Someone removed the file or changed its name.',
  builtIn: 'Claude Code also has built-in skills, for example /code-review. They have no file, so this page cannot list them. Type / in Claude Code to see them.',
  help: 'Keys',
  close: 'Close',
};

export const META = {
  event: 'Event',
  matcher: 'Applies to',
  type: 'Type',
  command: 'Command',
  model: 'Model',
  effort: 'Effort',
  tools: 'Tools',
  transport: 'Transport',
  version: 'Version',
};

export const KEYS = [
  ['/', 'Go to the search field'],
  ['j', 'Go to the next item'],
  ['k', 'Go to the previous item'],
  ['v', 'Change the view'],
  ['Enter', 'Open the item'],
  ['Esc', 'Go back to the index'],
  ['?', 'Show the keys'],
];
