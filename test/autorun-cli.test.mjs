import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/autorun.mjs', import.meta.url));
const fake = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));
const id = { GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' };

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  mkdirSync(join(dir, 'research'));
  writeFileSync(join(dir, 'agentree.json'), JSON.stringify({ unfinished: { unattended: true } }));
  writeFileSync(join(dir, 'research/RESEARCH-LOG.md'), '# Research log\n');
  writeFileSync(join(dir, 'research/COVERAGE.md'), '# Coverage\n');
  writeFileSync(join(dir, 'research/ledger.jsonl'), '');
  const git = (...a) => spawnSync('git', ['-C', dir, ...a], { env: { ...process.env, ...id }, encoding: 'utf8' });
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  return { dir, git };
}

const round = (o = {}) => ({ stdout: { type: 'result', is_error: false, total_cost_usd: 0.1, result: 'ok', structured_output: { progress: true, can_continue: true, signed_out: [], summary: 'a round', ...o } } });

function run(dir, replies, args) {
  const file = join(dir, '..', `${basename(dir)}-replies.json`);
  writeFileSync(file, JSON.stringify(replies));
  const r = spawnSync('node', [bin, '--cli', fake, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...id, FAKE_REPLIES: file, AGENTREE_AUTORUN_FAST: '1' } });
  const calls = readFileSync(`${file}.calls`, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  return { ...r, calls };
}

const report = dir => {
  const runs = join(dir, 'research', 'runs');
  return readFileSync(join(runs, readdirSync(runs)[0]), 'utf8');
};

test('stops when the round says nothing is left; report committed', () => {
  const { dir, git } = project();
  const r = run(dir, [{ ...round({ can_continue: false, summary: 'Read Town X births' }), touch: true }], ['--billing', 'plan', '--until', '8h']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].unattended, '1');
  assert.ok(r.calls[0].args.includes('dontAsk'));
  assert.ok(r.calls[0].args.includes(`Edit(/${dir}/**)`));
  assert.match(report(dir), /Stopped: nothing left to do alone[\s\S]*Read Town X births/);
  assert.match(git('log', '--format=%s').stdout, /Unattended run/);
  assert.equal(git('status', '--porcelain', '--', 'research/runs').stdout, '');
});

test('stops after two rounds with no change to ledger or coverage', () => {
  const { dir } = project();
  const r = run(dir, [round(), round(), round()], ['--billing', 'plan', '--until', '8h']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.calls.length, 2);
  assert.match(report(dir), /Stopped: no progress in two rounds/);
});

test('budget: each round gets what is left, and the run stops when it is spent', () => {
  const { dir } = project();
  const spend = { ...round(), touch: true };
  spend.stdout.total_cost_usd = 0.6;
  const r = run(dir, [spend], ['--billing', 'api', '--budget', '1']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.calls.length, 2);
  const a = r.calls[1].args;
  assert.equal(a[a.indexOf('--max-budget-usd') + 1], '0.40');
  assert.match(report(dir), /Stopped: budget[\s\S]*\$1\.20/);
});

test('two failed rounds in a row stop the run', () => {
  const { dir } = project();
  const r = run(dir, [{ stdout: 'crash', exit: 1 }], ['--billing', 'plan', '--until', '8h']);
  assert.equal(r.calls.length, 2);
  assert.match(report(dir), /Stopped: two failed rounds/);
});

test('usage limit: waits for the reset, then goes on', () => {
  const { dir } = project();
  const limit = { stdout: { type: 'result', is_error: true, total_cost_usd: 0, result: "You've hit your session limit · resets 3:45am" }, exit: 1 };
  const until = new Date(Date.now() + 3 * 86400e3).toISOString().slice(0, 16);
  const r = run(dir, [limit, { ...round({ can_continue: false }), touch: true }], ['--billing', 'plan', '--until', until]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.calls.length, 2);
  assert.match(r.stdout, /usage limit/i);
  assert.match(report(dir), /Stopped: nothing left to do alone/);
});

test('Ctrl-C lets the current round finish and save, then stops', { skip: process.platform === 'win32' }, async () => {
  const { dir } = project();
  const file = join(dir, '..', `${basename(dir)}-replies.json`);
  writeFileSync(file, JSON.stringify([{ ...round(), touch: true, delay: 1500 }]));
  const p = spawn('node', [bin, '--cli', fake, '--billing', 'plan', '--until', '8h'], { cwd: dir, detached: true, env: { ...process.env, ...id, FAKE_REPLIES: file, AGENTREE_AUTORUN_FAST: '1' } });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  await new Promise(res => setTimeout(res, 700));
  process.kill(-p.pid, 'SIGINT'); // the whole process group, as a terminal's Ctrl-C does
  const code = await new Promise(res => p.on('close', res));
  assert.equal(code, 0);
  assert.match(out, /Round 1[^\n]*a round/);
  assert.match(report(dir), /Stopped: stopped by you/);
  assert.equal(readFileSync(`${file}.calls`, 'utf8').trim().split('\n').length, 1);
  assert.equal(readFileSync(join(dir, 'research/ledger.jsonl'), 'utf8').trim().split('\n').length, 1);
});

test('closing the terminal or SIGTERM ends the round too', { skip: process.platform === 'win32' }, async () => {
  const { dir } = project();
  const file = join(dir, '..', `${basename(dir)}-replies.json`);
  writeFileSync(file, JSON.stringify([{ ...round(), touch: true, delay: 1500 }]));
  const p = spawn('node', [bin, '--cli', fake, '--billing', 'plan', '--until', '8h'], { cwd: dir, env: { ...process.env, ...id, FAKE_REPLIES: file, AGENTREE_AUTORUN_FAST: '1' } });
  await new Promise(res => setTimeout(res, 700));
  p.kill('SIGHUP');
  await new Promise(res => p.on('close', res));
  await new Promise(res => setTimeout(res, 1500));
  assert.equal(readFileSync(join(dir, 'research/ledger.jsonl'), 'utf8'), '', 'the round kept running after the runner went');
});

test('refuses to start unless turned on in agentree.json', () => {
  const { dir } = project();
  writeFileSync(join(dir, 'agentree.json'), '{}');
  const r = spawnSync('node', [bin, '--cli', fake, '--billing', 'plan', '--until', '8h'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unfinished/);
});

test('refuses to start with uncommitted research files or bad options', () => {
  const { dir } = project();
  appendFileSync(join(dir, 'research/ledger.jsonl'), '{}\n');
  const r = spawnSync('node', [bin, '--cli', fake, '--billing', 'plan', '--until', '8h'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /uncommitted/);
  const elsewhere = spawnSync('node', [bin, '--cli', fake, '--billing', 'plan', '--until', '8h', '--project', dir], { cwd: tmpdir(), encoding: 'utf8' });
  assert.match(elsewhere.stderr, /uncommitted/);
  const bad = spawnSync('node', [bin, '--billing', 'api'], { cwd: dir, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /--budget/);
});
