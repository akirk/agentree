#!/usr/bin/env node
// Register maps. Format: skills/research-method/registers.md
// Usage:
//   registers.mjs check            check the file
//   registers.mjs list             one line per register: id, archive, images, title
//   registers.mjs show ID[/PART]   one register (or part), points sorted by image
// The file is paths.registers from the nearest agentree.json; set --file PATH to use another.
import { existsSync } from 'node:fs';
import { loadRegisters, sortedPoints } from '../lib/registers.mjs';
import { loadConfig } from '../lib/config.mjs';

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const args = process.argv.slice(2);
const f = args.indexOf('--file');
let file;
if (f >= 0) {
  file = args[f + 1];
  args.splice(f, 2);
  if (!file) fail('--file needs a path');
} else {
  try { file = loadConfig().paths.registers; } catch (e) { fail(e.message); }
}
const [cmd, target] = args;
if (!['check', 'list', 'show'].includes(cmd) || (cmd === 'show' && !target)) {
  fail('Usage: registers.mjs check | list | show ID[/PART]  [--file PATH]');
}
if (!existsSync(file)) fail(`${file}: not found`);

const { registers, errors } = loadRegisters(file);
if (errors.length) {
  console.error(`${file}: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
  process.exit(1);
}

if (cmd === 'check') {
  console.log(`${file}: ${Object.keys(registers).length} registers OK`);
} else if (cmd === 'list') {
  for (const [id, r] of Object.entries(registers)) {
    let images = r.images ?? '?';
    let parts = '';
    if (r.parts) {
      const ps = Object.values(r.parts);
      const known = ps.filter(p => Number.isInteger(p.images));
      if (images === '?' && known.length) images = `${known.length < ps.length ? '≥' : ''}${known.reduce((s, p) => s + p.images, 0)}`;
      parts = ` (${ps.length} parts)`;
    }
    console.log(`${id} | ${r.archive} | ${images} images${parts} | ${r.title}`);
  }
} else {
  const [id, partName] = target.split('/');
  const r = registers[id];
  if (!r) fail(`No register "${id}". Run: registers.mjs list`);
  const v = partName === undefined ? r : r.parts?.[partName];
  if (!v) fail(`No part "${partName}" in ${id}. Parts: ${Object.keys(r.parts ?? {}).join(', ') || 'none'}`);
  const lines = [`${id}${partName ? `/${partName}` : ''}: ${r.title} (${r.archive})`];
  if (v.where) lines.push(`where: ${Object.entries(v.where).map(([k, x]) => `${k} ${x}`).join('; ')}`);
  if (v.images) lines.push(`images: ${v.images}`);
  if (v.prefix) lines.push(`prefix: ${v.prefix}`);
  if (v.note) lines.push(`note: ${v.note}`);
  if (partName && r.note) lines.push(`register note: ${r.note}`);
  if (!partName && r.parts) {
    lines.push(`parts: ${Object.entries(r.parts).map(([n, p]) => `${n}${p.images ? ` (${p.images})` : ''}`).join(', ')}`);
  }
  const pts = sortedPoints(v.points);
  if (pts.length) lines.push('points:', ...pts.map(p => `  ${p.key}: ${p.text}`));
  console.log(lines.join('\n'));
}
