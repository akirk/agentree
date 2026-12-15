import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { init } from '../lib/init.mjs';
import { loadConfig } from '../lib/config.mjs';
import { checkLog } from '../lib/checklog.mjs';

const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'agentree-init-')));

test('init creates config, log, coverage, ledger and folders', () => {
  const dir = tmp();
  const created = init(dir, { today: '2026-01-02' });
  assert.deepEqual(created, [
    'agentree.json',
    'research/RESEARCH-LOG.md',
    'research/COVERAGE.md',
    'research/ledger.jsonl',
    'research/archive/',
    'research/crops/',
    'research/name-index/',
  ]);
  const cfg = loadConfig(join(dir, 'agentree.json'));
  assert.equal(cfg.archives.familysearch.enabled, false);
  assert.deepEqual(cfg.surnames, []);
  const log = readFileSync(cfg.paths.log, 'utf8');
  assert.match(log, /\*\*Latest \(2026-01-02\)/);
  assert.deepEqual(checkLog(log, []), []);
});

test('init refuses a folder that is already set up', () => {
  const dir = tmp();
  mkdirSync(join(dir, '.claude'));
  writeFileSync(join(dir, '.claude', 'agentree.json'), '{}');
  assert.throws(() => init(dir), /already exists/);
});

test('init keeps files that already exist', () => {
  const dir = tmp();
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'research', 'RESEARCH-LOG.md'), 'mine');
  const created = init(dir);
  assert.ok(!created.includes('research/RESEARCH-LOG.md'));
  assert.equal(readFileSync(join(dir, 'research', 'RESEARCH-LOG.md'), 'utf8'), 'mine');
});

test('init CLI', () => {
  const dir = tmp();
  const bin = fileURLToPath(new URL('../bin/init.mjs', import.meta.url));
  const out = execFileSync('node', [bin, dir], { encoding: 'utf8' });
  assert.match(out, /agentree\.json/);
  assert.ok(existsSync(join(dir, 'research', 'COVERAGE.md')));
  const again = spawnSync('node', [bin, dir], { encoding: 'utf8' });
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already exists/);
});
