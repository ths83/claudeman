import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import * as text from '../public/text.js';

const LIMIT = 25;
const NAMES = new Set(['string', 'nothing', 'during', 'thing', 'something']);
const PHRASAL = /\b(?:set up|find out|carry out|turn (?:on|off)|look (?:for|at|up)|pick up|clean up|shut down|log (?:in|out)|sign (?:in|out)|go on|give up|get back|start over|switch (?:on|off))\b/i;

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
}

export function steErrors(value: string): string[] {
  const errors: string[] = [];
  const prose = value.replace(/<[^>]*>|\/[\w-]+\/?|~\S+/g, 'X');
  for (const sentence of prose.split(/(?<=[.!?:])\s+/)) {
    if (sentence.split(/\s+/).length > LIMIT) errors.push('too long');
  }
  if (/\b\w+(?:n't|'re|'ll|'ve|'m)\b|\b(?:it|that|there|what)'s\b/i.test(prose)) errors.push('contraction');
  if ((prose.match(/\b[a-z]{2,}ing\b/gi) ?? []).some((w) => !NAMES.has(w.toLowerCase()))) errors.push('-ing form');
  if (PHRASAL.test(prose)) errors.push('phrasal verb');
  return errors;
}

test('the check finds the usual errors', () => {
  assert.deepEqual(steErrors("Don't set up the loading page."), ['contraction', '-ing form', 'phrasal verb']);
});

test('the page text obeys ASD-STE100', () => {
  for (const value of strings(text)) assert.deepEqual(steErrors(value), [], value);
});

test('the option notes obey ASD-STE100', () => {
  const notes = JSON.parse(fs.readFileSync(new URL('../notes/options.json', import.meta.url), 'utf8'));
  for (const note of Object.values<any>(notes)) {
    for (const o of note.options) {
      assert.deepEqual(steErrors(o.description), [], o.description);
      assert.ok(o.description, `${o.syntax} has no description`);
    }
  }
});
