// GEDCOM files on disk: reading a .ged or the .zip Ancestry exports, and keeping each export as a dated
// version to compare with the last one (tree.mjs keep). Docs: skills/research-method/tree.md.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readZip } from './zip.mjs';
import { diffGedcom, formatDiff } from './geddiff.mjs';

// The GEDCOM text of a .ged file, or of the one .ged inside a .zip.
export function gedcomText(file) {
  if (!/\.zip$/i.test(file)) return readFileSync(file, 'utf8');
  const geds = readZip(readFileSync(file)).filter(f => /\.ged$/i.test(f.name));
  if (geds.length !== 1) throw new Error(`expected one .ged file in the zip, found ${geds.length}`);
  return geds[0].data.toString('utf8');
}

// The newest .ged or .zip in a folder, or null.
export function newestExport(dir) {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter(f => /\.(ged|zip)$/i.test(f)).map(f => join(dir, f))
    .map(f => [f, statSync(f).mtimeMs]).sort((a, b) => b[1] - a[1]);
  return files[0]?.[0] ?? null;
}

const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Saves the export at `src` as DIR/<date>-<n>.ged, unless it is the same as the latest version there.
// With a previous version, writes the difference to DIR/diffs/<date>-<n>.txt.
// Returns { same, file, previous, diff } (file: the version saved, or the identical one when same).
export function keepExport(src, dir, now = new Date()) {
  const text = gedcomText(src);
  mkdirSync(dir, { recursive: true });
  const versions = readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}-\d+\.ged$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const previous = versions.length ? join(dir, versions.at(-1)) : null;
  const prevText = previous ? readFileSync(previous, 'utf8') : null;
  if (prevText === text) return { same: true, file: previous, previous, diff: null };
  const day = localDate(now);
  let n = 1;
  while (existsSync(join(dir, `${day}-${n}.ged`))) n++;
  const file = join(dir, `${day}-${n}.ged`);
  if (/\.zip$/i.test(src)) writeFileSync(file, text);
  else copyFileSync(src, file);
  let diff = null;
  if (prevText !== null) {
    diff = `${basename(previous)} -> ${basename(file)}\n${formatDiff(diffGedcom(prevText, text))}`;
    mkdirSync(join(dir, 'diffs'), { recursive: true });
    writeFileSync(join(dir, 'diffs', `${day}-${n}.txt`), diff);
  }
  return { same: false, file, previous, diff };
}
