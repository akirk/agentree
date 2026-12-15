import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { atHead, rewritten } from '../lib/projectcheck.mjs';

const people = n => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Anna Rossi ${i}`, sex: 'f' }));
const handLaid = list => `{\n  "title": "Rossi family",\n  "people": [\n${list.map(p => `    ${JSON.stringify(p)}`).join(',\n')}\n  ]\n}\n`;

test('rewritten: a small edit keeps the layout', () => {
  const before = handLaid(people(30));
  const after = handLaid([...people(30), { id: 'p30', name: 'Pietro Rossi', sex: 'm' }]).replace('Anna Rossi 3"', 'Anna Maria Rossi 3"');
  assert.equal(rewritten(after, before), false);
});

test('rewritten: the whole file saved again in a new layout', () => {
  const list = people(30);
  assert.equal(rewritten(JSON.stringify({ title: 'Rossi family', people: list }, null, 2) + '\n', handLaid(list)), true);
});

test('atHead reads a committed file over 1 MB in full', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-pc-'));
  const file = join(dir, 'tree.json');
  const body = handLaid(people(30).map(p => ({ ...p, note: 'x'.repeat(50000) })));
  writeFileSync(file, body);
  for (const args of [['init', '-q'], ['add', '-A'], ['-c', 'user.email=t@example.com', '-c', 'user.name=T', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'x']]) {
    assert.equal(spawnSync('git', ['-C', dir, ...args]).status, 0);
  }
  assert.ok(body.length > 1.3e6);
  assert.equal(atHead(file), body);
});

test('rewritten: skipped for a new or small file', () => {
  assert.equal(rewritten('{}', null), false);
  assert.equal(rewritten(JSON.stringify({ people: people(3) }, null, 2), handLaid(people(3))), false);
});
