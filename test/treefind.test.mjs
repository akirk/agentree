import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPeople, formatPerson } from '../lib/treefind.mjs';
import { fold, givenMatch } from '../lib/names.mjs';
import { parseYears } from '../lib/years.mjs';

const surnames = [{ name: 'Rossi', variants: ['Russo'] }];
const tree = () => ({
  people: [
    { id: 'giovanni', name: 'Giovanni Rossi', sex: 'm', birth: { date: '1815-12-13', place: 'Town X' }, death: { date: '1881' } },
    { id: 'anna', name: 'Anna di Stefano', sex: 'f' },
    { id: 'pietro', name: 'Pietro “Pete” Russo', sex: 'm' },
    { id: 'rosa', name: 'Rosa Rossi', sex: 'f' },
    { id: 'ugo', name: 'Ugo Rossini', sex: 'm', birth: { date: '1820' } },
  ],
  families: [
    { id: 'f1', partners: ['giovanni', 'anna'], children: ['pietro'], marriage: { date: '1845-02-10' } },
  ],
});
const ids = r => r.map(x => x.person.id);

test('parseYears', () => {
  assert.deepEqual(parseYears('1700-1750'), { from: 1700, to: 1750 });
  assert.deepEqual(parseYears('1700-'), { from: 1700, to: undefined });
  assert.deepEqual(parseYears('-1750'), { from: undefined, to: 1750 });
  assert.deepEqual(parseYears('1720'), { from: 1720, to: 1720 });
  for (const bad of ['x', '17', '-', '1700 1750']) assert.equal(parseYears(bad), null, bad);
});

test('findPeople: surname spellings, then people married to one', () => {
  const t = tree();
  assert.deepEqual(ids(findPeople(t, ['Rossi', 'Russo'])), ['giovanni', 'pietro', 'rosa', 'anna']);
  assert.equal(findPeople(t, ['Rossi', 'Russo']).find(x => x.person.id === 'anna').byMarriage, true);
  assert.deepEqual(ids(findPeople(t, ['ROSSI'])), ['giovanni', 'rosa', 'anna']); // whole words: not Rossini
});

test('findPeople: given name and nickname', () => {
  const t = tree();
  assert.deepEqual(ids(findPeople(t, ['Russo'], { given: 'pete' })), ['pietro']);
  assert.deepEqual(ids(findPeople(t, ['Russo'], { given: 'Pie' })), ['pietro']);
  assert.deepEqual(ids(findPeople(t, ['Rossi'], { given: 'Maria' })), []);
  // other forms of the same name, from the project's givenNames groups
  const givenNames = [['Pietro', 'Peter'], ['Rosa', 'Rose']];
  assert.deepEqual(ids(findPeople(t, ['Russo'], { given: 'Peter' })), []);
  assert.deepEqual(ids(findPeople(t, ['Russo'], { given: 'Peter', givenNames })), ['pietro']);
  assert.deepEqual(ids(findPeople(t, ['Rossi'], { given: 'Rose', givenNames })), ['rosa']);
});

test('givenMatch: prefix of the typed name, whole words for its other forms', () => {
  const w = s => fold(s);
  const groups = [['Giuseppe', 'Joseph', 'Joe'], ['Anne', 'Anna']];
  assert.equal(givenMatch('Joseph', groups)(w('Giuseppe')), true);
  assert.equal(givenMatch('giuseppe', groups)(w('Joe')), true);
  assert.equal(givenMatch('Joseph')(w('Giuseppe')), false);
  assert.equal(givenMatch('Gius', groups)(w('Giuseppe')), true);
  assert.equal(givenMatch('Anne', groups)(w('Anna')), true);
  assert.equal(givenMatch('Anne', groups)(w('Annunziata')), false);
});

