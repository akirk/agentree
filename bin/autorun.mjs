#!/usr/bin/env node
// Unattended run: research rounds back to back, one fresh `claude -p` session each, until a limit.
// Start it from the `run-unattended` skill, which checks sign-ins first. Ctrl-C stops it.
// Design: docs/superpowers/specs/2026-11-05-unattended-runs-design.md
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findConfig, loadConfig } from '../lib/config.mjs';
import { PROMPT, formatReport, nextStep, parseArgs, parseReset, parseRound, roundArgs } from '../lib/autorun.mjs';

const RETRY_MS = 30 * 60e3; // usage limit with no readable reset time
const fast = process.env.AGENTREE_AUTORUN_FAST === '1'; // tests: no real waiting

function die(msg) {
  console.error(msg);
  process.exit(1);
}

const git = (root, ...a) => spawnSync('git', ['-C', root, ...a], { encoding: 'utf8' });

let opts;
try { opts = parseArgs(process.argv.slice(2)); } catch (e) { die(e.message); }

const cfgFile = findConfig(opts.project ?? process.cwd());
if (!cfgFile) die('No agentree.json here or in a parent folder. Run this in a research project.');
const { paths, unfinished } = loadConfig(cfgFile);
if (!unfinished.unattended) die('Unattended runs are unfinished and off. To try one anyway, set "unfinished": { "unattended": true } in agentree.json.');
const root = dirname(cfgFile);
if (git(root, 'rev-parse', '--is-inside-work-tree').status !== 0) die(`${root} is not a git repository. Unattended runs need git to track each round.`);
const watched = [paths.ledger, paths.log, paths.coverage, paths.tree].map(p => relative(root, p));
const dirty = git(root, 'status', '--porcelain', '--', ...watched).stdout.trim();
if (dirty) die(`Research files have uncommitted changes. Commit them first:\n${dirty}`);

const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Rounds may write files only in the project, and in research folders the config puts elsewhere.
const inside = (d, top) => !relative(top, d).startsWith('..');
const writeDirs = [root];
for (const d of [paths.archive, paths.crops, paths.nameIndex, ...[paths.log, paths.coverage, paths.ledger, paths.registers, paths.tree].map(p => dirname(p))]) {
  if (!writeDirs.some(w => inside(d, w))) writeDirs.push(d);
}
const runsDir = join(dirname(paths.log), 'runs');
mkdirSync(runsDir, { recursive: true });
const started = new Date();
const pad = n => String(n).padStart(2, '0');
const stamp = `${started.getFullYear()}-${pad(started.getMonth() + 1)}-${pad(started.getDate())}-${pad(started.getHours())}${pad(started.getMinutes())}`;
const reportFile = join(runsDir, `${stamp}.md`);

const run = { started, until: opts.until, budget: opts.budget, billing: opts.billing, spent: 0, stop: null, rounds: [] };
const state = { until: opts.until, budget: opts.budget, spent: 0, failsInRow: 0, idleInRow: 0, lastResult: null, resetAt: null };

function saveReport(message) {
  writeFileSync(reportFile, formatReport(run));
  const rel = relative(root, reportFile);
  git(root, 'add', '--', rel);
  git(root, 'commit', '-q', '-m', message, '--', rel);
}

// Keep a Mac awake while the run lasts.
if (process.platform === 'darwin' && opts.cli === 'claude') {
  spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore', detached: true }).unref();
}

let child = null;
let stopRequested = false;
let wake = null;
// First Ctrl-C: let the round finish and save, then stop. Second: end the round now.
// Rounds run in their own process group, so the terminal's Ctrl-C reaches only this process.
process.on('SIGINT', () => {
  if (stopRequested || !child) {
    child?.kill('SIGINT');
  } else {
    console.log('Stopping after this round saves its work. Press Ctrl-C again to stop now.');
  }
  stopRequested = true;
  wake?.();
});

// Terminal closed, or killed: end the round as well (it's in its own process group), then go.
for (const sig of ['SIGHUP', 'SIGTERM']) {
  process.on(sig, () => {
    child?.kill('SIGTERM');
    process.exit(1);
  });
}

const sleep = ms => new Promise(res => {
  const t = setTimeout(res, fast ? 0 : ms);
  wake = () => { clearTimeout(t); res(); };
});

function runRound(n) {
  const args = roundArgs({ prompt: PROMPT(n), budgetLeft: state.budget === null ? null : state.budget - state.spent, pluginRoot, writeDirs });
  const [cmd, pre] = /\.m?js$/.test(opts.cli) ? [process.execPath, [opts.cli]] : [opts.cli, []];
  return new Promise(res => {
    let out = '';
    let err = '';
    child = spawn(cmd, [...pre, ...args], { cwd: root, env: { ...process.env, AGENTREE_UNATTENDED: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { err += e.message; });
    child.on('close', code => { child = null; res({ code, out, err }); });
  });
}

const time = d => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
console.log(`Unattended run started ${time(started)}. Report: ${relative(root, reportFile)}. Ctrl-C to stop.`);

for (let n = 1; ; n++) {
  if (stopRequested) { run.stop = 'stopped by you'; break; }
  const step = nextStep(state, new Date());
  if (step.stop) { run.stop = step.stop; break; }
  if (step.wait) {
    console.log(`Usage limit: waiting until ${time(step.wait)}.`);
    await sleep(step.wait - Date.now());
    state.resetAt = null;
    n--;
    continue;
  }

  const before = git(root, 'rev-parse', 'HEAD').stdout.trim();
  const start = new Date();
  const { code, out, err } = await runRound(n);
  const r = parseRound(out);
  const limit = parseReset(`${out}\n${err}\n${r.text}`, new Date());
  state.spent += r.cost;
  run.spent = state.spent;

  let summary;
  if (limit) {
    state.resetAt = limit.at ?? new Date(Date.now() + RETRY_MS);
    summary = `Usage limit reached; resets about ${time(state.resetAt)}`;
  } else if (!r.ok || code !== 0) {
    state.failsInRow++;
    summary = `Failed (exit ${code}): ${(r.text || err || out).replace(/\s+/g, ' ').slice(0, 200)}`;
  } else {
    state.failsInRow = 0;
    summary = r.result.summary;
    if (r.result.signed_out?.length) summary += ` (signed out: ${r.result.signed_out.join(', ')})`;
  }
  if (!limit) {
    const changed = git(root, 'diff', '--quiet', before, '--', relative(root, paths.ledger), relative(root, paths.coverage)).status === 1;
    state.idleInRow = changed ? 0 : state.idleInRow + 1;
    state.lastResult = r.ok ? r.result : null;
  }
  run.rounds.push({ start, minutes: (Date.now() - start) / 60e3, cost: r.cost, summary });
  console.log(`Round ${n} (${time(start)}): $${r.cost.toFixed(2)}. ${summary}`);
  saveReport(`Unattended run: round ${n}`);
}

saveReport(`Unattended run: stopped (${run.stop})`);
console.log(`Stopped: ${run.stop}. ${run.rounds.length} rounds, about $${run.spent.toFixed(2)}. Report: ${relative(root, reportFile)}`);
process.exit(0);
