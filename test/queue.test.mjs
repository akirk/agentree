import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtOn, reviewQueue } from '../lib/queue.mjs';

const L = (id, date_logged, o = {}) => ({ id, date_logged, person: `Person ${id}`, status: 'confirmed', on_tree: true, skeptic: `notes for ${id}`, ...o });

test('reviewQueue groups and orders oldest first', () => {
  const q = reviewQueue([
    L('L005', '2026-11-07', { review: 'pending' }),
    L('L002', '2026-11-06', { review: 'pending' }),
    L('L003', '2026-11-06', { status: 'lead', on_tree: false, needs_user: 'judgement' }),
    L('L004', '2026-11-06', { needs_user: 'reading' }),
    L('L001', '2026-11-01', { review: 'done 2026-11-02' }),
  ]);
  assert.deepEqual(q.reviews.map(e => e.id), ['L002', 'L005']);
  assert.deepEqual(q.judgements.map(e => e.id), ['L003']);
  assert.deepEqual(q.readings.map(e => e.id), ['L004']);
});

// Pietro (child) ← Giovanni + Anna (parents) ← Marco (Giovanni's father). Lucia is Pietro's sister.
const tree = {
  title: 'Rossi family',
  people: [
    { id: 'pietro', name: 'Pietro Rossi' }, { id: 'lucia', name: 'Lucia Rossi' },
    { id: 'giovanni', name: 'Giovanni Rossi' }, { id: 'anna', name: 'Anna di Stefano' },
    { id: 'marco', name: 'Marco Rossi' },
  ],
  families: [
    { id: 'f1', partners: ['giovanni', 'anna'], children: ['pietro', 'lucia'] },
    { id: 'f2', partners: ['marco'], children: ['giovanni'] },
  ],
  sources: [
    { id: 's1', title: 'Town X births 1850', ledger: ['L010'], cites: [{ person: 'pietro', event: 'birth' }, { person: 'giovanni' }, { person: 'anna' }] },
    { id: 's2', title: 'Town X births 1820', ledger: ['L011'], cites: [{ person: 'giovanni', event: 'birth' }, { person: 'marco' }] },
    { id: 's3', title: 'Town X births 1852', ledger: ['L012'], cites: [{ person: 'lucia', event: 'birth' }] },
    { id: 's4', title: 'Town X deaths 1890', ledger: ['L009'], cites: [{ person: 'marco', event: 'death' }] },
  ],
};

test('builtOn lists later lines about the ancestors reached through a link', () => {
  const entries = [L('L009', '2026-11-01'), L('L010', '2026-11-06'), L('L011', '2026-11-07'), L('L012', '2026-11-07')];
  // L010 is Giovanni's son's birth: it reached Giovanni and Anna, then Marco. L011 built on it.
  // L012 (a sister) is not an ancestor; L009 is older.
  assert.deepEqual(builtOn(tree, entries, 'L011'), []);
  assert.deepEqual(builtOn({ ...tree, sources: [{ ...tree.sources[0], cites: [{ person: 'pietro', event: 'birth' }] }, ...tree.sources.slice(1)] }, entries, 'L010'), ['L011']);
});

test('ledger.mjs queue on a new project with no ledger yet', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-'));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  const bin = fileURLToPath(new URL('../bin/ledger.mjs', import.meta.url));
  const r = spawnSync('node', [bin, 'queue'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Reviews \(0\)/);
});

test('ledger.mjs queue and queue --after', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-'));
  writeFileSync(join(dir, 'agentree.json'), '{"paths":{"ledger":"ledger.jsonl","tree":"tree.json"}}');
  writeFileSync(join(dir, 'ledger.jsonl'), [
    L('L010', '2026-11-06', { review: 'pending' }), L('L011', '2026-11-07', { review: 'pending' }),
    L('L012', '2026-11-07', { status: 'lead', on_tree: false, needs_user: 'judgement' }),
  ].map(e => JSON.stringify(e)).join('\n') + '\n');
  writeFileSync(join(dir, 'tree.json'), JSON.stringify({ ...tree, sources: [{ ...tree.sources[0], cites: [{ person: 'pietro', event: 'birth' }] }, tree.sources[1]] }));
  const bin = fileURLToPath(new URL('../bin/ledger.mjs', import.meta.url));
  const r = spawnSync('node', [bin, 'queue'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Reviews \(2\)[\s\S]*L010[\s\S]*L011[\s\S]*Judgement calls \(1\)[\s\S]*L012[\s\S]*Readings \(0\)/);
  const after = spawnSync('node', [bin, 'queue', '--after', 'L010'], { cwd: dir, encoding: 'utf8' });
  assert.equal(after.status, 0, after.stderr);
  assert.equal(after.stdout.trim(), 'L011');
});
