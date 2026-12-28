// Run this after you compare the notes with the skill files. It records the version of each file.
import fs from 'node:fs';
import os from 'node:os';
import { loadConfig } from '../src/config.ts';
import type { Notes } from '../src/options.ts';
import { createScanner, noteKey } from '../src/scan.ts';

const config = loadConfig(process.env, os.homedir());
const { items } = createScanner(config)();
for (const file of config.notesPaths) {
  if (!fs.existsSync(file)) continue;
  const notes: Notes = JSON.parse(fs.readFileSync(file, 'utf8'));
  let count = 0;
  for (const [key, note] of Object.entries(notes)) {
    const matches = items.filter((i) => i.hasBody && noteKey(i, i.name) === key);
    // This user does not have the skill, but another user can have it. Thus its hashes stay.
    if (!matches.length) {
      console.error(`No installed file for the note "${key}".`);
      continue;
    }
    note.hashes = [...new Set(matches.map((i) => i.revision))];
    count++;
  }
  fs.writeFileSync(file, `${JSON.stringify(notes, null, 2)}\n`);
  console.log(`Recorded ${count} notes in ${file}.`);
}
