#!/usr/bin/env node
// The family tree file. Format: skills/research-method/tree.md
// Usage:
//   tree.mjs check            check the file (and, for the project's tree, that it matches the ledger)
//   tree.mjs gedcom [OUT]     write it as GEDCOM 5.5.1 (default: stdout)
//   tree.mjs view [OUT]       write the tree viewer, one HTML file (default: tree.html next to the tree); --from ID to start from someone
//   tree.mjs import GED OUT   read a GEDCOM file (or a .zip holding one) from another program into a new tree-format file (leads, not the tree)
//   tree.mjs keep [GED]       save an export (default: the newest .ged/.zip in paths.downloads) as a dated version in <archive>/gedcom and show what changed since the last one
//   tree.mjs diff OLD NEW     what changed between two GEDCOM files: people added, changed, removed; new attached images
//   tree.mjs sources GED NAME one person's citations and attached-image titles in a GEDCOM file
//   tree.mjs find SURNAME [--given NAME] [--years FROM-TO] [--exact] [--limit N]   who is already on the tree (every spelling from agentree.json)
//   tree.mjs relate A B       how B is related to A, and the line joining them; A and B are ids or names ("Anna Rossi")
// The file is paths.tree from the nearest agentree.json; set --file PATH to use another.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { checkLedgerLinks, checkTree, livingIds, toGedcom } from '../lib/tree.mjs';
import { checkLedgerFile } from '../lib/ledger.mjs';
import { buildViewer } from '../lib/viewer.mjs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fromGedcom } from '../lib/gedcom.mjs';
import { diffGedcom, formatDiff, formatSources, personSources } from '../lib/geddiff.mjs';
import { gedcomText, keepExport, newestExport } from '../lib/gedfiles.mjs';
import { loadConfig } from '../lib/config.mjs';
import { findPeople, formatPerson } from '../lib/treefind.mjs';
import { spellings } from '../lib/names.mjs';
import { parseYears } from '../lib/years.mjs';

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const args = process.argv.slice(2);
const readGed = f => {
  if (!existsSync(f)) fail(`${f}: not found`);
  try { return gedcomText(f); } catch (e) { fail(`${f}: ${e.message}`); }
};
if (args[0] === 'diff') {
  const [, a, b] = args;
  if (!a || !b) fail('Usage: tree.mjs diff OLD.ged NEW.ged   (or .zip)');
  process.stdout.write(formatDiff(diffGedcom(readGed(a), readGed(b))));
  process.exit(0);
}
if (args[0] === 'sources') {
  const [, ged, query] = args;
  if (!ged || !query) fail('Usage: tree.mjs sources GED "NAME"');
  const list = personSources(readGed(ged), query);
  if (!list.length) fail(`${query}: no one in ${ged} by that name`);
  process.stdout.write(formatSources(list));
  process.exit(0);
}
if (args[0] === 'keep') {
  let cfg;
  try { cfg = loadConfig(); } catch (e) { fail(e.message); }
  const src = args[1] ?? newestExport(cfg.paths.downloads);
  if (!src) fail(`No .ged or .zip in ${cfg.paths.downloads}; name the file: tree.mjs keep FILE`);
  readGed(src);
  const dir = join(cfg.paths.archive, 'gedcom');
  const r = keepExport(src, dir);
  if (r.same) console.log(`${src}: same as ${basename(r.file)}; nothing new`);
  else {
    console.log(`${src} -> ${r.file}${r.previous ? '' : ' (the first version: nothing to compare with yet)'}`);
    if (r.diff) process.stdout.write(r.diff);
  }
  process.exit(0);
}
if (args[0] === 'import') {
  const [, ged, out] = args;
  if (!ged || !out) fail('Usage: tree.mjs import GEDCOM-FILE|ZIP OUT.json');
  if (existsSync(out)) fail(`${out} exists: choose a new file name`);
  let r;
  try {
    r = fromGedcom(gedcomText(ged));
  } catch (e) { fail(`${ged}: ${e.message}`); }
  const errors = checkTree(r.tree);
  if (errors.length) fail(`${ged}: the import has ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
  writeFileSync(out, JSON.stringify(r.tree, null, 2) + '\n');
  const n = k => r.tree[k].length;
  console.log(`${out}: ${n('people')} people, ${n('families')} families, ${n('sources')} sources`);
  if (r.warnings.length) console.log(`Dates to check by hand (${r.warnings.length}):\n  ${r.warnings.join('\n  ')}`);
  const sk = Object.entries(r.skipped).sort((a, b) => b[1] - a[1]);
  if (sk.length) console.log(`Not imported: ${sk.map(([t, c]) => `${t} ×${c}`).join(', ')}`);
  process.exit(0);
}
const opt = name => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  if (!v) fail(`${name} needs a value`);
  return v;
};
const fileOpt = opt('--file'), from = opt('--from');
const given = opt('--given'), years = opt('--years'), limitOpt = opt('--limit');
const exact = args.includes('--exact');
if (exact) args.splice(args.indexOf('--exact'), 1);
let file, ledgerFile, cropsDir, surnames = [], givenNames = [];
try {
  const cfg = loadConfig();
  surnames = cfg.surnames ?? [];
  givenNames = cfg.givenNames ?? [];
  if (!fileOpt) ({ tree: file, ledger: ledgerFile, crops: cropsDir } = cfg.paths);
} catch (e) { if (!fileOpt) fail(e.message); }
if (fileOpt) file = fileOpt;
const [cmd, out] = args;
if (!['check', 'gedcom', 'view', 'find', 'relate'].includes(cmd)) fail('Usage: tree.mjs check | gedcom [OUT] | view [OUT.html] [--from ID] | find SURNAME [--given NAME] [--years FROM-TO] [--exact] [--limit N] | relate A B  [--file PATH] | import GEDCOM-FILE OUT.json | keep [GED] | diff OLD NEW | sources GED NAME');
if (cmd === 'find' && !out) fail('Usage: tree.mjs find SURNAME [--given NAME] [--years FROM-TO] [--exact] [--limit N]');
if (cmd === 'relate' && args.length !== 3) fail('Usage: tree.mjs relate A B   (ids, or names in quotes: "Anna Rossi")');
if (!existsSync(file)) fail(`${file}: not found`);

let tree;
try { tree = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { fail(`${file}: ${e.message}`); }
const errors = checkTree(tree);
const problems = `${file}: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`;
// find and relate still work on a tree with problems (as names.mjs search does) and say so at the end.
if (errors.length && cmd !== 'find' && cmd !== 'relate') fail(problems);
const problemNote = errors.length ? `The tree has ${errors.length} problem(s), run tree.mjs check` : '';

const n = k => (tree[k] || []).length;
if (cmd === 'relate') {
  const { pickPerson, relate } = await import('../lib/relate.mjs');
  const pick = q => {
    const r = pickPerson(tree, q);
    if (r.person) return r.person;
    if (!r.matches.length) fail(`${q}: no one on the tree by that id or name (try tree.mjs find)`);
    fail(`${q}: ${r.matches.length} people match; use an id:\n` +
      r.matches.slice(0, 20).map(p => formatPerson(tree, { person: p })).join('\n'));
  };
  const a = pick(args[1]), b = pick(args[2]);
  if (a === b) fail(`${args[1]} and ${args[2]} are the same person (${a.id})`);
  const r = relate(tree, a.id, b.id);
  if (!r.relation) console.log(`${b.name} (${b.id}) and ${a.name} (${a.id}): not related on the tree (no shared ancestor, not joined by a marriage)`);
  else {
    console.log(`${b.name} (${b.id}): ${r.relation}`);
    if (r.shared.length) console.log(`Nearest shared ancestor${r.shared.length > 1 ? 's' : ''}: ${r.shared.join(' and ')}`);
    console.log(r.line);
  }
  if (problemNote) console.log(problemNote);
} else if (cmd === 'check') {
  // The project's own tree is also checked against the ledger; a file named with --file (an import) is not.
  let note = '';
  if (ledgerFile && existsSync(ledgerFile)) {
    const led = checkLedgerFile(ledgerFile);
    if (led.errors.length) fail(`${ledgerFile}: ${led.errors.length} problem(s); fix the ledger first (checkledger.mjs)`);
    const links = checkLedgerLinks(tree, led.entries);
    if (links.errors.length) fail(`${file}: doesn't match the ledger, ${links.errors.length} problem(s)\n  ${links.errors.join('\n  ')}`);
    if (!links.linked) note = '\nNo source lists ledger ids yet, so the tree was not checked against the ledger.';
    else if (links.unlinked.length) note = `\nSources with no ledger ids (${links.unlinked.length}): ${links.unlinked.join(', ')}`;
  }
  console.log(`${file}: ${n('people')} people, ${n('families')} families, ${n('sources')} sources OK (${livingIds(tree).size} treated as living)${note}`);
} else if (cmd === 'find') {
  let range = {};
  if (years) { range = parseYears(years); if (!range) fail('--years must look like 1700-1750, 1700-, -1750 or 1720'); }
  const limit = limitOpt ? Number(limitOpt) : 20;
  if (!(limit > 0)) fail('--limit must be a number above 0');
  const list = exact ? [out] : spellings(out, surnames);
  let people, lines;
  try {
    people = findPeople(tree, list, { given, givenNames, ...range });
    lines = people.slice(0, limit).map(p => formatPerson(tree, p));
  } catch { fail(problems); }
  for (const l of lines) console.log(l);
  console.log(`${people.length} on the tree${people.length > limit ? ` (first ${limit} shown; add --given, --years or --limit)` : ''}` +
    `${errors.length ? `; the tree has ${errors.length} problem(s), run tree.mjs check` : ''}`);
} else if (cmd === 'view') {
  // One HTML file, next to the tree by default. It holds living people's details: for your own computer.
  if (from && !(tree.people || []).some(p => p.id === from)) fail(`--from ${from}: no person with that id`);
  const html = out || join(dirname(file), 'tree.html');
  const entries = ledgerFile && existsSync(ledgerFile) ? checkLedgerFile(ledgerFile).entries : [];
  const crops = cropsDir ? relative(dirname(resolve(html)), cropsDir).split(sep).join('/') + '/' : '';
  writeFileSync(html, buildViewer({ tree, entries, crops, from }));
  console.log(`${html}: ${n('people')} people. Open it in a browser. It includes living people's details: don't publish it.`);
} else if (out) {
  // Keep the old file when only the header date would change, so a committed file changes only with the tree.
  const ged = toGedcom(tree, { surnames });
  const undated = s => s.replace(/^(0 HEAD\r\n(?:[1-9] .*\r\n)*?)1 DATE .*\r\n/, '$1');
  if (existsSync(out) && undated(readFileSync(out, 'utf8')) === undated(ged)) {
    console.log(`${out}: unchanged`);
  } else {
    writeFileSync(out, ged);
    console.log(`${out}: ${n('people')} people, ${n('families')} families, ${n('sources')} sources`);
  }
} else {
  process.stdout.write(toGedcom(tree, { surnames }));
}
