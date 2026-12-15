// Reader accuracy test: the project's own checked readings (ledger lines with a crop) as a test set.
// Format and use: skills/research-method/reader-test.md
import { existsSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { fold } from './names.mjs';

const IMAGE = /\.(jpe?g|png|webp|tiff?)$/i;

// A reading counts as checked when it is confirmed, or someone other than a lone reader checked it.
export function isChecked(e) {
  const by = String(e.reading_by ?? '').toLowerCase();
  if (/^confirmed/i.test(String(e.status ?? ''))) return true;
  if (!by) return false;
  return /\b(me|user|checked)\b/.test(by);
}

// The first file named in `crop` that exists under cropsDir (or as an absolute path).
export function findCrop(crop, cropsDir) {
  for (const raw of String(crop ?? '').split(/[,;\s]+/)) {
    const name = raw.trim();
    if (!IMAGE.test(name)) continue;
    for (const p of isAbsolute(name) ? [name] : [join(cropsDir, name), join(cropsDir, basename(name))]) {
      if (existsSync(p)) return p;
    }
  }
  return null;
}

// Words a good reading must contain: words with a capital letter (names, mostly) and 4-digit years,
// taken from the verbatim (or the ledger's own `test_keys` list when present). Words with [?] are skipped.
// Folded the same way readings are, so a reading equal to the verbatim scores 100%.
export function keysOf(e) {
  if (Array.isArray(e.test_keys) && e.test_keys.length) return [...new Set(e.test_keys.flatMap(k => fold(k).split(' ')).filter(Boolean))];
  const keys = new Set();
  for (const raw of String(e.verbatim ?? '').split(/\s+/)) {
    if (raw.includes('[') || raw.includes('?')) continue;
    if (!/\p{Lu}/u.test(raw) && !/\b\d{4}\b/.test(raw)) continue;
    for (const w of fold(raw).split(' ')) if (w.length >= 3) keys.add(w);
  }
  return [...keys];
}

// Test items from ledger entries: [{ id, crop, keys, verbatim }].
export function buildSet(entries, cropsDir) {
  const items = [];
  for (const e of entries) {
    if (!isChecked(e) || !e.verbatim) continue;
    const crop = findCrop(e.crop, cropsDir);
    if (!crop) continue;
    const keys = keysOf(e);
    if (keys.length) items.push({ id: e.id, crop, keys, verbatim: e.verbatim });
  }
  return items;
}

// Score one reading: which keys appear in it (as whole folded words).
export function scoreReading(item, text) {
  const words = new Set(fold(text).split(' '));
  const found = item.keys.filter(k => words.has(k));
  const missed = item.keys.filter(k => !words.has(k));
  return { id: item.id, found: found.length, total: item.keys.length, missed };
}
