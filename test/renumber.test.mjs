import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clashes, lostIds, ownLines, swapIds } from '../lib/renumber.mjs';

const line = (id, person, extra = {}) => JSON.stringify({ id, date_logged: '2026-01-02', person, source: `Parish X, ${person}`, verbatim: 'x', status: 'lead', on_tree: false, ...extra });
const text = (...l) => l.join('\n') + '\n';

test('ownLines: lines not on the base, repeated lines counted', () => {
  assert.deepEqual(ownLines('a\nb\na\nc', 'a\nb'), [false, false, true, true]);
  assert.deepEqual(ownLines('a', null), [true]);
});

test('clashes: our line with a base id gets the next free id, padded', () => {
  const base = text(line('L001', 'Anna Rossi'), line('L002', 'Pietro Rossi'));
  const now = text(line('L001', 'Anna Rossi'), line('L002', 'Pietro Rossi'), line('L002', 'Maria Bianchi'), line('L003', 'Gio Bianchi'));
  assert.deepEqual(clashes(now, base), { map: { L002: 'L004' }, problems: [] });
});

test('clashes: our copy first in the file still moves, the base copy keeps its id', () => {
  const base = text(line('L010', 'Anna Rossi'));
  const now = text(line('L010', 'Maria Bianchi'), line('L010', 'Anna Rossi'));
  assert.deepEqual(clashes(now, base).map, { L010: 'L011' });
});

test('clashes: an unclear pair is left for a person', () => {
  const base = text(line('L001', 'Anna Rossi'));
  const now = text(line('L001', 'Anna Rossi', { status: 'confirmed', on_tree: true }), line('L001', 'Maria Bianchi'));
  assert.match(clashes(now, base).problems[0], /isn't clear/);
  assert.deepEqual(clashes(text(line('L001', 'A')), base).map, {});
});

test('lostIds: base lines a merge dropped', () => {
  assert.deepEqual(lostIds(text(line('L002', 'B')), text(line('L001', 'A'), line('L002', 'B'))), ['L001']);
  // Only a different find still holds the id.
  assert.deepEqual(lostIds(text(line('L001', 'C')), text(line('L001', 'A'))), ['L001']);
  // Edited in place (same source): not lost.
  assert.deepEqual(lostIds(text(line('L001', 'A', { status: 'confirmed', on_tree: true })), text(line('L001', 'A'))), []);
});

test('swapIds: whole words, our lines only', () => {
  const base = 'Base: L002 was read.\n';
  const now = 'Base: L002 was read.\nOurs: L002 and L0020 and L002b.\n';
  assert.deepEqual(swapIds(now, base, { L002: 'L004' }), { text: 'Base: L002 was read.\nOurs: L004 and L0020 and L002b.\n', changed: 1 });
});

const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-C', cwd, '-c', 'user.email=t@example.com', '-c', 'user.name=T', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test('ledger.mjs renumber fixes ledger, tree and log after a merge, and keeps the base\'s lines as they were', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-renumber-'));
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'agentree.json'), '{}\n');
  const tree = sources => `{\n  "title": "Rossi family",\n  "people": [],\n  "families": [],\n  "sources": [\n${sources.join(',\n')}\n  ]\n}\n`;
  const src = (id, l) => `    { "id": "${id}", "title": "${id}", "ledger": ["${l}"], "cites": [] }`;
  const L1 = line('L001', 'Anna Rossi');
  const L2base = line('L002', 'Pietro Rossi', { skeptic: 'after L001' });
  const L2ours = line('L002', 'Maria Bianchi', { skeptic: 'see L002 image' });
  const files = (ledger, srcs, log) => {
    writeFileSync(join(dir, 'research/ledger.jsonl'), ledger);
    writeFileSync(join(dir, 'research/tree.json'), tree(srcs));
    writeFileSync(join(dir, 'research/RESEARCH-LOG.md'), log);
  };
  git(dir, 'init', '-q', '-b', 'main');
  files(text(L1), [src('s1', 'L001')], '# Log\n- L001 read.\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'start');
  // The other session lands L002 on main.
  files(text(L1, L2base), [src('s1', 'L001'), src('s2', 'L002')], '# Log\n- L001 read.\n- L002 Pietro.\n');
  git(dir, 'commit', '-q', '-am', 'other');
  // Our merged result: both sides kept, so L002 is used twice.
  files(text(L1, L2base, L2ours), [src('s1', 'L001'), src('s2', 'L002'), src('s3', 'L002')], '# Log\n- L001 read.\n- L002 Pietro.\n- L002 Maria.\n');

  const bin = fileURLToPath(new URL('../bin/ledger.mjs', import.meta.url));
  const r = spawnSync('node', [bin, 'renumber', '--base', 'main'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /L002 -> L003/);
  const read = f => readFileSync(join(dir, 'research', f), 'utf8');
  assert.equal(read('ledger.jsonl'), text(L1, L2base, line('L003', 'Maria Bianchi', { skeptic: 'see L003 image' })));
  assert.equal(read('tree.json'), tree([src('s1', 'L001'), src('s2', 'L002'), src('s3', 'L003')]));
  assert.equal(read('RESEARCH-LOG.md'), '# Log\n- L001 read.\n- L002 Pietro.\n- L003 Maria.\n');

  // A ledger over 1 MB (Node's default limit on a command's output) is read in full.
  const pad = 'x'.repeat(2000);
  const many = Array.from({ length: 700 }, (_, k) => line(`L${String(k + 1).padStart(3, '0')}`, `Anna Rossi ${k}`, { verbatim: pad }));
  writeFileSync(join(dir, 'research/ledger.jsonl'), text(...many));
  git(dir, 'commit', '-q', '-am', 'big');
  writeFileSync(join(dir, 'research/ledger.jsonl'), text(...many, line('L700', 'Maria Bianchi')));
  assert.ok(readFileSync(join(dir, 'research/ledger.jsonl'), 'utf8').length > 1.3e6);
  const big = spawnSync('node', [bin, 'renumber', '--base', 'main'], { cwd: dir, encoding: 'utf8' });
  assert.equal(big.status, 0, big.stderr);
  assert.match(big.stdout, /L700 -> L701/);

  // A merge that dropped a base line stops before writing anything.
  const dropped = text(...many.filter((_, k) => k !== 1), line('L700', 'Maria Bianchi'));
  writeFileSync(join(dir, 'research/ledger.jsonl'), dropped);
  const lost = spawnSync('node', [bin, 'renumber', '--base', 'main'], { cwd: dir, encoding: 'utf8' });
  assert.equal(lost.status, 1);
  assert.match(lost.stderr, /missing from the ledger: L002\. /);
  assert.equal(readFileSync(join(dir, 'research/ledger.jsonl'), 'utf8'), dropped);
});
