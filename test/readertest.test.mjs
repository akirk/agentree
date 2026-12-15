import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSet, findCrop, isChecked, keysOf, scoreReading } from '../lib/readertest.mjs';

const base = { date_logged: '2026-01-01', person: 'x', source: 'x', status: 'confirmed', on_tree: true };
const verbatim = "Die 3 Martii 1750 Anna filia Petri Rossi et Mariae D'Amico coniugum, Giac.mo [?]oni patrinus";

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research', 'crops', 'sub'), { recursive: true });
  writeFileSync(join(dir, 'research/crops/review-a.jpg'), '');
  writeFileSync(join(dir, 'research/crops/sub/hit-b.jpg'), '');
  const lines = [
    { ...base, id: 'L001', verbatim, crop: 'review-a.jpg', reading_by: 'reader, checked by me' },
    { ...base, id: 'L002', verbatim: 'Joseph Bianchi 1801', crop: 'scratch r3/x.jpg; sub/hit-b.jpg', reading_by: 'reader + me' },
    { ...base, id: 'L003', verbatim: 'Lucia', crop: 'gone.jpg', reading_by: 'me' },
    { ...base, id: 'L004', verbatim: 'Paolo Neri', crop: 'review-a.jpg', reading_by: 'reader', status: 'lead', on_tree: false },
  ];
  writeFileSync(join(dir, 'research/ledger.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  writeFileSync(join(dir, 'agentree.json'), '{}');
  return dir;
}

test('isChecked', () => {
  assert.equal(isChecked({ status: 'confirmed' }), true);
  assert.equal(isChecked({ status: 'lead', reading_by: 'reader, checked by me on the crop' }), true);
  assert.equal(isChecked({ status: 'lead', reading_by: 'user' }), true);
  assert.equal(isChecked({ status: 'lead', reading_by: 'reader rd4 (Sonnet)' }), false);
  assert.equal(isChecked({ status: 'lead' }), false);
});

test('keysOf: capitalised words and years, folded, [?] words skipped', () => {
  assert.deepEqual(keysOf({ verbatim }), ['die', 'marti', '1750', 'ana', 'petri', 'rosi', 'mariae', 'damico', 'giacmo']);
  assert.deepEqual(keysOf({ verbatim, test_keys: ['Petri Rossi', '1750'] }), ['petri', 'rosi', '1750']);
});

test('findCrop takes the first existing image named', () => {
  const dir = project();
  const crops = join(dir, 'research/crops');
  assert.equal(findCrop('scratch r3/x.jpg; sub/hit-b.jpg', crops), join(crops, 'sub/hit-b.jpg'));
  assert.equal(findCrop('somewhere/review-a.jpg', crops), join(crops, 'review-a.jpg'));
  assert.equal(findCrop('', crops), null);
});

test('buildSet keeps checked readings with a crop on disk', () => {
  const dir = project();
  const lines = readFileSync(join(dir, 'research/ledger.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(buildSet(lines, join(dir, 'research/crops')).map(i => i.id), ['L001', 'L002']);
});

test('scoreReading', () => {
  const item = { id: 'L001', keys: keysOf({ verbatim }) };
  assert.deepEqual(scoreReading(item, verbatim).missed, []);
  const s = scoreReading(item, 'Die 3 Martii 1750 Anna filia Petri Russo et Mariae Damico; Giacomo');
  assert.equal(s.found, 7);
  assert.deepEqual(s.missed, ['rosi', 'giacmo']);
});

test('CLI list, brief, score', () => {
  const dir = project();
  const cli = fileURLToPath(new URL('../bin/readertest.mjs', import.meta.url));
  const run = (...a) => spawnSync('node', [cli, ...a], { cwd: dir, encoding: 'utf8' });
  assert.match(run('list').stdout, /2 test items/);
  assert.match(run('brief', 'out', '--n', '1').stdout, /1 items/);
  const brief = readFileSync(join(dir, 'out/brief.txt'), 'utf8');
  assert.match(brief, /^L001: .*review-a.jpg$/m);
  assert.doesNotMatch(brief, /L002|Petri/);
  assert.equal(run('score', 'out').status, 1);
  writeFileSync(join(dir, 'out/L001.txt'), verbatim.replace('Rossi', 'Russo'));
  const s = run('score', 'out');
  assert.match(s.stdout, /L001 \| 8\/9 keys \| missed: rosi/);
  assert.match(s.stdout, /1 readings: 8\/9 keys \(89%\)/);
});
