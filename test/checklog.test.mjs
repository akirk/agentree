import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLog, citedIds } from '../lib/checklog.mjs';
import { commitDir } from '../bin/commit-hook.mjs';

const log = ({ latest = '2026-03-02', next = 'Q2', rows = ['| Q1 | a | answered 2026-03-01 | done | L001 |', '| Q2 | b | open | x | L002–L004 |'], entries = ['## 2026-03-02: last'] } = {}) => `# Research log
<!-- status:start -->
## Status
**Latest (${latest}), START HERE:** text.
**Next options:** ${next}.
<!-- status:end -->
## Open questions
| # | Question | Status | Best next step | Ledger |
|---|---|---|---|---|
${rows.join('\n')}
## Dated entries
${entries.join('\n')}
`;
const L = (id, date_logged = '2026-03-01', status = 'confirmed') => ({ id, date_logged, status });

test('current log passes', () => {
  assert.deepEqual(checkLog(log(), [L('L001'), L('L003'), L('L005', '2026-03-01', 'lead')]), []);
});

test('missing Status block', () => {
  assert.match(checkLog('# log\n', [])[0], /No Status block/);
});

test('missing Latest line', () => {
  assert.match(checkLog('<!-- status:start -->x<!-- status:end -->', []).join(), /no "\*\*Latest/);
});

test('newer dated entry than Latest', () => {
  assert.match(checkLog(log({ entries: ['## 2026-03-05: newer'] }), []).join(), /newest dated entry is 2026-03-05/);
});

test('newer ledger entry than Latest', () => {
  assert.match(checkLog(log(), [L('L001', '2026-03-09')]).join(), /ledger has entries logged 2026-03-09/);
});

test('next options list an answered question', () => {
  assert.match(checkLog(log({ next: 'Q1, Q2' }), []).join(), /Next options list Q1/);
});

test('confirmed entry not cited', () => {
  assert.match(checkLog(log(), [L('L009')]).join(), /not cited.*L009/);
});

test('forbidden phrases in the Status block', () => {
  const text = log().replace('text.', 'Work is on worktree W1, Not Merged.');
  assert.deepEqual(checkLog(text, []), []);
  const problems = checkLog(text, [], { statusForbidden: ['worktree', 'not merged', 'absent'] });
  assert.equal(problems.length, 2);
  assert.match(problems.join(), /"worktree".*"not merged"/);
});

test('citedIds expands ranges with padding', () => {
  assert.deepEqual([...citedIds('L008–L011, L020')].sort(), ['L008', 'L009', 'L010', 'L011', 'L020']);
});

test('commitDir finds git commits and -C paths', () => {
  assert.equal(commitDir('git commit -m x', '/a'), '/a');
  assert.equal(commitDir('git -C /b commit -m x', '/a'), resolve('/b'));
  assert.equal(commitDir('git -C "/c d" commit -m x', '/a'), resolve('/c d'));
  assert.equal(commitDir('git status', '/a'), null);
  assert.equal(commitDir('echo commit', '/a'), null);
});

test('hook blocks a stale commit and allows a current one', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  writeFileSync(join(dir, 'research/ledger.jsonl'), '');
  const hook = fileURLToPath(new URL('../bin/commit-hook.mjs', import.meta.url));
  const run = command => spawnSync('node', [hook], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: dir }) });

  writeFileSync(join(dir, 'research/RESEARCH-LOG.md'), log({ entries: ['## 2026-03-05: newer'] }));
  const blocked = run('git commit -m x');
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr.toString(), /Commit blocked/);
  assert.equal(run('git status').status, 0);

  writeFileSync(join(dir, 'research/RESEARCH-LOG.md'), log());
  assert.equal(run('git commit -m x').status, 0);

  writeFileSync(join(dir, 'research/ledger.jsonl'), '{"id":"L001"}\n');
  const badLedger = run('git commit -m x');
  assert.equal(badLedger.status, 2);
  assert.match(badLedger.stderr.toString(), /Ledger has problems[\s\S]*missing "status"/);

  writeFileSync(join(dir, 'research/ledger.jsonl'), '');
  writeFileSync(join(dir, 'agentree.json'), '{"checks":{"statusForbidden":["START HERE"]}}');
  assert.match(run('git commit -m x').stderr.toString(), /mentions "START HERE"/);
});

