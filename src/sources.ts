import fs from 'node:fs';
import path from 'node:path';
import type { Config } from './types.ts';

const SKIP = new Set(['node_modules', '.git', '.worktrees', 'dist', 'build', 'target', '.venv', 'vendor']);
const MAX_DEPTH = 4;

export function listDir(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

const isDir = (p: string) => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** Finds project folders. It stops at a project, because a nested CLAUDE.md is a part of that project. */
export function findProjects(config: Config, known: string[]): string[] {
  const found = new Set<string>();
  const visit = (dir: string, depth: number) => {
    const entries = listDir(dir);
    if (depth > 0 && entries.some((e) => e.name === '.claude' || e.name === '.mcp.json' || e.name === 'CLAUDE.md')) {
      found.add(dir);
      return;
    }
    if (depth >= MAX_DEPTH || (depth > 0 && entries.some((e) => e.name === '.git'))) return;
    for (const e of entries) {
      if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) visit(path.join(dir, e.name), depth + 1);
    }
  };
  for (const folder of config.projectFolders) visit(folder, 0);
  for (const p of known) if (p !== '/' && p !== config.home && isDir(p)) found.add(p);
  return [...found].sort();
}

/** Two projects can have the same folder name. Their names then get parent folders until they are different. */
export function projectNames(projects: string[]): Map<string, string> {
  const names = new Map<string, string>();
  let open = projects;
  for (let parts = 1; open.length; parts++) {
    const name = (p: string) => p.split(path.sep).filter(Boolean).slice(-parts).join('/');
    const groups = Map.groupBy(open, name);
    open = open.filter((p) => {
      const isLast = parts >= p.split(path.sep).length;
      if (groups.get(name(p))!.length > 1 && !isLast) return true;
      names.set(p, name(p));
      return false;
    });
  }
  return names;
}

/** Gives each folder that has a SKILL.md. A name with a dot at the start is a work folder of Claude Code. */
export function skillFiles(dir: string): string[] {
  return listDir(dir)
    .filter((e) => !e.name.startsWith('.') && (e.isDirectory() || e.isSymbolicLink()))
    .map((e) => path.join(dir, e.name, 'SKILL.md'))
    .filter((f) => fs.existsSync(f));
}

/** An app writes a new file when its settings change, and the old files can stay. */
export function newestJson(dir: string): string | undefined {
  return listDir(dir)
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => path.join(dir, e.name))
    .map((file) => ({ file, time: fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
    .sort((a, b) => b.time - a.time)[0]?.file;
}

export function markdownFiles(dir: string, prefix = ''): { file: string; name: string }[] {
  return listDir(dir).flatMap((e) => {
    if (e.name.startsWith('.')) return [];
    const file = path.join(dir, e.name);
    if (e.name.endsWith('.md')) return [{ file, name: prefix + e.name.slice(0, -3) }];
    return isDir(file) ? markdownFiles(file, `${prefix}${e.name}:`) : [];
  });
}
