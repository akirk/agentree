// Unattended runs: the pure parts of bin/autorun.mjs (arguments, limits, round output, report).
// Design: docs/superpowers/specs/2026-11-05-unattended-runs-design.md
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export const USAGE = `Usage: autorun.mjs --billing plan|api [--until TIME] [--budget USD] [--project DIR]
  --billing plan   sessions run on a Claude plan (Pro, Max, ...): --until is required
  --billing api    sessions are billed to an API key: --budget is required
  --until TIME     stop starting rounds after TIME: 07:00 (next time it's 07:00), 8h, 90m, or 2026-11-09T08:00
  --budget USD     stop when the rounds' estimated cost reaches USD
  --project DIR    the research project (default: this folder)`;

const fail = msg => { throw new Error(`${msg}\n${USAGE}`); };

// "07:00" -> next 07:00; "8h" / "90m" -> from now; else a date-time Date can read.
export function parseUntil(s, now) {
  let m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m && +m[1] < 24 && +m[2] < 60) {
    const d = new Date(now);
    d.setHours(+m[1], +m[2], 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    return d;
  }
  m = /^(\d+(?:\.\d+)?)(h|m)$/.exec(s);
  if (m) return new Date(now.getTime() + m[1] * (m[2] === 'h' ? 3600e3 : 60e3));
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      if (d <= now) fail(`--until ${s} is in the past`);
      return d;
    }
  }
  return fail(`--until: can't read "${s}"`);
}

