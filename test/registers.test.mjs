import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRegisters, parseRange, sortedPoints } from '../lib/registers.mjs';

const ok = {
  _about: 'comment',
  deaths: {
    archive: 'familysearch', title: 'Town X deaths 1888-1910',
    where: { collection: '1234567', waypoint: 'ABCD-123:1,2' }, images: 100, prefix: 'd',
    points: { '50': '1891 Aug p.23', '10-12': '1888 index' }, note: 'page numbers',
  },
  marriages: {
    archive: 'antenati', title: 'Town X marriages 1820-21',
    parts: { '1820': { where: { ark: 'an_ua1' }, images: 40, prefix: 'm1820', points: { '38-40': 'table' } } },
  },
};

test('parseRange', () => {
  assert.deepEqual(parseRange('12'), [12, 12]);
  assert.deepEqual(parseRange('12-15'), [12, 15]);
  for (const k of ['0', '15-12', 'x', '1826:7', '12-']) assert.equal(parseRange(k), null);
});

test('a good file passes and comment keys are skipped', () => {
  const { registers, errors } = checkRegisters(ok);
  assert.deepEqual(errors, []);
  assert.deepEqual(Object.keys(registers), ['deaths', 'marriages']);
});

test('points sort by image', () => {
  assert.deepEqual(sortedPoints(ok.deaths.points).map(p => p.key), ['10-12', '50']);
});

test('bad values are all reported', () => {
  const { errors } = checkRegisters({
    a: { title: 'x', images: '>1000', where: 'film 1', points: { 'p.3': 'x', '5': '' } },
    b: 'nope',
  });
  assert.deepEqual(errors, [
    'a: "archive" must be a non-empty string',
    'a: "where" must be an object of strings or numbers',
    'a: "images" must be a whole number above 0',
    'a: point "5" needs a text description',
    'a: point "p.3" must be an image number or range like "12" or "12-15"',
    'b: must be an object',
  ]);
});

test('points past the last image, duplicate prefixes, nested parts', () => {
  const { errors } = checkRegisters({
    a: { archive: 'x', title: 'x', images: 10, prefix: 'p', points: { '9-11': 'x' } },
    b: { archive: 'x', title: 'x', parts: { y1: { prefix: 'p', parts: {} } } },
  });
  assert.deepEqual(errors, [
    'a: point "9-11" is past the last image (10)',
    'b/y1: parts cannot have parts',
    'b/y1: prefix "p" also used by a',
  ]);
});

test('CLI check, list, show', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  writeFileSync(join(dir, 'research/register-maps.json'), JSON.stringify(ok));
  const cli = fileURLToPath(new URL('../bin/registers.mjs', import.meta.url));
  const run = (...a) => spawnSync('node', [cli, ...a], { cwd: dir, encoding: 'utf8' });

  assert.match(run('check').stdout, /2 registers OK/);
  assert.match(run('list').stdout, /marriages \| antenati \| 40 images \(1 parts\)/);
  const show = run('show', 'deaths').stdout;
  assert.ok(show.indexOf('10-12: 1888 index') < show.indexOf('50: 1891 Aug p.23'));
  assert.match(run('show', 'marriages/1820').stdout, /38-40: table/);
  assert.equal(run('show', 'nope').status, 1);

  writeFileSync(join(dir, 'research/register-maps.json'), '{"a":{}}');
  const bad = run('check');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /"archive" must be/);
});

test('commit hook blocks bad register maps', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  writeFileSync(join(dir, 'research/register-maps.json'), '{"a":{"archive":"x"}}');
  const hook = fileURLToPath(new URL('../bin/commit-hook.mjs', import.meta.url));
  const r = spawnSync('node', [hook], { input: JSON.stringify({ tool_input: { command: 'git commit -m x' }, cwd: dir }), encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Register maps have problems[\s\S]*"title" must be/);
});
