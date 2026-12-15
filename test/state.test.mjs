import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../lib/config.mjs';
import { researchState, stateLine } from '../lib/state.mjs';
import { hookOutput } from '../bin/state-hook.mjs';
import { newestTranscript, workLabel, workSince } from '../lib/worklog.mjs';

const LOG = `# Research log
<!-- status:start -->
## Status
**Latest (2026-03-02), START HERE:** text.
**Next options:** Q1.
<!-- status:end -->
## Open questions
| # | Question | Status | Best next step | Ledger |
|---|---|---|---|---|
| Q1 | a | open | x | L001 |
## Dated entries
## 2026-03-02: last
`;
const line = id => JSON.stringify({ id, date_logged: '2026-03-01', person: 'Anna Rossi', source: 'Town X births 1850', verbatim: 'Anna', status: 'lead', on_tree: false }) + '\n';

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  writeFileSync(join(dir, 'research/RESEARCH-LOG.md'), LOG);
  writeFileSync(join(dir, 'research/ledger.jsonl'), line('L001'));
  const git = (...a) => spawnSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...a]);
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  return { dir, git, state: () => researchState(loadConfig(join(dir, 'agentree.json'))) };
}

test('state: saved after a commit', () => {
  const { state } = project();
  const s = state();
  assert.equal(s.saved, true);
  assert.match(stateLine(s), /^Research notes saved \(commit [0-9a-f]+, \d{4}-\d\d-\d\d \d\d:\d\d\)\. This session's work was not checked/);
});

const toolUse = (timestamp, name, input) => JSON.stringify({ timestamp, message: { content: [{ type: 'tool_use', name, input }] } });

test('worklog: counts research work after a time, skips read-only steps', () => {
  const t = [
    toolUse('2026-03-01T10:00:00Z', 'Agent', { prompt: 'read pages' }),
    toolUse('2026-03-01T12:00:00Z', 'Agent', { prompt: 'read pages' }),
    toolUse('2026-03-01T12:01:00Z', 'Read', { file_path: '/p/research/archive/x/img_0001.jpg' }),
    toolUse('2026-03-01T12:02:00Z', 'Read', { file_path: '/p/research/RESEARCH-LOG.md' }),
    toolUse('2026-03-01T12:03:00Z', 'Bash', { command: 'node /plug/bin/iiif.mjs get x' }),
    toolUse('2026-03-01T12:04:00Z', 'Bash', { command: 'python3 /plug/tools/box.py a.jpg' }),
    toolUse('2026-03-01T12:05:00Z', 'Bash', { command: 'node /plug/bin/ledger.mjs queue' }),
    toolUse('2026-03-01T12:06:00Z', 'mcp__claude-in-chrome__navigate', {}),
    // Tab housekeeping after a save isn't research.
    toolUse('2026-03-01T12:07:00Z', 'mcp__safari-mcp__close_tab', {}),
    toolUse('2026-03-01T12:07:01Z', 'mcp__safari-mcp__list_tabs', {}),
    toolUse('2026-03-01T12:07:02Z', 'mcp__claude-in-chrome__tabs_context_mcp', {}),
    'not json "tool_use"',
    // Claude Code's untimestamped copy of an earlier message: not counted again.
    JSON.stringify({ type: 'api-request-blob', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/p/research/archive/x/img_0000.jpg' } }] } }),
  ].join('\n');
  const counts = workSince(t, Date.parse('2026-03-01T11:00:00Z'));
  assert.deepEqual(counts, { agents: 1, images: 1, commands: 2, browser: 1 });
  assert.equal(workLabel(counts), '1 reader agent, 1 image viewed, 2 downloads or crops, 1 browser step');
  assert.equal(workSince(t).agents, 2);
});

test('worklog: newestTranscript finds the folder Claude Code uses', () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  const dir = join(home, '.claude', 'projects', '-a-b-c');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'one.jsonl'), '');
  assert.equal(newestTranscript('/a/b.c', home), join(dir, 'one.jsonl'));
  assert.equal(newestTranscript('/x', home), null);
});

