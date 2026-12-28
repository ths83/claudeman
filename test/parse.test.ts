import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFrontmatter } from '../src/frontmatter.ts';
import { optionsFromExamples, optionsFromHint, optionsFromText, resolveOptions } from '../src/options.ts';
import { createRedactor, hasSecret } from '../src/redact.ts';

const names = (list: { syntax: string }[]) => list.map((o) => o.syntax);

test('a description with a colon does not stop the parser', () => {
  const { data } = readFrontmatter('---\nname: a\ndescription: Use when: you must. e.g. "x": y\n---\nBody');
  assert.equal(data.name, 'a');
  assert.equal(data.description, 'Use when: you must. e.g. "x": y');
});

test('text before the first dashes is a bad start, but a divider is not', () => {
  assert.equal(readFrontmatter('next ---\nname: a\n---\nB').badStart, true);
  assert.equal(readFrontmatter('---\nname: a\n---\nB').badStart, false);
  assert.equal(readFrontmatter('# Title\n\nText\n\n---\n\nMore: x\n---\n').badStart, false);
});

test('a hint keeps its brackets and gives each option', () => {
  const hint = String(readFrontmatter('---\nargument-hint: ["[path] [--full|--language <lang>]"]\n---\n').data['argument-hint']);
  assert.deepEqual(names(optionsFromHint(hint)), ['path', '--full', '--language <lang>']);
  assert.deepEqual(names(optionsFromHint('<file-or-pattern>')), ['<file-or-pattern>']);
  assert.deepEqual(names(optionsFromHint('[--public | --private] [--id <id>]')), ['--public', '--private', '--id <id>']);
});

test('only an options section gives options from the text', () => {
  const body = '## Args\n- none / `classify` → steps 2\n- `refresh` → step 1\n\n## Steps\n- `--amend` — a git switch\n';
  assert.deepEqual(names(optionsFromText(body)), ['classify', 'refresh']);
  assert.deepEqual(names(optionsFromText('- `$ARGUMENTS` may contain:\n  - `--full` — All\n')), ['--full']);
});

test('an example in the description gives an option', () => {
  assert.deepEqual(names(optionsFromExamples('checkout', 'e.g. "/checkout on", "/checkout off", "pause"')), ['on', 'off']);
});

test('a note is used for its own version only', () => {
  const input = { name: 'a', description: '"/a go"', hint: '', body: '', note: { hashes: ['h1'], options: [{ syntax: 'run', description: 'Run.' }] } };
  assert.deepEqual(resolveOptions({ ...input, hash: 'h1' }).map((o) => [o.syntax, o.stale]), [['run', false]]);
  assert.deepEqual(resolveOptions({ ...input, hash: 'h2' }).map((o) => [o.syntax, o.stale]), [['go', false], ['run', true]]);
});

test('the detector finds real secrets and permits placeholders', () => {
  for (const text of ['password=hunter22', 'API_KEY: "a8f3k2m9"', 'postgres://me:s3cretpw@db/x', '-----BEGIN PRIVATE KEY-----\nabc', `x ${'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC2d'}Xy`]) {
    assert.equal(hasSecret(text), true, text);
  }
  for (const text of ['password=$DB_PASS', 'token: <your-token>', '--password=mypassword', 'tokens: 3', 'the secret is a plan', 'commit 22f0b463e7a5e579904dd6211a520321035526f7']) {
    assert.equal(hasSecret(text), false, text);
  }
});

test('the mask removes personal data', () => {
  const r = createRedactor('/Users/samplename');
  assert.equal(r.text('/Users/samplename/a and samplename and me@site.com'), '~/a and user and [e-mail hidden]');
  assert.equal(r.command('x --token abc "$HOME/y" https://h.test/?q=1'), 'x --token [hidden] "$HOME/y" https://h.test/?q=[hidden]');
});

test('a command does not show the path or the login of an address', () => {
  const r = createRedactor('/Users/samplename');
  assert.equal(r.command('curl https://hooks.test/services/T0/B0/abc -d x'), 'curl https://hooks.test/[hidden] -d x');
  assert.equal(r.command('curl "https://h.test/bot12:ab/send?q=1"'), 'curl "https://h.test/[hidden]"');
  assert.equal(r.command('curl https://h.test'), 'curl https://h.test');
  assert.equal(r.command('curl -u admin:hunter22 https://tok99@h.test/x'), 'curl -u [hidden] https://[hidden]@h.test/[hidden]');
  assert.equal(r.command('curl --user=admin:hunter22 x'), 'curl --user=[hidden] x');
  assert.equal(r.command('mysql -phunter22 db && mkdir -p out'), 'mysql -p[hidden] db && mkdir -p out');
});

test('the detector finds webhook addresses and logins in text', () => {
  const hooks = ['hooks.slack.com/services/T0AAAAAAA/B0BBBBBBB/abcdEFGH1234', 'discord.com/api/webhooks/123456789012345678/abcdEFGH1234ijkl', 'api.telegram.org/bot123456789:AAabcdEFGH1234ijklMNOP/send'];
  const r = createRedactor('/Users/samplename');
  for (const hook of hooks) {
    assert.equal(hasSecret(`Send it to https://${hook}`), true, hook);
    assert.equal(r.text(`Send it to https://${hook}`).includes('1234'), false, hook);
  }
  assert.equal(hasSecret('curl -u admin:hunter22 https://h.test'), true);
  assert.equal(hasSecret('curl -u user:password https://h.test'), false);
  assert.equal(hasSecret('Read https://api.slack.com/messaging/webhooks first'), false);
});

test('a long command is cut after the masks, so no part of a secret stays', () => {
  const r = createRedactor('/Users/samplename');
  const token = ['ghp', 'CutToken1234567890abcdefABCD12'].join('_');
  for (let before = 370; before <= 402; before++) {
    const out = r.command(`${'a '.repeat(before / 2)}${token} ${'b '.repeat(900)}`);
    assert.ok(out.length <= 401 && out.endsWith('…'), String(out.length));
    assert.equal(/ghp|CutTo/.test(out), false, out.slice(-40));
  }
  assert.equal(r.command('short'), 'short');
});
