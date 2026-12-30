import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '../src/types.ts';

// These values are false. The parts are joined here, so that a secret scanner does not report this file.
export const SECRETS = {
  env: ['sk', 'ant', 'api03', 'EnvValue1234567890abcdef'].join('-'),
  hook: ['ghp', 'HookToken1234567890abcdefABCD12'].join('_'),
  hookFlag: 'weakword',
  hookPath: 'WebhookPath42',
  hookLogin: 'LoginWord31',
  mcpUrl: 'McpUrlSecret99',
  mcpHeader: 'McpHeaderSecret77',
  mcpArg: 'McpArgSecret55',
  skill: ['AKIA', 'ABCDEFGHIJ123456'].join(''),
  frontmatter: ['glpat', 'FrontMatter12345678'].join('-'),
  claudeMd: 'PrivateFamilyFact',
  permission: 'PrivatePermissionRule',
  email: 'person@private-mail.com',
};

export type Fixture = { config: Config; write: (file: string, text: string | object) => string; remove: () => void };

export function makeFixture(): Fixture {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claudeman-')));
  const home = path.join(root, 'homeperson');
  const write = (file: string, text: string | object) => {
    const full = path.join(home, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof text === 'string' ? text : JSON.stringify(text));
    return full;
  };
  const config: Config = {
    home,
    claudeDir: path.join(home, '.claude'),
    stateFile: path.join(home, '.claude.json'),
    projectFolders: [path.join(home, 'Projects')],
    managedSettings: path.join(root, 'managed.json'),
    appSettings: [{ name: 'cmux', dir: path.join(home, '.cmuxterm/claude-settings') }],
    notesPaths: [write('notes.json', {}), path.join(home, '.config/claudeman/notes.json')],
    port: 0,
    problems: [],
  };
  fs.mkdirSync(config.projectFolders[0]!, { recursive: true });
  return { config, write, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

export const skill = (name: string, description: string, body = 'Text.', extra = '') =>
  `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\n${body}\n`;

export function fillFixture({ write, config }: Fixture): void {
  write('.claude/settings.json', {
    env: { SOME_KEY: SECRETS.env },
    permissions: { allow: [SECRETS.permission] },
    hooks: { SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: `TOKEN=${SECRETS.hook} run.sh --password ${SECRETS.hookFlag}; curl -u me:${SECRETS.hookLogin} https://x.test/hook/${SECRETS.hookPath}` }] }] },
    enabledPlugins: { 'tools@market': true, 'off@market': false },
    statusLine: { type: 'command', command: `${config.home}/line.sh` },
  });
  write('.claude/CLAUDE.md', SECRETS.claudeMd);
  write('.claude/skills/plain/SKILL.md', skill('plain', `Mail ${SECRETS.email} about it.`, `See ${config.home}/x.`));
  write('.claude/skills/leaky/SKILL.md', skill('leaky', `Use ${SECRETS.frontmatter} now.`, `key ${SECRETS.skill}`));
  write('.claude/skills/.trash/old/SKILL.md', skill('old', 'Old.'));
  write('.claude/skills-disabled/asleep/SKILL.md', skill('asleep', 'Disabled.'));
  write('.claude/commands/go/fast.md', 'Go fast.');
  write('.claude/skills/synced/acc/docs/SKILL.md', skill('docs', 'Docs.'));
  write('.claude/skills/synced/.bucket-acc/docs/SKILL.md', skill('docs', 'Docs.'));
  write('.claude.json', {
    oauthAccount: { emailAddress: SECRETS.email },
    mcpServers: { remote: { type: 'http', url: `https://x.test/?k=${SECRETS.mcpUrl}`, headers: { Authorization: SECRETS.mcpHeader } }, local: { command: 'run', args: [SECRETS.mcpArg] } },
    projects: { '/': {}, [config.home]: {}, [path.join(config.home, 'Projects/shop')]: { mcpServers: { shopdb: { command: 'x' } } } },
  });
  write('Projects/shop/CLAUDE.md', SECRETS.claudeMd);
  write('Projects/shop/app/CLAUDE.md', 'Nested.');
  write('Projects/shop/.claude/agents/seller.md', skill('seller', 'Sells: all day', 'Sell.', 'model: opus\n'));
  write('Projects/shop/.claude/commands/bad.md', `next ${skill('bad', 'Bad start.')}`);
  write('Projects/shop/.claude/settings.json', { enabledPlugins: { 'tools@market': true } });
  for (const v of ['1.0.0', '2.0.0']) {
    write(`.claude/plugins/cache/market/tools/${v}/.claude-plugin/plugin.json`, { name: 'tools', description: 'Tools.' });
    write(`.claude/plugins/cache/market/tools/${v}/skills/hammer/SKILL.md`, skill('hammer', `Version ${v}.`));
  }
  write('.claude/plugins/cache/market/off/1/skills/idle/SKILL.md', skill('idle', 'Idle.'));
  const official = write('.claude/plugins/cache/official/helper/1/.claude-plugin/plugin.json', { name: 'helper', mcpServers: { helperdb: { command: 'x' } } });
  write('.claude/plugins/cache/official/helper/1/skills/assist/SKILL.md', skill('assist', 'Assist.'));
  const similar = write('.claude/plugins/cache/similar/fan/1/.claude-plugin/plugin.json', { name: 'fan' });
  const folder = (manifest: string) => path.dirname(path.dirname(manifest));
  write('.claude/plugins/known_marketplaces.json', {
    market: { source: { source: 'github', repo: 'someone/market' } },
    official: { source: { source: 'github', repo: 'anthropics/false-market' } },
    similar: { source: { source: 'github', repo: 'anthropics-fan/x' } },
  });
  const at = (p: string) => path.join(config.home, '.claude/plugins/cache/market', p);
  write('.claude/plugins/installed_plugins.json', { plugins: {
    'tools@market': [
      { scope: 'user', installPath: at('tools/2.0.0'), version: '2.0.0' },
      { scope: 'project', projectPath: path.join(config.home, 'Projects/shop'), installPath: at('tools/1.0.0'), version: '1.0.0' },
    ],
    'off@market': [{ scope: 'user', installPath: at('off/1'), version: '1' }],
    'helper@official': [{ scope: 'user', installPath: folder(official), version: '1' }],
    'fan@similar': [{ scope: 'user', installPath: folder(similar), version: '1' }],
  } });
}
