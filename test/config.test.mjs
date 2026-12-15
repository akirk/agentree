import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findConfig, loadConfig } from '../lib/config.mjs';

function project(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  if (config !== undefined) writeFileSync(join(dir, 'agentree.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return dir;
}

test('example config loads', () => {
  const cfg = loadConfig(fileURLToPath(new URL('../agentree.example.json', import.meta.url)));
  assert.equal(cfg.archives.familysearch.batchSize, 3);
  assert.equal(cfg.surnames[0].name, 'Rossi');
});

test('finds config in a parent folder', () => {
  const dir = project({});
  const sub = join(dir, 'a', 'b');
  mkdirSync(sub, { recursive: true });
  assert.equal(findConfig(sub), join(dir, 'agentree.json'));
});

test('finds .claude/agentree.json, nearest folder first', () => {
  const outer = project({});
  const inner = join(outer, '.claude', 'worktrees', 'w1');
  mkdirSync(join(inner, '.claude'), { recursive: true });
  writeFileSync(join(inner, '.claude', 'agentree.json'), '{}');
  assert.equal(findConfig(join(inner, 'sub')), join(inner, '.claude', 'agentree.json'));
  assert.equal(findConfig(outer), join(outer, 'agentree.json'));
});

test('empty config gets defaults, paths made absolute', () => {
  const dir = project({});
  const cfg = loadConfig(join(dir, 'agentree.json'));
  assert.equal(cfg.paths.ledger, join(dir, 'research/ledger.jsonl'));
  assert.equal(cfg.paths.coverage, join(dir, 'research/COVERAGE.md'));
  assert.equal(cfg.archives.familysearch.enabled, false);
  assert.equal(cfg.archives.familysearch.pauseSeconds, 10);
  assert.deepEqual(cfg.archives.chroniclingamerica, { enabled: false, batchSize: 1, pauseSeconds: 3 });
  assert.deepEqual(cfg.archives.wikitree, { enabled: false });
  assert.deepEqual(cfg.surnames, []);
  assert.deepEqual(cfg.checks.statusForbidden, []);
  assert.deepEqual(cfg.work, { priority: 'standard', readers: 3 });
});

test('givenNames: groups of two or more forms', () => {
  assert.deepEqual(loadConfig(join(project({}), 'agentree.json')).givenNames, []);
  const ok = project({ givenNames: [['Giuseppe', 'Joseph']] });
  assert.deepEqual(loadConfig(join(ok, 'agentree.json')).givenNames, [['Giuseppe', 'Joseph']]);
  for (const bad of [['Giuseppe'], [['Giuseppe']], [['Giuseppe', '']], 'Joseph']) {
    assert.throws(() => loadConfig(join(project({ givenNames: bad }), 'agentree.json')), /givenNames must be/);
  }
});

test('work: one value set keeps the other default', () => {
  const dir = project({ work: { priority: 'bulk' } });
  assert.deepEqual(loadConfig(join(dir, 'agentree.json')).work, { priority: 'bulk', readers: 3 });
});

test('work: bad priority and readers are reported', () => {
  const dir = project({ work: { priority: 'fast', readers: 2.5 } });
  assert.throws(() => loadConfig(join(dir, 'agentree.json')), e =>
    /work\.priority/.test(e.message) && /work\.readers/.test(e.message));
});

test('browser: safari by default; chrome and none allowed; others reported', () => {
  assert.equal(loadConfig(join(project({}), 'agentree.json')).browser, 'safari');
  assert.equal(loadConfig(join(project({ browser: 'chrome' }), 'agentree.json')).browser, 'chrome');
  assert.throws(() => loadConfig(join(project({ browser: 'firefox' }), 'agentree.json')), /browser must be one of: safari, chrome, none/);
  assert.equal(loadConfig(join(project({ browser: 'chrome' }), 'agentree.json')).reviewBrowser, 'chrome');
  assert.equal(loadConfig(join(project({ browser: 'chrome', reviewBrowser: 'safari' }), 'agentree.json')).reviewBrowser, 'safari');
  assert.throws(() => loadConfig(join(project({ reviewBrowser: 'firefox' }), 'agentree.json')), /reviewBrowser must be one of: safari, chrome, none/);
});

test('checks.statusForbidden must be a list of strings', () => {
  const dir = project({ checks: { statusForbidden: 'worktree' } });
  assert.throws(() => loadConfig(join(dir, 'agentree.json')), /checks\.statusForbidden/);
});

test('user values override defaults; unknown archives kept', () => {
  const dir = project({ paths: { log: 'LOG.md' }, archives: { familysearch: { enabled: true }, other: { enabled: true } } });
  const cfg = loadConfig(join(dir, 'agentree.json'));
  assert.equal(cfg.paths.log, join(dir, 'LOG.md'));
  assert.equal(cfg.archives.familysearch.enabled, true);
  assert.equal(cfg.archives.familysearch.batchSize, 3);
  assert.equal(cfg.archives.other.enabled, true);
});

test('bad values are all reported', () => {
  const dir = project({ paths: { log: 5 }, archives: { familysearch: { batchSize: 0 } }, surnames: [{ variants: 'x' }] });
  assert.throws(() => loadConfig(join(dir, 'agentree.json')), e =>
    /paths\.log/.test(e.message) && /batchSize/.test(e.message) && /surnames\[0\]\.name/.test(e.message));
});

test('bad JSON names the file', () => {
  const dir = project('{ nope');
  assert.throws(() => loadConfig(join(dir, 'agentree.json')), e => e.message.includes('agentree.json'));
});

test('no config found', () => {
  assert.throws(() => loadConfig(null), /No agentree.json/);
});
