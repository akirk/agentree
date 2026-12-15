#!/usr/bin/env node
// Moves browser downloads into the archive. Doc: skills/research-method/browser.md
// Usage:
//   downloads.mjs list PREFIX                     downloads named PREFIX-<n>.<ext> waiting in the downloads folder
//   downloads.mjs land SITE/VOLUME [PREFIX]       move them into <archive>/SITE/VOLUME (PREFIX defaults to VOLUME)
// PREFIX may hold *, e.g. 'pm*' for one register saved with a prefix per year (pm1820-5.jpg, pm1821-7.jpg).
// Folders: paths.downloads (default ~/Downloads) and paths.archive from the nearest agentree.json (or --config FILE).
import { join } from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { byPrefix, land, pending } from '../lib/downloads.mjs';

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
const usage = 'Usage: downloads.mjs list PREFIX | land SITE/VOLUME [PREFIX]  [--config FILE]';

const args = process.argv.slice(2);
const c = args.indexOf('--config');
let cfg;
try {
  if (c >= 0) { cfg = loadConfig(args[c + 1]); args.splice(c, 2); } else cfg = loadConfig();
} catch (e) { fail(e.message); }
const { downloads, archive } = cfg.paths;
const [cmd, a, b] = args;

if (cmd === 'list' && a) {
  const p = pending(downloads, a);
  console.log(p.length ? `${p.length} in ${downloads}: ${byPrefix(p)}` : `none in ${downloads}`);
} else if (cmd === 'land' && a) {
  const [site, volume] = a.split('/');
  if (!site || !volume) fail(usage);
  const dest = join(archive, site, volume);
  const r = land(downloads, b ?? volume, dest);
  const parts = [`moved ${r.moved.length}${r.moved.length ? ` (${byPrefix(r.moved)})` : ''} to ${dest}`];
  if (r.duplicates.length) parts.push(`${r.duplicates.length} already archived, download removed (${byPrefix(r.duplicates)})`);
  if (r.conflicts.length) parts.push(`NOT moved, a different file of that name is already archived: ${r.conflicts.join(' ')}`);
  console.log(parts.join('\n'));
  if (r.conflicts.length) process.exit(1);
} else {
  fail(usage);
}
