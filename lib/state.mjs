// Whether a research project's notes are saved: documented (no research work in this session
// since the notes were last committed), committed (research files clean) and passing the checks.
// Used by bin/research-state.mjs, the Stop hook and the save-research skill.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import { checkLedgerFile } from './ledger.mjs';
import { checkProject, ledgerAtHead } from './projectcheck.mjs';
import { workLabel, workSince } from './worklog.mjs';

// The files save-research brings up to date. Image folders (archive, crops, downloads) aren't in git.
const RESEARCH_PATHS = ['log', 'coverage', 'ledger', 'registers', 'tree', 'nameIndex'];

const git = (cwd, ...args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });

const inside = (parent, child) => {
  const r = relative(parent, child);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};

// transcript: path to this session's transcript, or null when unknown (then work isn't checked).
// Returns { git, saved, changed: [labels], problems: [messages], work: label, workChecked, head }.
export function researchState(cfg, { transcript = null } = {}) {
  const top = git(cfg.root, 'rev-parse', '--show-toplevel');
  if (top.status !== 0) return { git: false, saved: false, changed: [], problems: [], work: '', workChecked: false, head: null };
  const repo = resolve(top.stdout.trim());

  const tracked = RESEARCH_PATHS.map(k => cfg.paths[k]).filter(p => inside(repo, p));
  const specs = tracked.map(p => relative(repo, p) || '.');
  const changed = [];
  if (tracked.length) {
    const st = git(repo, 'status', '--porcelain', '-z', '--untracked-files=all', '--', ...specs);
    const files = st.stdout.split('\0').filter(Boolean).map(l => resolve(repo, l.slice(3)));
    for (const k of RESEARCH_PATHS) {
      const p = cfg.paths[k];
      if (!files.some(f => inside(p, f))) continue;
      let label = k === 'nameIndex' ? `${basename(p)}/` : basename(p);
      if (k === 'ledger' && existsSync(p)) {
        const added = checkLedgerFile(p).entries.length - ledgerAtHead(p).length;
        if (added > 0) label += ` (+${added} ${added === 1 ? 'find' : 'finds'})`;
      }
      changed.push(label);
    }
  }

  // Work after the last commit that touched the notes isn't documented yet.
  let work = '';
  const workChecked = !!(transcript && existsSync(transcript));
  if (workChecked) {
    const last = tracked.length ? git(repo, 'log', '-1', '--format=%ct', '--', ...specs).stdout.trim() : '';
    work = workLabel(workSince(readFileSync(transcript, 'utf8'), last ? Number(last) * 1000 : 0));
  }

  const problems = checkProject(cfg);
  const log = git(repo, 'log', '-1', '--format=%h%x09%cd', '--date=format:%Y-%m-%d %H:%M');
  const [hash, date] = log.status === 0 ? log.stdout.trim().split('\t') : [];
  const head = hash ? { hash, date } : null;
  return { git: true, saved: !changed.length && !problems.length && !work, changed, problems, work, workChecked, head };
}

// One line for the user.
export function stateLine(s) {
  if (!s.git) return 'Research notes: not in a git repository, so saved state is unknown.';
  if (s.saved) {
    const at = s.head ? ` (commit ${s.head.hash}, ${s.head.date})` : '';
    return `Research notes saved${at}.${s.workChecked ? '' : ' This session\'s work was not checked (no transcript found).'}`;
  }
  const parts = [];
  if (s.work) parts.push(`not yet documented: ${s.work} since the last save`);
  if (s.changed.length) parts.push(`uncommitted ${s.changed.join(', ')}`);
  for (const p of s.problems) parts.push(p.split('\n')[0].replace(/ \(.*\):$/, '').replace(/:$/, '').toLowerCase());
  return `Research notes not saved: ${parts.join('; ')}.`;
}
