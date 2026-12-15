#!/usr/bin/env node
// Name index. Format: skills/research-method/name-index.md
// Usage:
//   names.mjs search SURNAME [--given NAME] [--role ROLE] [--type TYPE] [--years FROM-TO] [--exact] [--notes] [--limit N]
//                                  also lists who is already on the tree (paths.tree), with --given
//   names.mjs variants SURNAME     the spellings a search uses (from surnames in agentree.json), and its note
//   names.mjs check                check every line in the folder
// The folder is paths.nameIndex from the nearest agentree.json (or --config FILE); set --dir PATH to use another.
import { loadConfig } from '../lib/config.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { formatHit, readIndex, search, searchNotes, spellings, surnameEntry } from '../lib/names.mjs';
import { findPeople, formatPerson } from '../lib/treefind.mjs';
import { parseYears } from '../lib/years.mjs';

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
const usage = 'Usage: names.mjs search SURNAME [--given NAME] [--role ROLE] [--type TYPE] [--years FROM-TO] [--exact] [--notes] [--limit N] | variants SURNAME | check  [--dir PATH] [--config FILE]';

const args = process.argv.slice(2);
const opt = {};
const flags = new Set(['--exact', '--notes']);
for (let i = 0; i < args.length;) {
  if (!args[i].startsWith('--')) { i++; continue; }
  const k = args[i].slice(2);
  if (flags.has(args[i])) { opt[k] = true; args.splice(i, 1); continue; }
  if (args[i + 1] === undefined) fail(`${args[i]} needs a value\n${usage}`);
  opt[k] = args[i + 1];
  args.splice(i, 2);
}
const [cmd, surname] = args;

let cfg = null;
try { cfg = opt.config ? loadConfig(opt.config) : loadConfig(); } catch (e) { if (!opt.dir || opt.config) fail(e.message); }
const dir = opt.dir ?? cfg.paths.nameIndex;
const surnames = cfg?.surnames ?? [];

if (cmd === 'variants') {
  if (!surname) fail(usage);
  console.log(spellings(surname, surnames).join(', '));
  const note = surnameEntry(surname, surnames)?.note;
  if (note) console.log(`note: ${note}`);
} else if (cmd === 'check') {
  const { entries, errors } = readIndex(dir);
  if (errors.length) {
    // One line per file: count and first problem.
    const byFile = new Map();
    for (const err of errors) {
      const f = err.slice(0, err.indexOf(':'));
      if (!byFile.has(f)) byFile.set(f, { n: 0, first: err });
      byFile.get(f).n++;
    }
    const lines = [...byFile].map(([f, { n, first }]) => `${f}: ${n} problem(s), first: ${first.slice(f.length + 1)}`);
    fail(`${dir}: ${errors.length} problem(s) in ${byFile.size} file(s); ${entries.length} entries OK\n  ${lines.join('\n  ')}`);
  }
  console.log(`${dir}: ${entries.length} entries OK`);
} else if (cmd === 'search') {
  if (!surname) fail(usage);
  let from, to;
  if (opt.years) {
    const y = parseYears(opt.years);
    if (!y) fail('--years must look like 1700-1750, 1700-, -1750 or 1720');
    ({ from, to } = y);
  }
  const limit = opt.limit ? Number(opt.limit) : 100;
  if (!(limit > 0)) fail('--limit must be a number above 0');
  const list = opt.exact ? [surname] : spellings(surname, surnames);
  const { entries, errors } = readIndex(dir);
  const filters = { given: opt.given, givenNames: cfg?.givenNames, role: opt.role, type: opt.type, from, to };
  const hits = search(entries, list, filters);
  // Note-only matches: same type/year filters; given and role can't apply to a note.
  const notes = searchNotes(entries, list, hits, { type: opt.type, from, to });
  console.log(`Spellings: ${list.join(', ')} (case, accents, j/y/i and doubled letters ignored)`);
  for (const h of hits.slice(0, limit)) console.log(formatHit(h));
  if (opt.notes) for (const h of notes.slice(0, limit)) console.log(formatHit(h, 300, true));
  console.log(`${hits.length} entries${hits.length > limit ? ` (first ${limit} shown; use --limit)` : ''}` +
    `; ${notes.length} more name it only in the note${opt.notes ? '' : ' (add --notes to list them)'}` +
    `${errors.length ? `; ${new Set(errors.map(x => x.split(': ')[0])).size} bad lines skipped (run check)` : ''}`);
  // Who is already on the tree, so a "new" person is checked against it before any research.
  const treeFile = cfg?.paths?.tree;
  if (treeFile && existsSync(treeFile)) {
    let tree = null;
    try { tree = JSON.parse(readFileSync(treeFile, 'utf8')); } catch { console.log(`On the tree: ${treeFile} is not valid JSON, not searched`); }
    let people = null, lines = [];
    if (tree) {
      try {
        people = findPeople(tree, list, { given: opt.given, givenNames: cfg?.givenNames, from, to });
        if (opt.given) lines = people.slice(0, limit).map(p => formatPerson(tree, p));
      } catch { console.log(`On the tree: ${treeFile} has problems, not searched (run tree.mjs check)`); }
    }
    if (people) {
      const undated = people.filter(p => p.undated).length;
      const note = undated ? ` (${undated} with no dates on the tree, kept in case)` : '';
      if (!opt.given) console.log(`On the tree: ${people.length} people with this surname or married to one${note} (add --given to list them)`);
      else {
        console.log(`On the tree: ${people.length}${note}`);
        for (const l of lines) console.log(l);
      }
    }
  }
} else {
  fail(usage);
}
