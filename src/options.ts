import type { Option, Origin } from './types.ts';

export type Note = { hashes: string[]; options: { syntax: string; description: string }[] };
export type Notes = Record<string, Note>;
type Found = { syntax: string; description: string };

function splitTop(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const c of text) {
    if ('[<('.includes(c)) depth++;
    if (']>)'.includes(c)) depth--;
    if (c === separator && depth === 0) {
      parts.push(current);
      current = '';
    } else current += c;
  }
  return [...parts, current].map((p) => p.trim()).filter(Boolean);
}

export function optionsFromHint(hint: string): Found[] {
  const flat = (part: string): string[] => {
    const inner = /^\[([\s\S]*)\]$/.exec(part)?.[1];
    if (inner !== undefined && splitTop(part, ' ').length === 1) return flat(inner);
    const choices = splitTop(part, '|');
    if (choices.length > 1) return choices.flatMap(flat);
    const words = splitTop(part, ' ');
    return words.some((w) => w.startsWith('[')) ? words.flatMap(flat) : [part];
  };
  return flat(hint.trim()).filter(Boolean).map((syntax) => ({ syntax, description: '' }));
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const LIST_ITEM = /^\s*[-*]\s+(?:none\s*\/\s*)?`([^`]+)`((?:\s*(?:\/|,|or)\s*`[^`]+`)*)\s*(?:—|–|-|:|→|=)\s*(.+)$/;
const TABLE_ROW = /^\|\s*`([^`]+)`\s*\|\s*([^|]+)\|/;

export function optionsFromText(body: string): Found[] {
  const found: Found[] = [];
  let level = 0;
  let inFence = false;
  let afterArguments = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const heading = HEADING.exec(line);
    if (heading) {
      afterArguments = false;
      if (/^(options|args|arguments|usage|parameters)\b/i.test(heading[2]!)) level = heading[1]!.length;
      else if (level && heading[1]!.length <= level) level = 0;
      continue;
    }
    if (/\$ARGUMENTS\b.*:\s*$/.test(line)) {
      afterArguments = true;
      continue;
    }
    if (!level && !afterArguments) continue;
    const match = LIST_ITEM.exec(line);
    const row = match ? null : TABLE_ROW.exec(line);
    const syntax = (match?.[1] ?? row?.[1] ?? '').trim();
    const description = (match?.[3] ?? row?.[2] ?? '').trim();
    if (!syntax || syntax.length > 60 || /^[$~./]/.test(syntax)) continue;
    found.push({ syntax, description: description.replaceAll('`', '').replaceAll('**', '') });
  }
  return found;
}

export function optionsFromExamples(name: string, description: string): Found[] {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`["“\`]/${escaped}\\s+([^"”\`]+)["”\`]`, 'g');
  return [...description.matchAll(re)].map((m) => ({ syntax: m[1]!.trim(), description: '' }));
}

function unique(options: Option[]): Option[] {
  const seen = new Set<string>();
  return options.filter((o) => !seen.has(o.syntax) && seen.add(o.syntax));
}

export function resolveOptions(input: {
  name: string; description: string; hint: string; body: string; hash: string; note?: Note | undefined;
}): Option[] {
  const { name, description, hint, body, hash, note } = input;
  const tag = (list: Found[], origin: Origin, stale = false): Option[] => list.map((o) => ({ ...o, origin, stale }));
  if (note?.hashes.includes(hash)) return tag(note.options, 'notes');
  const text = tag(optionsFromText(body), 'declared');
  const found = text.length ? text : hint ? tag(optionsFromHint(hint), 'declared') : tag(optionsFromExamples(name, description), 'text');
  return unique([...found, ...(note ? tag(note.options, 'notes', true) : [])]);
}
