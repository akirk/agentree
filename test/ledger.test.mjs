import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLedger, hintIds, unattendedProblems } from '../lib/ledger.mjs';

const ok = {
  id: 'L001', date_logged: '2026-01-02', question: 'Q1', person: 'Anna Rossi',
  source: 'Parish X, baptisms 1750', image: 'ark:/1/2', page_type: 'register', box: '0.1,0.2,0.5,0.4',
  crop: 'review-1750-anna.jpg', verbatim: 'Anna filia Petri et Mariae', spelling_seen: 'Rossi',
  reading_by: 'reader, checked by me', status: 'confirmed', proof: 'direct', skeptic: 'ages fit', on_tree: true,
};
const lines = (...objs) => objs.map(o => JSON.stringify(o)).join('\n') + '\n';

test('a good ledger passes', () => {
  const { entries, errors } = checkLedger(lines(ok, { ...ok, id: 'L002', status: 'lead (needs a second record)', proof: '—', on_tree: false }));
  assert.deepEqual(errors, []);
  assert.equal(entries.length, 2);
});

test('notes after the status word are allowed', () => {
  const { errors } = checkLedger(lines({ ...ok, status: 'confirmed (user decision 2026-10-25)', proof: 'indirect: both parents named' }));
  assert.deepEqual(errors, []);
});

test('blank lines are skipped', () => {
  assert.deepEqual(checkLedger('\n' + lines(ok) + '\n\n').errors, []);
});

test('bad JSON and missing fields are reported with line numbers', () => {
  const { id, ...noId } = ok;
  const { errors } = checkLedger('{ nope\n' + lines(noId));
  assert.match(errors[0], /^line 1: not valid JSON/);
  assert.match(errors[1], /^line 2: missing "id"/);
});

test('duplicate ids', () => {
  const { errors } = checkLedger(lines(ok, ok));
  assert.deepEqual(errors, ['line 2 (L001): id also used on line 1']);
});

test('bad values', () => {
  const { errors } = checkLedger(lines({ ...ok, status: 'maybe', proof: 'vibes', date_logged: 'Oct 5', on_tree: 'yes', box: [1, 2] }));
  assert.equal(errors.length, 5);
});

test('a lead cannot be on the tree', () => {
  const { errors } = checkLedger(lines({ ...ok, status: 'lead', on_tree: true }));
  assert.deepEqual(errors, ['line 1 (L001): on the tree but status is not confirmed']);
});

test('needs_user and review are checked', () => {
  const good = checkLedger(lines(
    { ...ok, review: 'pending' },
    { ...ok, id: 'L002', review: 'done 2026-11-09 (user agreed)' },
    { ...ok, id: 'L003', status: 'lead', on_tree: false, needs_user: 'judgement' },
    { ...ok, id: 'L004', needs_user: 'reading' },
    { ...ok, id: 'L005', needs_user: 'judgement' }, // a tree fact in doubt, parked for the user
  ));
  assert.deepEqual(good.errors, []);
  const { errors } = checkLedger(lines(
    { ...ok, needs_user: 'maybe' },
    { ...ok, id: 'L002', review: 'later' },
    { ...ok, id: 'L003', status: 'lead', on_tree: false, review: 'pending' },
    { ...ok, id: 'L004', needs_user: 'judgement', on_tree: false },
  ));
  assert.equal(errors.length, 4);
  assert.match(errors[0], /needs_user/);
  assert.match(errors[1], /review/);
  assert.match(errors[2], /pending.*on_tree/);
  assert.match(errors[3], /judgement.*confirmed/);
});

test('unattendedProblems: tree additions need review pending, nothing comes off', () => {
  const lead = { ...ok, status: 'lead', on_tree: false };
  assert.equal(unattendedProblems([lead], [ok]).length, 1);
  assert.deepEqual(unattendedProblems([lead], [{ ...ok, review: 'pending' }]), []);
  assert.deepEqual(unattendedProblems([ok], [ok]), []);
  assert.match(unattendedProblems([ok], [lead])[0], /off the tree/);
  assert.match(unattendedProblems([ok], [])[0], /off the tree/);
  assert.equal(unattendedProblems([], [ok, { ...ok, id: 'L002' }, { ...ok, id: 'L003', review: 'pending' }]).length, 2);
});

test('hintIds lists the Ancestry hint ids cited in sources', () => {
  const { entries } = checkLedger(lines(
    { ...ok, source: 'Ancestry hint 1008: member tree 70, person 80' },
    { ...ok, id: 'L002', source: 'Ancestry hint 95: photo m-1, same as Ancestry hint 1008' },
    { ...ok, id: 'L003', source: 'Parish X, baptisms 1750' },
  ));
  assert.deepEqual(hintIds(entries), ['95', '1008']);
});

test('ledger.mjs hints prints the ids as a list', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-'));
  const file = join(dir, 'ledger.jsonl');
  writeFileSync(file, lines({ ...ok, source: 'Ancestry hint 7: record 100/7' }));
  const bin = fileURLToPath(new URL('../bin/ledger.mjs', import.meta.url));
  const r = spawnSync('node', [bin, 'hints', file]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.toString().trim(), '["7"]');
  assert.equal(spawnSync('node', [bin]).status, 1);
});

test('ask: a question with choices, an optional word box and lines', () => {
  const ask = {
    question: 'Is this name Anna or Agata?', where: 'Line 3, after "Petri et"', choices: ['Anna', 'Agata'], box: '0.4,0.5,0.5,0.55',
    lines: [{ box: [0.1, 0.4, 0.9, 0.44], text: 'Die 12 Maij', en: 'On 12 May' }, { text: 'no box here' }],
  };
  assert.deepEqual(checkLedger(lines({ ...ok, ask })).errors, []);
  assert.deepEqual(checkLedger(lines({ ...ok, ask: { question: 'Which?', choices: [] } })).errors, []);
  const bad = checkLedger(lines({ ...ok, ask: { question: '', choices: ['A', 3], box: '0.5,0.5,0.4,0.6', lines: [{ text: 'x', box: '1,2' }, 'y'] } })).errors;
  assert.deepEqual(bad.map(e => e.replace(/^line 1 \(L001\): /, '')), [
    '"ask.question" must be a non-empty string',
    '"ask.choices" must be a list of non-empty strings',
    '"ask.box" must be "x0,y0,x1,y1" as fractions',
    '"ask.lines[0].box" must be "x0,y0,x1,y1" as fractions',
    '"ask.lines[1].text" must be a string',
  ]);
  assert.match(checkLedger(lines({ ...ok, ask: 'which?' })).errors[0], /"ask" must be an object/);
  const ex = { image: 'archive/x/x-3.jpg', box: '0.1,0.1,0.2,0.15', label: "his g in 'figlia'" };
  assert.deepEqual(checkLedger(lines({ ...ok, ask: { ...ask, examples: [ex] } })).errors, []);
  const exBad = checkLedger(lines({ ...ok, ask: { ...ask, examples: [{ image: '', box: '1,1', label: '' }, 'x'] } })).errors;
  assert.deepEqual(exBad.map(e => e.replace(/^line 1 \(L001\): /, '')), [
    '"ask.examples[0].image" must name the image',
    '"ask.examples[0].box" must be "x0,y0,x1,y1" as fractions',
    '"ask.examples[0].label" must be a non-empty string',
    '"ask.examples[1]" must be an object',
  ]);
});
