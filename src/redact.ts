import os from 'node:os';
import path from 'node:path';
import type { Item, Problem } from './types.ts';

const HIDDEN = '[hidden]';

const TOKENS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk)[-_](?:live|test|ant|proj|or)[-_][A-Za-z0-9_-]{8,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bwhsec_[A-Za-z0-9+/=]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{16,}/g,
  /\bnpm_[A-Za-z0-9]{30,}/g,
  /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
  // The path of a webhook address is the password.
  /(?<=\bhooks\.slack\.com\/)(?:services|workflows|triggers)\/[^\s"'`)>]+/g,
  /(?<=\bdiscord(?:app)?\.com\/api\/)webhooks\/\d+\/[^\s"'`)>]+/g,
  /(?<=\bapi\.telegram\.org\/)bot\d+:[^\s"'`)>/]+/g,
];
const SECRET_WORD =
  '(?:pass(?:word|wd|phrase)?|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|credentials?|authorization|auth)';
const PAIR = new RegExp(`([A-Za-z0-9_-]*${SECRET_WORD}[A-Za-z0-9_-]*["']?\\s*[=:]\\s*["']?)([^\\s"'\`,;)&|]+)`, 'gi');
const FLAG = new RegExp(`(--?[a-z-]*${SECRET_WORD}[a-z-]*[\\s=]+["']?)([^\\s"']+)`, 'gi');
const BEARER = /\b((?:Bearer|Basic)\s+)([A-Za-z0-9._~+/=-]{8,})/g;
const URL_LOGIN = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:)([^\s/@]+)(?=@)/gi;
const LOGIN_OPTION = /((?:^|\s)(?:-u\s*|--user[\s=]+)["']?)([^\s"':]+):([^\s"']+)/g;
const SQL_PASSWORD = /(\b(?:mysql|mariadb|sshpass)[\w-]*\b[^|;&]*?\s-p)([^\s"']+)/g;
const ADDRESS = /(\b[a-z][a-z0-9+.-]*:\/\/)(?:([^\s/@"']+)@)?([^\s/?#@"'`;|&<>)]+)(\/[^\s"'`;|&<>)]*)?/gi;
const LONG = /[A-Za-z0-9+_=-]{32,}/g;
const HEX = /\b[0-9a-f]{32,}\b/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

const isPlaceholder = (value: string) =>
  /^[$<{[*%(\\]|^\.{2,}|^x{3,}|^(?:your|my|example|changeme|placeholder|password|pass|pwd|secret|token|user|string|null|undefined|true|false|none)\b|^\w*(?:password|secret|token)$/i.test(value);

function isRandom(value: string): boolean {
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value)) return false;
  const counts = new Map<string, number>();
  for (const c of value) counts.set(c, (counts.get(c) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) bits -= (n / value.length) * Math.log2(n / value.length);
  return bits > 4;
}

function pairIsSecret(prefix: string, value: string): boolean {
  if (value.length < 6 || isPlaceholder(value)) return false;
  return /\d/.test(value) || /[!@#%^*+]/.test(value) || (/pass|pwd/i.test(prefix) && prefix.includes('='));
}

/** True when free text contains a value that looks like a real secret. */
export function hasSecret(text: string): boolean {
  if (TOKENS.some((re) => text.search(re) >= 0)) return true;
  for (const m of text.matchAll(PAIR)) if (pairIsSecret(m[1]!, m[2]!)) return true;
  for (const m of text.matchAll(BEARER)) if (!isPlaceholder(m[2]!) && /\d/.test(m[2]!)) return true;
  for (const m of text.matchAll(URL_LOGIN)) if (!isPlaceholder(m[2]!)) return true;
  // `docker run -u 1000:1000` gives a user and a group, not a password.
  for (const m of text.matchAll(LOGIN_OPTION)) if (!isPlaceholder(m[3]!) && !/^\d+$/.test(m[3]!)) return true;
  for (const m of text.matchAll(LONG)) if (isRandom(m[0])) return true;
  return false;
}

// A person can have one of these names, but the page needs the word in the names of skills and folders.
const ORDINARY = new Set(['admin', 'agent', 'claude', 'coder', 'developer', 'plugin', 'project', 'skill', 'tools']);
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type Redactor = { text: (value: string) => string; command: (value: string) => string };

export function createRedactor(home: string, user = path.basename(home) || os.userInfo().username): Redactor {
  const homePath = new RegExp(`${escapeRe(home)}(?![\\w-])`, 'g');
  // Claude Code also writes a path with dashes in place of the slashes.
  const userPath = new RegExp(`((?:Users|home)[/-])${escapeRe(user)}(?![A-Za-z0-9])`, 'g');
  const personal = (value: string) => {
    let out = value.replace(homePath, '~').replace(userPath, '$1user');
    // A short user name can be part of a normal word, so only a longer one is safe to replace.
    if (user.length >= 5 && !ORDINARY.has(user.toLowerCase())) out = out.replaceAll(user, 'user');
    return out.replace(EMAIL, '[e-mail hidden]').replace(UUID, '…').replace(HEX, HIDDEN);
  };
  const tokens = (value: string) => {
    let out = value;
    for (const re of TOKENS) out = out.replace(re, HIDDEN);
    return out
      .replace(BEARER, (_, a) => a + HIDDEN)
      .replace(URL_LOGIN, (_, a) => a + HIDDEN)
      .replace(LONG, (m) => (isRandom(m) ? HIDDEN : m));
  };
  return {
    text: (value) =>
      personal(tokens(value).replace(PAIR, (all, a, b) => (pairIsSecret(a, b) ? a + HIDDEN : all))),
    // A command is not prose, so each value after a secret word is masked, also a weak one.
    command: (value) => {
      const mask = (all: string, a: string, b: string) => (b.startsWith('$') || b.startsWith(HIDDEN) ? all : a + HIDDEN);
      // An address path can be a password, and no format shows which one. Thus only the host stays.
      const address = (_: string, scheme: string, login = '', host: string, rest = '') =>
        `${scheme}${login && `${HIDDEN}@`}${host}${/^\/[^?]/.test(rest) ? `/${HIDDEN}` : rest}`;
      // The cut comes last, because a mask cannot find a secret that has lost its end.
      return cut(personal(
        tokens(value)
          .replace(LOGIN_OPTION, `$1${HIDDEN}`)
          .replace(SQL_PASSWORD, `$1${HIDDEN}`)
          .replace(ADDRESS, address)
          .replace(PAIR, mask)
          .replace(FLAG, mask)
          .replace(/([?&][^=\s&"']+=)[^&\s"']+/g, `$1${HIDDEN}`),
      ));
    },
  };
}

const MAX_COMMAND = 400;
const cut = (text: string) => (text.length > MAX_COMMAND ? `${text.slice(0, MAX_COMMAND)}…` : text);

const META_KEYS = ['model', 'tools', 'event', 'matcher', 'command', 'type', 'transport', 'version', 'effort'];

/** The only exit for item data. A field that is not here never goes to the browser. */
export function publicItem(item: Item, r: Redactor): Item {
  const meta: Record<string, string> = {};
  for (const key of META_KEYS) {
    const value = item.meta[key];
    if (value) meta[key] = key === 'command' ? r.command(value) : r.text(value);
  }
  return {
    id: item.id,
    kind: item.kind,
    name: r.text(item.name),
    description: r.text(item.description),
    scope: item.scope,
    source: r.text(item.source),
    root: r.text(item.root),
    project: r.text(item.project),
    path: r.text(item.path),
    fromClaude: item.fromClaude,
    status: item.status,
    invocation: r.text(item.invocation),
    options: item.options.map((o) => ({
      syntax: r.text(o.syntax), description: r.text(o.description), origin: o.origin, stale: o.stale,
    })),
    meta,
    warnings: item.warnings,
    hasBody: item.hasBody,
    revision: item.revision,
  };
}

export const publicProblem = (p: Problem, r: Redactor): Problem => ({ path: r.text(p.path), warning: p.warning });