test('hook works when the plugin folder has a space in its path', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  writeFileSync(join(dir, 'research/RESEARCH-LOG.md'), log({ entries: ['## 2026-03-05: newer'] }));
  const plugin = join(realpathSync(mkdtempSync(join(tmpdir(), 'agentree-'))), 'plugin with space');
  for (const d of ['bin', 'lib']) cpSync(fileURLToPath(new URL(`../${d}`, import.meta.url)), join(plugin, d), { recursive: true });
  const r = spawnSync('node', [join(plugin, 'bin', 'commit-hook.mjs')], { input: JSON.stringify({ tool_input: { command: 'git commit -m x' }, cwd: dir }) });
  assert.equal(r.status, 2);
});

test('hook blocks a tree that is unreadable, broken or emptied', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  writeFileSync(join(dir, 'research/RESEARCH-LOG.md'), log());
  writeFileSync(join(dir, 'research/ledger.jsonl'), '');
  const tree = n => JSON.stringify({ people: Array.from({ length: n }, (_, i) => ({ id: `I${i}`, name: `Anna Rossi ${i}` })) });
  writeFileSync(join(dir, 'research/tree.json'), tree(6));
  const git = (...a) => spawnSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...a]);
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  const hook = fileURLToPath(new URL('../bin/commit-hook.mjs', import.meta.url));
  const run = () => spawnSync('node', [hook], { input: JSON.stringify({ tool_input: { command: 'git commit -m x' }, cwd: dir }) });

  assert.equal(run().status, 0);
  writeFileSync(join(dir, 'research/tree.json'), tree(4));
  assert.equal(run().status, 0);

  writeFileSync(join(dir, 'research/tree.json'), '');
  assert.match(run().stderr.toString(), /Tree can't be read/);
  writeFileSync(join(dir, 'research/tree.json'), '{"people":[{"id":"I0"}]}');
  assert.match(run().stderr.toString(), /Tree has problems[\s\S]*name must be/);
  writeFileSync(join(dir, 'research/tree.json'), '{}');
  assert.match(run().stderr.toString(), /Tree lost most of its people[\s\S]*6 at the last commit, 0 now/);
  writeFileSync(join(dir, 'research/tree.json'), tree(2));
  assert.equal(run().status, 2);
});

test('hook: during an unattended run, tree additions need review pending', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  writeFileSync(join(dir, 'research/RESEARCH-LOG.md'), log());
  const line = o => JSON.stringify({ id: 'L001', date_logged: '2026-03-01', person: 'Anna Rossi', source: 'Town X births 1850', verbatim: 'Anna', ...o }) + '\n';
  writeFileSync(join(dir, 'research/ledger.jsonl'), line({ status: 'lead', on_tree: false }));
  const git = (...a) => spawnSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...a]);
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  const hook = fileURLToPath(new URL('../bin/commit-hook.mjs', import.meta.url));
  const run = flag => spawnSync('node', [hook], { env: { ...process.env, AGENTREE_UNATTENDED: flag }, input: JSON.stringify({ tool_input: { command: 'git commit -m x' }, cwd: dir }) });

  writeFileSync(join(dir, 'research/ledger.jsonl'), line({ status: 'confirmed', on_tree: true }));
  const blocked = run('1');
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr.toString(), /review/);
  assert.equal(run('').status, 0);

  writeFileSync(join(dir, 'research/ledger.jsonl'), line({ status: 'confirmed', on_tree: true, review: 'pending' }));
  assert.equal(run('1').status, 0);
});
