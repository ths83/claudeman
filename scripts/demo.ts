// Shows the page with a false setup, for a first look and for the images of the README.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRedactor } from '../src/redact.ts';
import { createScanner } from '../src/scan.ts';
import { createServer } from '../src/server.ts';
import type { Config } from '../src/types.ts';
import { startLive } from '../src/watch.ts';

const port = Number(process.env.PORT ?? 4502);
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claudeman-demo-')));
const home = path.join(root, 'demo');
const PLUGIN = '.claude/plugins/cache/market/test-kit/2.1.0';
const CLAUDE_PLUGIN = '.claude/plugins/cache/demo-official/page-kit/1.0.0';

const write = (file: string, content: string | object) => {
  const full = path.join(home, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
};

type Options = Record<string, string>;
const document = (name: string, description: string, options: Options, extra = '') => {
  const list = Object.entries(options).map(([syntax, text]) => `- \`${syntax}\`: ${text}`).join('\n');
  return `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\n# ${name}\n\n${description}\n${list && `\n## Options\n\n${list}\n`}`;
};
const skill = (folder: string, name: string, description: string, options: Options = {}) =>
  write(`${folder}/skills/${name}/SKILL.md`, document(name, description, options));
const command = (folder: string, name: string, description: string, options: Options = {}) =>
  write(`${folder}/commands/${name}.md`, document(name, description, options));
const agent = (folder: string, name: string, description: string, model = 'opus') =>
  write(`${folder}/agents/${name}.md`, document(name, description, {}, `model: ${model}\ntools: Read, Grep, Bash\n`));
const hookCommand = (event: string, command: string, matcher?: string) =>
  ({ [event]: [{ ...(matcher && { matcher }), hooks: [{ type: 'command', command }] }] });
const hook = (event: string, script: string, matcher?: string) => hookCommand(event, `~/.claude/hooks/${script}`, matcher);

function fillHome(): void {
  const user = '.claude';
  skill(user, 'release-notes', 'Write the release notes from the merged pull requests. Use it before each release.', {
    '<version>': 'Write the notes for this version.',
    draft: 'Show the notes, but do not save a file.',
    '--since <tag>': 'Start from this tag, not from the last release.',
    '--short': 'Write one line for each change.',
  });
  skill(user, 'explain-code', 'Explain a file or a function in simple words, with one diagram.', {
    '<file>': 'Explain this file.',
    'flow <function>': 'Show each step of one function.',
  });
  skill(user, 'tidy-imports', 'Sort the imports and remove the imports that no code uses.');
  command(user, 'standup', 'Give a summary of the work since yesterday.', { today: 'Show only the work of today.', week: 'Show the work of this week.' });
  agent(user, 'code-reviewer', 'Examines a change for bugs, missing tests and unclear names.');
  agent(user, 'docs-writer', 'Writes and corrects the documents of a project.', 'sonnet');

  const shop = 'Projects/web-shop/.claude';
  skill(shop, 'deploy', 'Deploy the shop, then examine the health of each page.', {
    staging: 'Deploy to the test server.',
    production: 'Deploy to the public server, after a confirmation.',
    rollback: 'Go back to the version before this one.',
    status: 'Show the version on each server. This changes nothing.',
  });
  skill(shop, 'add-product', 'Add a product with its photos, price and stock.', { '<name>': 'Add a product with this name.', '--hidden': 'Do not show the product in the shop.' });
  agent(shop, 'checkout-tester', 'Buys a test product in the browser and reports each problem.');
  write('Projects/web-shop/.mcp.json', { mcpServers: { 'shop-database': { command: 'shop-db' } } });

  const weather = 'Projects/weather-api/.claude';
  skill(weather, 'new-endpoint', 'Make an endpoint with its tests and its documentation.', { '<path>': 'The path of the endpoint, such as /v1/wind.', '--read-only': 'Make only a GET endpoint.' });
  agent(weather, 'api-designer', 'Compares each new endpoint with the rules of the API.');
  write(`${weather}/settings.json`, { hooks: hook('PostToolUse', 'format-python.sh', 'Edit|Write') });

  const photos = 'Projects/photo-library/.claude';
  skill(photos, 'import-photos', 'Import a folder of photos and find the duplicates.', { '<folder>': 'Import the photos from this folder.', '--dry-run': 'Show the result, but do not copy a file.' });
  command(photos, 'make-album', 'Make an album from a date or a place.', { '<date>': 'Use the photos of this day.', '<place>': 'Use the photos of this place.' });

  const game = 'code/puzzle-game/.claude';
  skill(game, 'new-level', 'Make a level and make sure that a player can complete it.', { easy: 'Use a maximum of 10 moves.', hard: 'Use 30 moves or more.' });
  agent(game, 'play-tester', 'Plays each level and measures its difficulty.');

  agent('code/garden-sensor/.claude', 'firmware-reviewer', 'Examines the firmware for memory and battery problems.');
  command('code/garden-sensor/.claude', 'flash', 'Put the firmware on the sensor.', { usb: 'Use the cable.', wireless: 'Use the network.' });

  write('.claude/settings.json', {
    enabledPlugins: { 'test-kit@market': true, 'page-kit@demo-official': true },
    hooks: { ...hook('SessionStart', 'show-branch.sh'), ...hook('PreToolUse', 'protect-main.sh', 'Bash'), ...hook('Stop', 'play-sound.sh') },
  });
  write('.cmuxterm/claude-settings/demo.json', {
    hooks: { ...hookCommand('SessionStart', 'cmux hooks claude session-start'), ...hookCommand('Stop', 'cmux hooks claude stop') },
  });
  write(`${PLUGIN}/.claude-plugin/plugin.json`, { name: 'test-kit', description: 'Skills and agents for good tests.' });
  skill(PLUGIN, 'write-tests', 'Write the tests for a change before the code.', { '<file>': 'Write the tests for this file.', '--unit': 'Write only unit tests.' });
  agent(PLUGIN, 'flaky-test-finder', 'Finds the tests that fail only sometimes.');
  write(`${CLAUDE_PLUGIN}/.claude-plugin/plugin.json`, { name: 'page-kit', description: 'Skills for clear pages.' });
  skill(CLAUDE_PLUGIN, 'page-design', 'Design a page with a clear layout.', { '<page>': 'Design this page.' });
  write('.claude/skills/synced/demo/make-slides/SKILL.md', document('make-slides', 'Make a set of slides from a document.', {}));
  write('.claude/plugins/known_marketplaces.json', {
    market: { source: { source: 'github', repo: 'demo/market' } },
    'demo-official': { source: { source: 'github', repo: 'anthropics/demo-plugins' } },
  });
  write('.claude/plugins/installed_plugins.json', {
    plugins: {
      'test-kit@market': [{ scope: 'user', installPath: path.join(home, PLUGIN), version: '2.1.0' }],
      'page-kit@demo-official': [{ scope: 'user', installPath: path.join(home, CLAUDE_PLUGIN), version: '1.0.0' }],
    },
  });
}

fillHome();
const config: Config = {
  home,
  claudeDir: path.join(home, '.claude'),
  stateFile: path.join(home, '.claude.json'),
  projectFolders: [path.join(home, 'Projects'), path.join(home, 'code')],
  managedSettings: '',
  appSettings: [{ name: 'cmux', dir: path.join(home, '.cmuxterm', 'claude-settings') }],
  notesPaths: [],
  port,
  problems: [],
};
const live = startLive(config, createScanner(config), (change) => app.broadcast(change));
const app = createServer(live.current, createRedactor(home));

process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit());
app.server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? `Another program uses port ${port}. Give a different port with PORT.` : `The server cannot start: ${error.code}`);
  process.exit(1);
});
app.server.listen(port, '127.0.0.1', () => {
  console.log(`claudeman demo: http://127.0.0.1:${port}`);
  console.log(`Change a file in ${home} to see a live update. Press Ctrl+C to stop.`);
});
