#!/usr/bin/env node
// Ledger lookups. Format: skills/research-method/ledger.md
// Usage:
//   ledger.mjs hints [ledger.jsonl]   Ancestry hint ids already logged, as a list to pass as `skip` to agentree.anc.hints
//   ledger.mjs queue                  What waits on the user: tree additions to review, judgement calls, readings
//   ledger.mjs queue --after ID       Ledger ids that rest on line ID (later finds about the ancestors it reached)
//   ledger.mjs renumber [--base REF] [--dry-run]
//                                     After a merge: give this branch's lines whose ids clash with the base's
//                                     the next free ids, in the ledger, tree, log and coverage (ledger.md)
// With no file, uses paths.ledger (and paths.tree) from the nearest agentree.json.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { checkLedgerFile, hintIds } from '../lib/ledger.mjs';
import { loadConfig } from '../lib/config.mjs';
import { builtOn, reviewQueue } from '../lib/queue.mjs';
import { clashes, lostIds, swapIds } from '../lib/renumber.mjs';

const usage = 'Usage: ledger.mjs hints [ledger.jsonl] | ledger.mjs queue [--after ID] | ledger.mjs renumber [--base REF] [--dry-run]';

// Node keeps only 1 MB of a command's output by default; research ledgers grow past that.
const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 1 << 30 });
  if (r.error) throw new Error(`git ${args[0]} failed: ${r.error.message}`);
  return r;
};

function renumber(args) {
  const cfg = loadConfig();
  const top = git(cfg.root, 'rev-parse', '--show-toplevel');
  if (top.status !== 0) throw new Error('Not in a git repository.');
  const repo = top.stdout.trim();
  const i = args.indexOf('--base');
  if (i >= 0 && !args[i + 1]) throw new Error(usage);
  const tries = i >= 0 ? [args[i + 1]] : ['@{upstream}', 'origin/main', 'main', 'master'];
  const base = tries.find(r => git(repo, 'rev-parse', '--verify', '--quiet', `${r}^{commit}`).status === 0);
  if (!base) throw new Error(i >= 0 ? `${args[i + 1]}: no such branch or commit.` : 'No base branch found. Pass --base REF (the branch you merged).');
  const atBase = file => {
    const r = git(repo, 'show', `${base}:${relative(repo, file).split('\\').join('/')}`);
    return r.status === 0 ? r.stdout : null;
  };
  if (!existsSync(cfg.paths.ledger)) throw new Error(`${cfg.paths.ledger}: not found`);
  const ledger = readFileSync(cfg.paths.ledger, 'utf8');
  if (/^<{7}( |$)/m.test(ledger)) throw new Error('The ledger still has merge conflict marks. Keep both sides\' lines, remove the marks, then run this again.');
  const baseLedger = atBase(cfg.paths.ledger);
  const lost = lostIds(ledger, baseLedger);
  if (lost.length) throw new Error(`Lines on ${base} are missing from the ledger: ${lost.join(', ')}. A merge dropped them. Restore them from ${base} first, then run this again. Tell the user.`);
  const { map, problems } = clashes(ledger, baseLedger);
  if (problems.length) throw new Error(problems.join('\n'));
  if (!Object.keys(map).length) { console.log(`No clashing ids (base: ${base}).`); return; }
  for (const [from, to] of Object.entries(map)) console.log(`${from} -> ${to}`);
  const dry = args.includes('--dry-run');
  for (const file of [cfg.paths.ledger, cfg.paths.tree, cfg.paths.log, cfg.paths.coverage]) {
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (/^<{7}( |$)/m.test(text)) throw new Error(`${file} still has merge conflict marks. Resolve them, then run this again.`);
    const r = swapIds(text, atBase(file), map);
    if (!r.changed) continue;
    if (!dry) writeFileSync(file, r.text);
    console.log(`${relative(repo, file)}: ${r.changed} line${r.changed === 1 ? '' : 's'}`);
  }
  console.log(dry ? 'Dry run: nothing written.' : `Base: ${base}. Run checkledger and tree check, then commit.`);
}
const [cmd, ...rest] = process.argv.slice(2);

const short = e => `${e.id}  ${e.person ?? ''}  — ${String(e.skeptic ?? '').replace(/\s+/g, ' ').slice(0, 80)}`;

try {
  if (cmd === 'hints') {
    const { entries } = checkLedgerFile(rest[0] ?? loadConfig().paths.ledger);
    console.log(JSON.stringify(hintIds(entries)));
  } else if (cmd === 'queue') {
    const { paths } = loadConfig();
    const { entries } = existsSync(paths.ledger) ? checkLedgerFile(paths.ledger) : { entries: [] };
    if (rest[0] === '--after') {
      if (!rest[1]) throw new Error(usage);
      if (!existsSync(paths.tree)) throw new Error(`${paths.tree}: not found`);
      for (const id of builtOn(JSON.parse(readFileSync(paths.tree, 'utf8')), entries, rest[1])) console.log(id);
    } else {
      const q = reviewQueue(entries);
      for (const [title, list] of [['Reviews', q.reviews], ['Judgement calls', q.judgements], ['Readings', q.readings]]) {
        console.log(`${title} (${list.length})`);
        for (const e of list) console.log(`  ${short(e)}`);
      }
    }
  } else if (cmd === 'renumber') {
    renumber(rest);
  } else {
    throw new Error(usage);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