test('findPeople: years, estimated from marriages; undated people last', () => {
  const t = tree();
  // Giovanni 1815-1881; Anna dated by her 1845 marriage; Pietro by his parents' marriage; Rosa undated.
  assert.deepEqual(ids(findPeople(t, ['Rossi', 'Russo'], { from: 1850, to: 1860 })), ['giovanni', 'pietro', 'anna', 'rosa']);
  const late = findPeople(t, ['Rossi', 'Russo'], { from: 1900 });
  assert.deepEqual(ids(late), ['pietro', 'anna', 'rosa']);
  assert.equal(late.at(-1).undated, true);
  assert.deepEqual(ids(findPeople(t, ['Rossi'], { to: 1700 })), ['rosa']);
});

test('formatPerson is one short line', () => {
  const t = tree();
  const [g, , , a] = findPeople(t, ['Rossi', 'Russo']);
  assert.equal(formatPerson(t, g), 'giovanni | Giovanni Rossi | b. 1815-12-13 Town X | d. 1881 | sp. Anna di Stefano (m. 1845-02-10)');
  assert.equal(formatPerson(t, a), 'anna | Anna di Stefano (by marriage) | sp. Giovanni Rossi (m. 1845-02-10)');
  assert.equal(formatPerson(t, findPeople(t, ['Russo'])[0]), 'pietro | Pietro “Pete” Russo | parents Giovanni Rossi × Anna di Stefano');
  assert.match(formatPerson(t, findPeople(t, ['Rossi'], { to: 1700 })[0]), /Rosa Rossi \(no dates on the tree\)$/);
});

test('CLI: tree.mjs find and names.mjs search', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research', 'name-index'), { recursive: true });
  writeFileSync(join(dir, 'research', 'tree.json'), JSON.stringify(tree()));
  writeFileSync(join(dir, 'agentree.json'), JSON.stringify({ surnames }));
  const run = (bin, ...a) => spawnSync('node', [fileURLToPath(new URL(`../bin/${bin}.mjs`, import.meta.url)), ...a], { cwd: dir, encoding: 'utf8' });

  const f = run('tree', 'find', 'Russo');
  assert.equal(f.status, 0, f.stderr);
  assert.match(f.stdout, /^giovanni \| Giovanni Rossi/);
  assert.match(f.stdout, /4 on the tree\n$/);
  assert.match(run('tree', 'find', 'Russo', '--exact').stdout, /^pietro .*\n1 on the tree\n$/);
  assert.match(run('tree', 'find', 'Rossi', '--limit', '1').stdout, /4 on the tree \(first 1 shown/);
  assert.match(run('tree', 'find', 'Rossi', '--given', 'Pete', '--years', '1840-').stdout, /^pietro .*\n1 on the tree\n$/);
  assert.equal(run('tree', 'find', 'Rossi', '--years', 'x').status, 1);
  assert.equal(run('tree', 'find').status, 1);

  assert.match(run('names', 'search', 'Rossi').stdout, /On the tree: 4 people with this surname or married to one \(add --given/);
  assert.match(run('names', 'search', 'Rossi', '--given', 'Anna').stdout, /On the tree: 1\nanna \| Anna di Stefano \(by marriage\)/);
  // Undated people kept by --years are counted separately.
  assert.match(run('names', 'search', 'Rossi', '--years', '1850-1860').stdout, /On the tree: 4 people .* one \(1 with no dates on the tree, kept in case\)/);
  assert.match(run('names', 'search', 'Rossi', '--given', 'Rosa', '--years', '1850').stdout, /On the tree: 1 \(1 with no dates on the tree, kept in case\)\nrosa /);

  // A tree with a problem (a family naming a missing person) is still searched, with a note.
  const bad = tree();
  bad.families.push({ id: 'f2', partners: ['rosa', 'nobody'] });
  writeFileSync(join(dir, 'research', 'tree.json'), JSON.stringify(bad));
  assert.equal(run('tree', 'check').status, 1);
  const b = run('tree', 'find', 'Rossi');
  assert.equal(b.status, 0, b.stderr);
  assert.match(b.stdout, /4 on the tree; the tree has \d+ problem\(s\), run tree\.mjs check\n$/);
  assert.match(run('names', 'search', 'Rossi').stdout, /On the tree: 4 people/);
});
