import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fold, readIndex, search, searchNotes, spellings, formatHit } from '../lib/names.mjs';

const surnames = [{ name: 'Rossi', variants: ['Russo', 'de Rossi', 'Rubeus'], note: 'Latin: Rubei' }];
const line = (o) => JSON.stringify({ src: 'FS film 1', img: '10', side: 'L', page_type: 'register', type: 'baptism', ...o });

function index() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  const ni = join(dir, 'research', 'name-index');
  mkdirSync(ni, { recursive: true });
  writeFileSync(join(ni, 'r1.jsonl'), [
    line({ date: '1750-03-01', people: [['Anna', 'child'], ['Petrus Russo', 'father'], ['Maria Bianchi', 'mother']] }),
    line({ date: '1790-01-01', people: [['Joseph', 'child'], ['Ioannes Rossi', 'father']] }),
    line({ date: '1760', type: 'marriage', people: [['Josephus Rubei[?]', 'groom']] }),
    line({ date: '1761', people: [['Paolo Rossini', 'father']] }),
    line({ date: '1762', people: [['Paolo', 'father']], note: 'priest D. Franciscus RUSSO signs' }),
    '',
  ].join('\n'));
  writeFileSync(join(ni, 'r2.jsonl'), '{"film":"1","given":"x"}\nnot json\n' + line({ people: 'Anna' }) + '\n');
  writeFileSync(join(dir, 'agentree.json'), JSON.stringify({ surnames }));
  return { dir, ni };
}

test('fold', () => {
  assert.equal(fold('Bajardo'), fold('BAIARDO'));
  assert.equal(fold('Bayardo'), 'baiardo');
  assert.equal(fold('Ferrara'), fold('Ferara'));
  assert.equal(fold("D'Amico"), 'damico');
  assert.equal(fold('Nicolò'), 'nicolo');
  assert.equal(fold('Ferrara?/Bajardo?'), 'ferara baiardo');
  assert.equal(fold('Ross[?]i'), 'rosi');
});

test('spellings come from config, matched on any variant', () => {
  assert.deepEqual(spellings('russo', surnames), ['Rossi', 'Russo', 'de Rossi', 'Rubeus']);
  assert.deepEqual(spellings('Bianchi', surnames), ['Bianchi']);
});

test('readIndex skips and reports bad lines', () => {
  const { ni } = index();
  const { entries, errors } = readIndex(ni);
  assert.equal(entries.length, 5);
  assert.deepEqual(errors, [
    'r2.jsonl:1: missing "src"', 'r2.jsonl:1: missing "img"', 'r2.jsonl:1: missing "people"',
    'r2.jsonl:2: not valid JSON',
    'r2.jsonl:3: "people" must be a list of ["name", "role"]',
  ]);
});

test('search finds every spelling, whole words only', () => {
  const { entries } = readIndex(index().ni);
  const hits = search(entries, spellings('Rossi', surnames));
  assert.deepEqual(hits.map(h => h.line), [1, 2]); // not Rossini; "Rubei" isn't a listed spelling
  assert.deepEqual(search(entries, ['Rubei']).map(h => h.line), [3]);
});

test('search filters: given, role, type, years', () => {
  const { entries } = readIndex(index().ni);
  const all = spellings('Rossi', surnames);
  assert.deepEqual(search(entries, all, { given: 'Pietro' }).length, 0);
  assert.deepEqual(search(entries, all, { given: 'Petr' }).map(h => h.line), [1]);
  assert.deepEqual(search(entries, all, { role: 'mother' }).length, 0);
  assert.deepEqual(search(entries, all, { from: 1780 }).map(h => h.line), [2]);
  assert.deepEqual(search(entries, all, { to: 1755 }).map(h => h.line), [1]);
  assert.deepEqual(search(entries, ['Rubei'], { type: 'baptism' }).length, 0);
});

test('note-only matches', () => {
  const { entries } = readIndex(index().ni);
  const all = spellings('Rossi', surnames);
  const hits = search(entries, all);
  assert.deepEqual(searchNotes(entries, all, hits).map(h => h.line), [5]);
  assert.deepEqual(searchNotes(entries, all, hits, { to: 1750 }).length, 0);
});

test('formatHit is one short line', () => {
  const { entries } = readIndex(index().ni);
  assert.equal(formatHit(entries[1]), 'r1.jsonl:2 | 1790-01-01 | baptism | FS film 1 img 10 L | Joseph (child); Ioannes Rossi (father)');
  assert.ok(formatHit(entries[0], 40).length <= 40);
});

test('CLI', () => {
  const { dir } = index();
  const cli = fileURLToPath(new URL('../bin/names.mjs', import.meta.url));
  const run = (...a) => spawnSync('node', [cli, ...a], { cwd: dir, encoding: 'utf8' });
  assert.equal(run('variants', 'Russo').stdout.trim(), 'Rossi, Russo, de Rossi, Rubeus\nnote: Latin: Rubei');
  assert.equal(run('variants', 'Bianchi').stdout.trim(), 'Bianchi');
  const s = run('search', 'Rossi');
  assert.match(s.stdout, /r1.jsonl:1 \|/);
  assert.match(s.stdout, /2 entries; 1 more name it only in the note \(add --notes/);
  assert.match(s.stdout, /3 bad lines skipped/);
  assert.match(run('search', 'Rossi', '--notes').stdout, /note: priest D. Franciscus RUSSO/);
  assert.match(run('search', 'Rossi', '--exact').stdout, /^Spellings: Rossi \(/);
  assert.match(run('search', 'Rossi', '--years', '1780-').stdout, /1 entries/);
  assert.equal(run('search', 'Rossi', '--years', 'x').status, 1);
  const c = run('check');
  assert.equal(c.status, 1);
  assert.match(c.stderr, /5 problem\(s\) in 1 file\(s\); 5 entries OK\n  r2.jsonl: 5 problem\(s\), first: 1: missing "src"/);
});
