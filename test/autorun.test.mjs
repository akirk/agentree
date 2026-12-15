import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { PROMPT, ROUND_SCHEMA, allowedTools, formatReport, nextStep, parseArgs, parseReset, parseRound, roundArgs } from '../lib/autorun.mjs';

// Local times. 2026-11-07 is a Saturday.
const at = (d, h, m = 0) => new Date(2026, 10, d, h, m);

test('parseArgs: --until as HH:MM, duration or date; billing rules', () => {
  const now = at(7, 23);
  assert.deepEqual(parseArgs(['--billing', 'plan', '--until', '07:00'], now).until, at(8, 7));
  assert.deepEqual(parseArgs(['--billing', 'plan', '--until', '23:30'], now).until, at(7, 23, 30));
  assert.deepEqual(parseArgs(['--billing', 'plan', '--until', '8h'], now).until, at(8, 7));
  assert.deepEqual(parseArgs(['--billing', 'plan', '--until', '90m'], now).until, at(8, 0, 30));
  assert.deepEqual(parseArgs(['--billing', 'plan', '--until', '2026-11-09T08:00'], now).until, at(9, 8));
  const api = parseArgs(['--billing', 'api', '--budget', '25'], now);
  assert.equal(api.budget, 25);
  assert.equal(api.until, null);
  assert.equal(api.cli, 'claude');
  assert.equal(api.project, null);
  assert.equal(parseArgs(['--billing', 'api', '--budget', '5', '--project', '/x/fam'], now).project, '/x/fam');
  assert.throws(() => parseArgs(['--billing', 'api', '--until', '8h'], now), /--budget/);
  assert.throws(() => parseArgs(['--billing', 'plan', '--budget', '5'], now), /--until/);
  assert.throws(() => parseArgs(['--until', '8h'], now), /--billing/);
  assert.throws(() => parseArgs(['--billing', 'plan', '--until', 'soon'], now), /--until/);
  assert.throws(() => parseArgs(['--billing', 'api', '--budget', '-1'], now), /--budget/);
  assert.throws(() => parseArgs(['--billing', 'plan', '--until', '2026-11-01T08:00'], now), /past/);
});

test('parseReset reads the usage-limit message', () => {
  const now = at(7, 23);
  assert.deepEqual(parseReset("You've hit your session limit · resets 3:45am", now), { at: at(8, 3, 46) });
  assert.deepEqual(parseReset("You've hit your session limit · resets 11:30pm", now), { at: at(7, 23, 31) });
  assert.deepEqual(parseReset("You've hit your Opus limit · resets 3pm", now), { at: at(8, 15, 1) });
  assert.deepEqual(parseReset("You've hit your weekly limit · resets Mon 12:00am", now), { at: at(9, 0, 1) });
  assert.deepEqual(parseReset("You’ve hit your session limit", now), { at: null });
  assert.equal(parseReset('all fine', now), null);
});

test('parseRound', () => {
  const good = parseRound(JSON.stringify({ type: 'result', is_error: false, total_cost_usd: 0.42, result: 'done', structured_output: { progress: true, can_continue: true, signed_out: [], summary: 'Read Town X 1850' } }));
  assert.equal(good.ok, true);
  assert.equal(good.cost, 0.42);
  assert.equal(good.result.summary, 'Read Town X 1850');
  const noStruct = parseRound(JSON.stringify({ type: 'result', is_error: false, total_cost_usd: 0.1, result: 'I stopped' }));
  assert.equal(noStruct.ok, false);
  assert.equal(noStruct.cost, 0.1);
  assert.equal(noStruct.text, 'I stopped');
  assert.equal(parseRound('Segmentation fault').ok, false);
  assert.equal(parseRound('Segmentation fault').cost, 0);
  assert.equal(parseRound(JSON.stringify({ is_error: true, result: 'boom', structured_output: { summary: 'x' } })).ok, false);
});