test('state: work since the last commit is not documented; a commit after it is', () => {
  const { dir, git, state } = project();
  const transcript = join(dir, '..', `t-${Date.now()}.jsonl`);
  const later = new Date(Date.now() + 5000).toISOString();
  writeFileSync(transcript, toolUse('2020-01-01T00:00:00Z', 'Agent', {}) + '\n' + toolUse(later, 'Agent', {}) + '\n');
  const s = researchState(loadConfig(join(dir, 'agentree.json')), { transcript });
  assert.equal(s.saved, false);
  assert.equal(stateLine(s), 'Research notes not saved: not yet documented: 1 reader agent since the last save.');
  assert.equal(state().saved, true);

  appendFileSync(join(dir, 'research/COVERAGE.md'), 'Town X births 1850: read, nothing.\n');
  git('add', '.');
  // A commit after the work: dated in the future so the test doesn't depend on timing.
  spawnSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'notes'], { env: { ...process.env, GIT_COMMITTER_DATE: '2030-01-01T00:00:00Z' } });
  assert.equal(researchState(loadConfig(join(dir, 'agentree.json')), { transcript }).saved, true);
});

test('state: uncommitted finds and files are listed', () => {
  const { dir, state } = project();
  appendFileSync(join(dir, 'research/ledger.jsonl'), line('L002') + line('L003'));
  mkdirSync(join(dir, 'research/name-index'));
  writeFileSync(join(dir, 'research/name-index/a.json'), '{}');
  writeFileSync(join(dir, 'research/notes-elsewhere.txt'), 'not a research file');
  const s = state();
  assert.equal(s.saved, false);
  assert.deepEqual(s.changed, ['ledger.jsonl (+2 finds)', 'name-index/']);
  assert.equal(stateLine(s), 'Research notes not saved: uncommitted ledger.jsonl (+2 finds), name-index/.');
});

test('state: a stale Status counts as not saved', () => {
  const { dir, state } = project();
  appendFileSync(join(dir, 'research/RESEARCH-LOG.md'), '## 2026-03-05: newer\n');
  const s = state();
  assert.equal(s.saved, false);
  assert.match(stateLine(s), /uncommitted RESEARCH-LOG\.md; research log status is stale\.$/);
});

test('state: outside git', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  const s = researchState(loadConfig(join(dir, 'agentree.json')));
  assert.equal(s.git, false);
  assert.equal(hookOutput({ cwd: dir }, {}), null);
});

test('state hook: silent when saved, one line when not, silent in unattended runs', () => {
  const { dir } = project();
  assert.equal(hookOutput({ cwd: dir }, {}), null);
  appendFileSync(join(dir, 'research/ledger.jsonl'), line('L002'));
  assert.deepEqual(hookOutput({ cwd: dir }, {}), { systemMessage: 'Research notes not saved: uncommitted ledger.jsonl (+1 find).' });
  assert.equal(hookOutput({ cwd: dir }, { AGENTREE_UNATTENDED: '1' }), null);
  assert.equal(hookOutput({ cwd: tmpdir() }, {}), null);
});

test('state hook and CLI run as commands', () => {
  const { dir } = project();
  const hook = fileURLToPath(new URL('../bin/state-hook.mjs', import.meta.url));
  const cli = fileURLToPath(new URL('../bin/research-state.mjs', import.meta.url));
  const runHook = () => spawnSync('node', [hook], { input: JSON.stringify({ cwd: dir }), encoding: 'utf8' });
  assert.equal(runHook().stdout, '');
  assert.equal(spawnSync('node', [cli], { cwd: dir }).status, 0);
  appendFileSync(join(dir, 'research/ledger.jsonl'), line('L002'));
  const r = runHook();
  assert.equal(r.status, 0);
  assert.match(JSON.parse(r.stdout).systemMessage, /not saved/);
  assert.equal(spawnSync('node', [cli], { cwd: dir }).status, 1);
  assert.equal(spawnSync('node', [hook], { input: 'not json' }).status, 0);
});
