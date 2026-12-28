import { parse } from 'yaml';

export type Frontmatter = { data: Record<string, unknown>; body: string; badStart: boolean };

/** Claude Code accepts `description: Use when: x`, but a strict YAML parser does not. */
function parseLines(block: string): Record<string, unknown> {
  const data: Record<string, string> = {};
  let key = '';
  for (const line of block.split('\n')) {
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (match) {
      key = match[1]!;
      data[key] = /^[>|][+-]?$/.test(match[2]!) ? '' : match[2]!.replace(/^(["'])(.*)\1$/, '$2');
    } else if (key && /^\s+\S/.test(line)) {
      data[key] = `${data[key]} ${line.trim()}`.trim();
    }
  }
  return data;
}

export function readFrontmatter(raw: string): Frontmatter {
  const text = raw.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  const match = /^([^\n]*)---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  // A `---` later in the file is a divider, so only a first line that has more text is a bad start.
  if (!match || !/^[\w-]+:/m.test(match[2]!)) return { data: {}, body: text, badStart: false };
  const badStart = match[1]!.trim() !== '';
  let data: Record<string, unknown>;
  try {
    const value: unknown = parse(match[2]!);
    data = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : parseLines(match[2]!);
  } catch {
    data = parseLines(match[2]!);
  }
  // YAML reads `[path]` as a list and loses the brackets, which are part of the syntax.
  const hint = /^\s*argument-hint:\s*(.+)$/m.exec(match[2]!)?.[1]?.trim();
  if (hint) data['argument-hint'] = hint.replace(/^\[\s*(["'])([\s\S]*)\1\s*\]$/, '$2').replace(/^(["'])([\s\S]*)\1$/, '$2');
  return { data, body: text.slice(match[0].length), badStart };
}

export function asText(value: unknown): string {
  if (Array.isArray(value)) return value.map(asText).join(', ');
  if (value === null || value === undefined || typeof value === 'object') return '';
  return String(value).replace(/\s+/g, ' ').trim();
}