test('allowedTools: named scripts only, writes only in the project folders', () => {
  const plugin = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
  const tools = allowedTools(plugin, ['/x/fam', '/Volumes/Drive/archive']);
  for (const t of ['Read', 'Agent', 'WebSearch', 'WebFetch', `Bash(node ${plugin}/bin/ledger.mjs *)`, `Bash(node ${plugin}/bin/ledger.mjs)`, `Bash(node "${plugin}/bin/ledger.mjs" *)`,
    `Bash(python3 ${plugin}/tools/box.py *)`, 'Bash(git commit *)', 'Edit(//x/fam/**)', 'Edit(//Volumes/Drive/archive/**)'])
    assert.ok(tools.includes(t), t);
  for (const t of ['Bash', 'Edit', 'Write']) assert.ok(!tools.includes(t), t);
  assert.ok(!tools.some(t => /\/(bin|tools)\/\*/.test(t)), 'no wildcard over a whole folder: "bin/../x" would get through');
  assert.ok(!tools.some(t => /test_|autorun\.mjs/.test(t)), 'no test files, and no starting another run');
});

test('roundArgs', () => {
  const plugin = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
  const a = roundArgs({ prompt: 'go', budgetLeft: 3.5, pluginRoot: plugin, writeDirs: ['/x/fam'] });
  assert.equal(a[0], '-p');
  assert.equal(a[1], 'go');
  for (const [flag, value] of [['--output-format', 'json'], ['--permission-mode', 'dontAsk'], ['--permission-prompts', 'none'], ['--plugin-dir', plugin], ['--max-budget-usd', '3.50']])
    assert.equal(a[a.indexOf(flag) + 1], value, flag);
  assert.deepEqual(JSON.parse(a[a.indexOf('--json-schema') + 1]), ROUND_SCHEMA);
  assert.ok(!a.includes('--bare'));
  assert.ok(a.includes('Edit(//x/fam/**)'));
  assert.ok(!roundArgs({ prompt: 'go', budgetLeft: null, pluginRoot: plugin, writeDirs: ['/x'] }).includes('--max-budget-usd'));
});

test('nextStep', () => {
  const now = at(7, 23);
  const base = { until: at(8, 7), budget: null, spent: 0, failsInRow: 0, idleInRow: 0, lastResult: null, resetAt: null };
  assert.deepEqual(nextStep(base, now), { run: true });
  assert.deepEqual(nextStep({ ...base, until: at(7, 22) }, now), { stop: 'time limit' });
  assert.deepEqual(nextStep({ ...base, budget: 10, spent: 9.97 }, now), { stop: 'budget' });
  assert.deepEqual(nextStep({ ...base, budget: 10, spent: 9 }, now), { run: true });
  assert.deepEqual(nextStep({ ...base, resetAt: at(8, 3) }, now), { wait: at(8, 3) });
  assert.deepEqual(nextStep({ ...base, resetAt: at(9, 0) }, now), { stop: 'usage limit' });
  assert.deepEqual(nextStep({ ...base, until: null, budget: 5, resetAt: at(8, 3) }, now), { stop: 'usage limit' });
  assert.deepEqual(nextStep({ ...base, failsInRow: 2 }, now), { stop: 'two failed rounds' });
  assert.deepEqual(nextStep({ ...base, idleInRow: 2 }, now), { stop: 'no progress in two rounds' });
  assert.deepEqual(nextStep({ ...base, lastResult: { can_continue: false } }, now), { stop: 'nothing left to do alone' });
});

test('formatReport and PROMPT', () => {
  const md = formatReport({
    started: at(7, 23), until: at(8, 7), budget: 20, billing: 'api', spent: 1.234, stop: 'budget',
    rounds: [{ start: at(7, 23), minutes: 12, cost: 1.234, summary: 'Read Town X births 1850 | images 1-40' }],
  });
  assert.match(md, /Stopped: budget/);
  assert.match(md, /\$1\.23/);
  assert.match(md, /not your bill/);
  assert.match(md, /Town X births 1850 \\\| images/);
  assert.match(PROMPT(3), /unattended/i);
  assert.match(PROMPT(3), /research-method/);
  assert.match(PROMPT(3), /save-research/);
});
