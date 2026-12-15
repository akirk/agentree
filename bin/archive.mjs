#!/usr/bin/env node
// Local record archive. Format: skills/research-method/archive.md
// Usage:
//   archive.mjs list                             every SITE/VOLUME with its image count
//   archive.mjs have SITE/VOLUME [PREFIX]        archived image numbers, as ranges
//   archive.mjs missing SITE/VOLUME FROM TO [PREFIX]   numbers in FROM..TO not yet archived
//   archive.mjs path SITE/VOLUME N [PREFIX]      where image N goes
// The archive is paths.archive from the nearest agentree.json; set --root PATH to use another.
import { join } from 'node:path';
import { imagePath, listVolumes, missing, ranges, volumeImages } from '../lib/archive.mjs';
import { loadConfig } from '../lib/config.mjs';

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
const usage = 'Usage: archive.mjs list | have SITE/VOLUME [PREFIX] | missing SITE/VOLUME FROM TO [PREFIX] | path SITE/VOLUME N [PREFIX]  [--root PATH]';

const args = process.argv.slice(2);
const r = args.indexOf('--root');
let root;
if (r >= 0) {
  root = args[r + 1];
  args.splice(r, 2);
  if (!root) fail('--root needs a path');
} else {
  try { root = loadConfig().paths.archive; } catch (e) { fail(e.message); }
}

const [cmd, target, ...rest] = args;
if (cmd === 'list') {
  const vols = listVolumes(root);
  if (!vols.length) console.log(`${root}: empty`);
  for (const v of vols) console.log(`${v.site}/${v.volume} | ${v.images} images${v.list ? ' | images.txt' : ''}`);
  process.exit(0);
}

const parts = target?.split('/') ?? [];
if (parts.length !== 2 || !parts[0] || !parts[1]) fail(usage);
const [site, volume] = parts;
const dir = join(root, site, volume);
const num = s => (/^\d+$/.test(s ?? '') && Number(s) >= 1 ? Number(s) : fail(`Not an image number: ${s}\n${usage}`));

if (cmd === 'have') {
  const nums = [...volumeImages(dir, rest[0]).keys()];
  console.log(nums.length ? `${nums.length} images: ${ranges(nums)}` : 'none');
} else if (cmd === 'missing') {
  const [from, to] = [num(rest[0]), num(rest[1])];
  if (to < from) fail('TO must not be below FROM');
  const m = missing(dir, from, to, rest[2]);
  console.log(m.length ? `${m.length} missing: ${ranges(m)}` : 'none missing');
} else if (cmd === 'path') {
  console.log(imagePath(root, site, volume, num(rest[0]), rest[1] ? { prefix: rest[1] } : {}));
} else {
  fail(usage);
}
