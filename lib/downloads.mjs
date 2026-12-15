// Moves browser downloads into the local record archive. Format: skills/research-method/browser.md
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, copyFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { IMAGE_EXT, ranges } from './archive.mjs';

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Files in `from` named <prefix>-<n>.<image ext>, sorted by prefix then n. Partial downloads are left alone.
// The prefix may hold * (any letters, digits or _), e.g. "pm*" for pm1820-5.jpg, pm1821-7.jpg.
export function pending(from, prefix) {
  if (!existsSync(from)) return [];
  const pat = escape(prefix).replace(/\\\*/g, '[A-Za-z0-9_]*');
  const re = new RegExp(`^(${pat})-(\\d+)\\.[^.]+$`);
  return readdirSync(from)
    .filter(f => IMAGE_EXT.test(f) && re.test(f))
    .map(f => { const m = re.exec(f); return { file: f, prefix: m[1], n: Number(m[2]) }; })
    .sort((a, b) => a.prefix.localeCompare(b.prefix) || a.n - b.n);
}

// "pm1820 1-3, 5; pm1821 2" from [{prefix, n}].
export function byPrefix(items) {
  const groups = new Map();
  for (const { prefix, n } of items) {
    if (!groups.has(prefix)) groups.set(prefix, []);
    groups.get(prefix).push(n);
  }
  return [...groups].map(([p, ns]) => `${p} ${ranges(ns)}`).join('; ');
}

// Moves them into dest (created if needed). A file already in dest with the same size is a duplicate:
// the download is removed. A different file of the same name is never overwritten: it is reported.
// Returns { moved: [{prefix, n}], duplicates: [{prefix, n}], conflicts: [file] }.
export function land(from, prefix, dest) {
  mkdirSync(dest, { recursive: true });
  const out = { moved: [], duplicates: [], conflicts: [] };
  for (const item of pending(from, prefix)) {
    const { file } = item;
    const src = join(from, file);
    const dst = join(dest, file);
    if (existsSync(dst)) {
      if (statSync(dst).size === statSync(src).size) { unlinkSync(src); out.duplicates.push(item); } else out.conflicts.push(file);
      continue;
    }
    try { renameSync(src, dst); } catch (e) {
      if (e.code !== 'EXDEV') throw e;
      copyFileSync(src, dst);
      unlinkSync(src);
    }
    out.moved.push(item);
  }
  return out;
}
