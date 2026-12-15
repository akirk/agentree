// The sample project must pass every check, so it stays a correct example as formats change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../lib/config.mjs';
import { checkLedgerFile } from '../lib/ledger.mjs';
import { checkLog } from '../lib/checklog.mjs';
import { loadRegisters } from '../lib/registers.mjs';
import { execFileSync, spawnSync } from 'node:child_process';

const dir = fileURLToPath(new URL('../examples/sample-project/', import.meta.url));
const bin = name => fileURLToPath(new URL(`../bin/${name}`, import.meta.url));

test('sample project passes every check', () => {
  const cfg = loadConfig(`${dir}agentree.json`);
  const ledger = checkLedgerFile(cfg.paths.ledger);
  assert.deepEqual(ledger.errors, []);
  assert.deepEqual(checkLog(readFileSync(cfg.paths.log, 'utf8'), ledger.entries, cfg.checks), []);
  assert.deepEqual(loadRegisters(cfg.paths.registers).errors, []);
  const run = (name, ...args) => execFileSync('node', [bin(name), ...args], { cwd: dir, encoding: 'utf8' });
  assert.match(run('names.mjs', 'check'), /3 entries OK/);
  const tc = run('tree.mjs', 'check');
  assert.match(tc, /3 people, 1 families, 2 sources OK/);
  assert.doesNotMatch(tc, /ledger ids/); // every source is linked to the ledger
  assert.match(run('names.mjs', 'search', 'Corvino'), /Franciscus Corvini/);
});

test('a tree that drifts from the ledger fails the check and blocks a commit', () => {
  const tmp = join(realpathSync(mkdtempSync(join(tmpdir(), 'agentree-sample-'))), 'p');
  cpSync(dir, tmp, { recursive: true });
  const hook = () => spawnSync('node', [bin('commit-hook.mjs')], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit -m x' }, cwd: tmp }), encoding: 'utf8' });
  assert.equal(hook().status, 0);
  const file = join(tmp, 'research/tree.json');
  const t = JSON.parse(readFileSync(file, 'utf8'));
  delete t.sources[1].ledger;
  writeFileSync(file, JSON.stringify(t));
  const check = spawnSync('node', [bin('tree.mjs'), 'check'], { cwd: tmp, encoding: 'utf8' });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /ledger L002 has on_tree true, but no tree source lists it/);
  const blocked = hook();
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /Tree doesn't match the ledger[\s\S]*L002/);
});
