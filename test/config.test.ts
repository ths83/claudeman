import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { buildPlist, servicePaths } from '../scripts/service.ts';
import { loadConfig } from '../src/config.ts';
import { createRedactor } from '../src/redact.ts';
import { createScanner } from '../src/scan.ts';
import { projectNames } from '../src/sources.ts';
import { makeFixture, skill, type Fixture } from './fixture.ts';

let f: Fixture;
let home: string;
beforeEach(() => { f = makeFixture(); home = f.config.home; });
afterEach(() => f.remove());
const CONFIG = '.config/claudeman/config.json';
const names = (env: NodeJS.ProcessEnv = {}) =>
  createScanner({ ...loadConfig(env, home), managedSettings: '' })().items.map((i) => i.name).sort();

test('without a configuration, the app finds the usual folders one time each', () => {
  f.write('code/two/.claude/agents/b.md', skill('b', 'B.'));
  f.write('Projects/one/.claude/agents/a.md', skill('a', 'A.'));
  const config = loadConfig({}, home);
  assert.deepEqual(config.projectFolders.map((p) => path.basename(p)), ['Projects', 'code']);
  assert.equal(config.port, 4500);
  assert.deepEqual(config.problems, []);
  assert.deepEqual(names(), ['a', 'b']);
});

test('the configuration selects the folders and the port, and PORT has priority', () => {
  f.write('Projects/one/.claude/agents/a.md', skill('a', 'A.'));
  f.write('mine/x/three/.claude/agents/c.md', skill('c', 'C.'));
  f.write(CONFIG, { projectFolders: ['~/mine', '~/absent'], port: 4600 });
  assert.deepEqual(names(), ['c']);
  assert.equal(loadConfig({}, home).port, 4600);
  assert.equal(loadConfig({ PORT: '4700' }, home).port, 4700);
  assert.throws(() => loadConfig({ PORT: 'x' }, home), /PORT must be/);
});

test('an incorrect configuration gives a problem and the default values', () => {
  for (const bad of ['{ "port": ', { port: 'x' }, { projectFolders: 'code' }]) {
    f.write(CONFIG, bad);
    const config = loadConfig({}, home);
    assert.equal(config.port, 4500);
    assert.equal(config.projectFolders.length, 1);
    assert.deepEqual(createScanner(config)().problems.map((p) => p.warning), ['config-invalid']);
  }
});

test('CLAUDE_CONFIG_DIR moves the Claude folder and its state file', () => {
  f.write('.claude/skills/old/SKILL.md', skill('old', 'Old.'));
  f.write('.claude-work/skills/work/SKILL.md', skill('work', 'Work.'));
  f.write('.claude-work/.claude.json', { mcpServers: { db: { command: 'x' } } });
  assert.deepEqual(names({ CLAUDE_CONFIG_DIR: path.join(home, '.claude-work') }), ['db', 'work']);
});

test('the note of the user has priority over the note of the app', () => {
  f.write('.claude/skills/s/SKILL.md', skill('s', 'S.'));
  const scan = createScanner(f.config);
  const hashes = [scan().items[0]!.revision];
  const note = (description: string) => ({ 'user/s': { hashes, options: [{ syntax: 'x', description }] } });
  fs.writeFileSync(f.config.notesPaths[0]!, JSON.stringify(note('App.')));
  assert.equal(scan().items[0]!.options[0]!.description, 'App.');
  f.write('.config/claudeman/notes.json', note('User.'));
  assert.equal(scan().items[0]!.options[0]!.description, 'User.');
});

test('projects with equal folder names get different names', () => {
  assert.deepEqual([...projectNames(['/w/a/x/app', '/w/b/x/app', '/w/c/app', '/w/site']).values()].sort(), ['a/x/app', 'b/x/app', 'c/app', 'site']);
});

test('the mask is correct for each type of user name', () => {
  const mask = (user: string, text: string) => createRedactor(`/Users/${user}`).text(text);
  assert.equal(mask('claude', '/Users/claude/.claude/skills and /claude-api'), '~/.claude/skills and /claude-api');
  assert.equal(mask('bob', '/Users/bob/x, /Users/bobby/x, -Users-bob-code, bobsled'), '~/x, /Users/bobby/x, -Users-user-code, bobsled');
  assert.equal(mask('longname', 'https://x.test/longname'), 'https://x.test/user');
});

test('the service keeps the port and the Claude folder', () => {
  const plist = buildPlist(servicePaths('/repo', home), '/bin/node', { PORT: '4600', CLAUDE_CONFIG_DIR: '/a&b', SECRET: 'no' });
  assert.match(plist, /<key>PORT<\/key>\s*<string>4600<\/string>/);
  assert.match(plist, /<string>\/a&amp;b<\/string>/);
  assert.doesNotMatch(plist, /SECRET/);
});
