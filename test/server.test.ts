import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createRedactor } from '../src/redact.ts';
import { createScanner, isAnthropic } from '../src/scan.ts';
import { createServer, type AppServer } from '../src/server.ts';
import type { Item, ScanResult } from '../src/types.ts';
import { diff, isRelevant, startLive, type Live } from '../src/watch.ts';
import { fillFixture, makeFixture, SECRETS, skill } from './fixture.ts';

const fixture = makeFixture();
const { config, write } = fixture;
let app: AppServer;
let live: Live;
let port = 0;
const sent: string[] = [];

type Answer = { status: number; body: string };
const get = (url: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<Answer>((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c)).on('end', () => resolve({ status: res.statusCode!, body }));
    }).on('error', reject).end();
  });
const items = async (): Promise<Item[]> => JSON.parse((await get('/api/items')).body).items;
const find = (list: Item[], name: string, source = '') => list.find((i) => i.name === name && i.source === source);

async function waitFor(check: () => Promise<unknown>, ms = 3000): Promise<number> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await check()) return Date.now() - start;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('The change did not appear.');
}

before(async () => {
  fillFixture(fixture);
  live = startLive(config, createScanner(config), (change) => {
    sent.push(JSON.stringify(change));
    app.broadcast(change);
  });
  app = createServer(live.current, createRedactor(config.home));
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  port = (app.server.address() as AddressInfo).port;
});
after(() => {
  live.close();
  app.server.closeAllConnections();
  app.server.close();
  fixture.remove();
});

test('the scan finds each source and ignores the work folders', async () => {
  const list = await items();
  assert.equal(find(list, 'asleep')?.status, 'disabled');
  assert.equal(find(list, 'old'), undefined);
  assert.equal(list.filter((i) => i.name === 'docs').length, 1);
  assert.equal(find(list, 'docs')?.invocation, '/anthropic-skills:docs');
  assert.equal(find(list, 'go:fast')?.invocation, '/go:fast');
  assert.equal(find(list, 'hammer', 'tools')?.description, 'Version 2.0.0.');
  assert.equal(find(list, 'hammer', 'tools (shop)')?.description, 'Version 1.0.0.');
  assert.equal(find(list, 'idle', 'off')?.status, 'disabled');
  assert.equal(find(list, 'seller', 'shop')?.meta.model, 'opus');
  assert.equal(find(list, 'seller', 'shop')?.description, 'Sells: all day');
  assert.deepEqual(find(list, 'bad', 'shop')?.warnings, ['frontmatter-start']);
  assert.ok(find(list, 'shopdb', 'shop'));
  assert.equal(list.some((i) => i.path.endsWith('settings.json') && i.kind !== 'hook'), false);
  assert.equal(list.some((i) => i.source === 'app' || i.path.endsWith('CLAUDE.md')), false);
});

test('each item gives its origin', async () => {
  const list = await items();
  const origin = (name: string, source = '') => {
    const i = find(list, name, source)!;
    return [i.scope, i.root, i.project];
  };
  const cache = '~/.claude/plugins/cache/market/tools';
  assert.deepEqual(origin('plain'), ['user', '~/.claude', '']);
  assert.deepEqual(origin('seller', 'shop'), ['project', '~/Projects/shop', '']);
  assert.deepEqual(origin('hammer', 'tools'), ['plugin', `${cache}/2.0.0`, '']);
  assert.deepEqual(origin('hammer', 'tools (shop)'), ['plugin', `${cache}/1.0.0`, '~/Projects/shop']);
  assert.ok(list.every((i) => i.root));
});

test('each item shows if it comes from Claude', async () => {
  const list = await items();
  const from = (name: string, source = '') => find(list, name, source)?.fromClaude;
  for (const [name, source] of [['docs', ''], ['helper', 'helper'], ['assist', 'helper'], ['helperdb', 'helper']]) assert.equal(from(name!, source), true, name);
  for (const [name, source] of [['plain', ''], ['seller', 'shop'], ['tools', 'tools'], ['hammer', 'tools (shop)'], ['idle', 'off'], ['fan', 'fan']]) assert.equal(from(name!, source), false, name);
  assert.equal((await get('/api/items')).body.includes('false-market'), false);
});

test('the address of a marketplace gives its owner', () => {
  for (const url of ['https://github.com/anthropics/x.git', 'git@github.com:anthropics/x.git', 'ssh://git@github.com/anthropics/x']) assert.equal(isAnthropic({ source: { url } }), true, url);
  for (const url of ['https://github.com/anthropics-fan/x', 'https://evil.test/github.com/anthropics/x', 'https://notgithub.com/anthropics/x']) assert.equal(isAnthropic({ source: { url } }), false, url);
  assert.equal(isAnthropic(undefined), false);
});

test('no answer contains a secret or personal data', async () => {
  const list = await items();
  const bodies = [(await get('/api/items')).body];
  for (const i of list) bodies.push((await get(`/api/items/${i.id}`)).body);
  bodies.push(...sent);
  const all = bodies.join('\n');
  for (const [name, value] of Object.entries(SECRETS)) assert.equal(all.includes(value), false, name);
  assert.equal(all.includes('homeperson'), false);
  assert.equal(all.includes('SOME_KEY'), false);
  const leaky = JSON.parse((await get(`/api/items/${find(list, 'leaky')!.id}`)).body);
  assert.equal(leaky.hidden, true);
  assert.equal(leaky.html, '');
  assert.deepEqual(leaky.warnings, ['secret-hidden']);
});