export function parseArgs(argv, now = new Date()) {
  const o = { until: null, budget: null, billing: null, cli: 'claude', project: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (!['--until', '--budget', '--billing', '--cli', '--project'].includes(k)) fail(`unknown option ${k}`);
    if (v === undefined) fail(`${k} needs a value`);
    i++;
    if (k === '--until') o.until = parseUntil(v, now);
    else if (k === '--budget') {
      o.budget = Number(v);
      if (!(Number.isFinite(o.budget) && o.budget > 0)) fail('--budget must be a positive number of US dollars');
    } else if (k === '--billing') {
      if (!['plan', 'api'].includes(v)) fail('--billing must be plan or api');
      o.billing = v;
    } else if (k === '--project') o.project = v;
    else o.cli = v;
  }
  if (!o.billing) fail('--billing is required');
  if (o.billing === 'api' && o.budget === null) fail('--billing api needs --budget');
  if (o.billing === 'plan' && o.until === null) fail('--billing plan needs --until');
  return o;
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// Claude Code's usage-limit message, e.g. "You've hit your session limit · resets 3:45pm" or
// "... weekly limit · resets Mon 12:00am". Returns null when there's no such message,
// else { at }: one minute after the next reset, or null when the time can't be read.
export function parseReset(text, now = new Date()) {
  const m = /You[’']ve hit your [\w ]*?limit([^\n]*)/i.exec(String(text));
  if (!m) return null;
  const t = /resets\s+(?:(sun|mon|tue|wed|thu|fri|sat)\w*\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(m[1]);
  if (!t) return { at: null };
  let hour = +t[2] % 12;
  if (t[4].toLowerCase() === 'pm') hour += 12;
  const d = new Date(now);
  d.setHours(hour, +(t[3] ?? 0), 0, 0);
  if (t[1]) {
    const day = DAYS.indexOf(t[1].toLowerCase());
    while (d.getDay() !== day || d <= now) d.setDate(d.getDate() + 1);
  } else if (d <= now) d.setDate(d.getDate() + 1);
  return { at: new Date(d.getTime() + 60e3) };
}

// One round's stdout from `claude -p --output-format json`.
// ok: a clean finish with the round result in structured_output.
export function parseRound(stdout) {
  let o = null;
  const s = String(stdout).trim();
  for (const candidate of [s, s.split('\n').at(-1)]) {
    try { o = JSON.parse(candidate); break; } catch { /* try the last line */ }
  }
  if (!o || typeof o !== 'object') return { ok: false, cost: 0, result: null, text: s.slice(-2000) };
  const result = o.structured_output && typeof o.structured_output === 'object' ? o.structured_output : null;
  return {
    ok: o.is_error !== true && result !== null,
    cost: Number.isFinite(o.total_cost_usd) ? o.total_cost_usd : 0,
    result,
    text: typeof o.result === 'string' ? o.result : '',
  };
}

export const ROUND_SCHEMA = {
  type: 'object',
  properties: {
    progress: { type: 'boolean', description: 'This round added or changed ledger lines, coverage rows or the tree' },
    can_continue: { type: 'boolean', description: 'There is more research you can do without the person' },
    signed_out: { type: 'array', items: { type: 'string' }, description: 'Archives that said signed out this round' },
    summary: { type: 'string', description: 'One line: what this round did' },
  },
  required: ['progress', 'can_continue', 'signed_out', 'summary'],
};

// What a research round may do without asking. Anything else is refused.
// Each script is listed by name: a rule over a whole folder would also match "bin/../elsewhere".
// File writes only inside writeDirs (Edit rules cover every file-editing tool).
export function allowedTools(pluginRoot, writeDirs) {
  const scripts = [];
  for (const [prog, dir, ext] of [['node', 'bin', '.mjs'], ['python3', 'tools', '.py']]) {
    for (const f of readdirSync(join(pluginRoot, dir))) {
      if (!f.endsWith(ext) || f.startsWith('test_') || f === 'autorun.mjs') continue;
      const p = `${pluginRoot}/${dir}/${f}`;
      scripts.push(`Bash(${prog} ${p} *)`, `Bash(${prog} ${p})`, `Bash(${prog} "${p}" *)`, `Bash(${prog} "${p}")`);
    }
  }
  return [
    'Read', 'Glob', 'Grep', 'Agent', 'Skill', 'TodoWrite', 'WebSearch', 'WebFetch',
    ...writeDirs.map(d => `Edit(/${d.replace(/\/$/, '')}/**)`),
    ...scripts,
    'Bash(git add *)', 'Bash(git commit *)', 'Bash(git status*)', 'Bash(git diff*)', 'Bash(git log*)', 'Bash(git show *)', 'Bash(git push*)',
    'Bash(grep *)', 'Bash(ls)', 'Bash(ls *)', 'Bash(head *)', 'Bash(tail *)', 'Bash(wc *)', 'Bash(mkdir *)',
  ];
}

export function roundArgs({ prompt, budgetLeft, pluginRoot, writeDirs }) {
  const a = ['-p', prompt, '--output-format', 'json', '--json-schema', JSON.stringify(ROUND_SCHEMA),
    '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--plugin-dir', pluginRoot,
    '--allowedTools', ...allowedTools(pluginRoot, writeDirs)];
  if (budgetLeft !== null && budgetLeft !== undefined) a.push('--max-budget-usd', budgetLeft.toFixed(2));
  return a;
}

// Before each round: stop, wait for a usage-limit reset, or run.
export function nextStep(s, now = new Date()) {
  if (s.until && now >= s.until) return { stop: 'time limit' };
  if (s.budget !== null && s.budget - s.spent < 0.05) return { stop: 'budget' };
  if (s.resetAt) return s.until && s.resetAt <= s.until ? { wait: s.resetAt } : { stop: 'usage limit' };
  if (s.failsInRow >= 2) return { stop: 'two failed rounds' };
  if (s.idleInRow >= 2) return { stop: 'no progress in two rounds' };
  if (s.lastResult?.can_continue === false) return { stop: 'nothing left to do alone' };
  return { run: true };
}

const when = d => (d ? d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const usd = n => `$${n.toFixed(2)}`;
const cell = s => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|');

export function formatReport(run) {
  const lines = [
    `# Unattended run, ${when(run.started)}`,
    '',
    `- Billing: ${run.billing}. Until: ${when(run.until)}. Budget: ${run.budget === null ? '—' : usd(run.budget)}`,
    `- Stopped: ${run.stop ?? 'still running'}`,
    `- Rounds: ${run.rounds.length}. Cost: ${usd(run.spent)} (estimate from Claude Code, not your bill)`,
    '',
    '| # | Started | Minutes | Cost | Summary |',
    '|---|---|---|---|---|',
    ...run.rounds.map((r, i) => `| ${i + 1} | ${when(r.start)} | ${Math.round(r.minutes)} | ${usd(r.cost)} | ${cell(r.summary)} |`),
    '',
    'What waits on you: `node <plugin>/bin/ledger.mjs queue`, or the `review-queue` skill.',
    '',
  ];
  return lines.join('\n');
}

export const PROMPT = round => `This is round ${round} of an unattended agentree run. Nobody is watching, and nobody can answer questions or sign in.

1. Follow the agentree research-method skill, including its "Unattended runs" section.
2. Resume research from the research log and do one research round.
3. Then follow the save-research skill: bring the notes up to date, run the checks, commit. Skip its last step (telling the user to /clear).
4. End with the round result: progress (this round added or changed ledger lines, coverage rows or the tree), can_continue (there is more research you can do without the person), signed_out (archives that said signed out), summary (one line).`;
