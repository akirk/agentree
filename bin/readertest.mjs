#!/usr/bin/env node
// Reader accuracy test. Format and use: skills/research-method/reader-test.md
// Usage:
//   readertest.mjs list                      test items: ledger lines with a checked reading and a crop on disk
//   readertest.mjs brief OUTDIR [--n N]      write OUTDIR/brief.txt for a reader (N items, default all)
//   readertest.mjs score OUTDIR              score the reader's OUTDIR/<id>.txt files against the ledger
// Uses paths.ledger and paths.crops from the nearest agentree.json (or --config FILE).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkLedgerFile } from '../lib/ledger.mjs';
import { loadConfig } from '../lib/config.mjs';
import { buildSet, scoreReading } from '../lib/readertest.mjs';

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
const usage = 'Usage: readertest.mjs list | brief OUTDIR [--n N] | score OUTDIR  [--config FILE]';

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length;) {
  if (!args[i].startsWith('--')) { i++; continue; }
  if (args[i + 1] === undefined) fail(`${args[i]} needs a value\n${usage}`);
  opt[args[i].slice(2)] = args[i + 1];
  args.splice(i, 2);
}
const [cmd, out] = args;

let cfg;
try { cfg = opt.config ? loadConfig(opt.config) : loadConfig(); } catch (e) { fail(e.message); }
if (!existsSync(cfg.paths.ledger)) fail(`${cfg.paths.ledger}: not found`);
const { entries } = checkLedgerFile(cfg.paths.ledger);
const items = buildSet(entries, cfg.paths.crops);

if (cmd === 'list') {
  for (const it of items) console.log(`${it.id} | ${it.keys.length} keys | ${it.crop}`);
  console.log(`${items.length} test items (crops in ${cfg.paths.crops})`);
} else if (cmd === 'brief') {
  if (!out) fail(usage);
  const n = opt.n ? Number(opt.n) : items.length;
  if (!(n > 0)) fail('--n must be a number above 0');
  if (!items.length) fail('No test items. Run: readertest.mjs list');
  const dir = resolve(out);
  mkdirSync(dir, { recursive: true });
  const chosen = items.slice(0, n);
  const lines = [
    'READER TEST. Transcribe each image below exactly as written: every word you can read, in the original language and spelling, no translation, [?] for unclear letters. Use crops if you need them (python3 <plugin>/tools/box.py IN OUT x0 y0 x1 y1). Do not look anywhere else for the answers.',
    `Write each transcription to ${dir}/<ID>.txt (plain text, nothing else in the file).`,
    'FINAL ANSWER: one line per image: ID, done or failed.',
    '',
    ...chosen.map(it => `${it.id}: ${it.crop}`),
  ];
  writeFileSync(join(dir, 'brief.txt'), lines.join('\n') + '\n');
  console.log(`${join(dir, 'brief.txt')}: ${chosen.length} items. Give it to the reader, then run: readertest.mjs score ${out}`);
} else if (cmd === 'score') {
  if (!out) fail(usage);
  const dir = resolve(out);
  let found = 0, total = 0, done = 0;
  for (const it of items) {
    const f = join(dir, `${it.id}.txt`);
    if (!existsSync(f)) continue;
    done++;
    const s = scoreReading(it, readFileSync(f, 'utf8'));
    found += s.found;
    total += s.total;
    console.log(`${s.id} | ${s.found}/${s.total} keys${s.missed.length ? ` | missed: ${s.missed.join(', ')}` : ''}`);
  }
  if (!done) fail(`No <ID>.txt readings in ${dir}`);
  console.log(`${done} readings: ${found}/${total} keys (${Math.round((100 * found) / total)}%)`);
} else {
  fail(usage);
}