test('the server refuses other hosts, other sites, other methods and unknown ids', async () => {
  assert.equal((await get('/api/items', { host: 'evil.test' })).status, 403);
  assert.equal((await get('/api/items', { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await get('/api/items', {}, 'POST')).status, 405);
  assert.equal((await get('/api/items/0000000000000000')).status, 404);
  assert.equal((await get('/../package.json')).status, 404);
  assert.equal((await get('/__proto__')).status, 404);
});

test('raw HTML and unsafe links in a skill do not become active', async () => {
  write('.claude/skills/html/SKILL.md', skill('html', 'Html.', '<script>alert(1)</script>\n\n[a](javascript:alert(1)) [b](other.md)\n\n|a|\n|:-|\n|b|'));
  await waitFor(async () => find(await items(), 'html'));
  const { html } = JSON.parse((await get(`/api/items/${find(await items(), 'html')!.id}`)).body);
  assert.equal(/<script|href=|style=/.test(html), false, html);
});

test('a new, changed and removed file appears in less than 1 second', async () => {
  const file = '.claude/skills/fresh/SKILL.md';
  write(file, skill('fresh', 'First.'));
  assert.ok((await waitFor(async () => find(await items(), 'fresh'))) < 1000);
  write(file, skill('fresh', 'Second.'));
  assert.ok((await waitFor(async () => find(await items(), 'fresh')?.description === 'Second.')) < 1000);
  fs.rmSync(path.join(config.home, '.claude/skills/fresh'), { recursive: true });
  assert.ok((await waitFor(async () => !find(await items(), 'fresh'))) < 1000);
});

test('a linked skill updates when its target changes', async () => {
  const target = write('Projects/tool/skill/SKILL.md', skill('linked', 'One.'));
  fs.symlinkSync(path.dirname(target), path.join(config.home, '.claude/skills/linked'));
  await waitFor(async () => find(await items(), 'linked'));
  fs.writeFileSync(target, skill('linked', 'Two.'));
  await waitFor(async () => find(await items(), 'linked')?.description === 'Two.');
});

test('incorrect JSON keeps the last good value and gives a problem', async () => {
  const good = fs.readFileSync(path.join(config.home, '.claude/settings.json'), 'utf8');
  write('.claude/settings.json', '{ "hooks": ');
  await waitFor(async () => JSON.parse((await get('/api/items')).body).problems.length === 1);
  assert.ok((await items()).some((i) => i.kind === 'hook'));
  write('.claude/settings.json', good);
  await waitFor(async () => JSON.parse((await get('/api/items')).body).problems.length === 0);
});

test('the filter ignores the files that Claude Code writes all the time', () => {
  const at = (p: string) => path.join(config.home, p);
  for (const p of ['.claude/projects/a/b.jsonl', '.claude/history.jsonl', 'Projects/a/node_modules/x/CLAUDE.md', 'Projects/a/src/x.ts', 'Projects/a/CLAUDE.md']) assert.equal(isRelevant(at(p), config), false, p);
  for (const p of ['.claude/skills/a/SKILL.md', '.claude/settings.json', 'Projects/a/.mcp.json', 'Projects/a/.claude/agents/b.md']) assert.equal(isRelevant(at(p), config), true, p);
  const none: ScanResult['items'] = [];
  assert.deepEqual(diff(none, none), { added: [], changed: [], removed: [] });
});

test('disableAllHooks in the user settings disables each hook', () => {
  const other = makeFixture();
  const hooks = { Stop: [{ hooks: [{ type: 'command', command: 'x.sh' }] }] };
  other.write('.claude/settings.json', { disableAllHooks: true, hooks });
  other.write('Projects/shop/.claude/settings.json', { hooks });
  other.write('Projects/own/.claude/settings.json', { hooks, disableAllHooks: false });
  fs.writeFileSync(other.config.managedSettings, JSON.stringify({ hooks }));
  const status = createScanner(other.config)().items.filter((i) => i.kind === 'hook').map((i) => [i.source || i.scope, i.status]);
  other.remove();
  assert.deepEqual(status.sort(), [['managed', 'active'], ['own', 'active'], ['shop', 'disabled'], ['user', 'disabled']]);
});

test('only the newest settings file of an app gives its hooks', () => {
  const other = makeFixture();
  const appHooks = () => createScanner(other.config)().items.filter((i) => i.scope === 'app').map((i) => [i.source, i.kind, i.name, i.status]);
  const empty = createScanner(other.config)();
  assert.deepEqual([empty.items, empty.problems], [[], []]);
  const hooks = (command: string) => ({ hooks: { Stop: [{ hooks: [{ type: 'command', command }] }] } });
  const old = other.write('.cmuxterm/claude-settings/b.json', hooks('old.sh'));
  other.write('.cmuxterm/claude-settings/a.json', hooks('new.sh'));
  fs.utimesSync(old, 1, 1);
  assert.deepEqual(appHooks(), [['cmux', 'hook', 'new.sh', 'active']]);
  other.write('.claude/settings.json', { disableAllHooks: true });
  assert.deepEqual(appHooks(), [['cmux', 'hook', 'new.sh', 'disabled']]);
  other.remove();
});

test('the hooks of an app update, also when the app starts for the first time', async () => {
  const hooks = (command: string) => ({ hooks: { Stop: [{ hooks: [{ type: 'command', command }] }] } });
  write('.cmuxterm/claude-settings/a.json', hooks('one.sh'));
  await waitFor(async () => find(await items(), 'one.sh', 'cmux'));
  write('.cmuxterm/claude-settings/a.json', hooks('two.sh'));
  await waitFor(async () => find(await items(), 'two.sh', 'cmux') && !find(await items(), 'one.sh', 'cmux'));
});
