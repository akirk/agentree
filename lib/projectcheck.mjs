// The checks a research project must pass before a commit: ledger lines, the tree file and its links,
// register maps and the research log's Status. Shared by the commit hook and research-state.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { checkLog } from './checklog.mjs';
import { checkLedger, checkLedgerFile, unattendedProblems } from './ledger.mjs';
import { loadRegisters } from './registers.mjs';
import { checkLedgerLinks, checkTree } from './tree.mjs';

// A file's text as of the last commit, or null when it isn't committed. Node keeps only 1 MB of a
// command's output by default; research files grow past that.
export const atHead = file => {
  const r = spawnSync('git', ['-C', dirname(file), 'show', `HEAD:./${basename(file)}`], { encoding: 'utf8', maxBuffer: 1 << 30 });
  if (r.error) throw new Error(`git show failed for ${file}: ${r.error.message}`);
  return r.status === 0 ? r.stdout : null;
};

// The ledger as of the last commit; empty when there is none yet.
export function ledgerAtHead(file) {
  const text = atHead(file);
  return text === null ? [] : checkLedger(text).entries;
}

// How many people the tree had at the last commit; 0 when unknown.
function peopleAtHead(file) {
  const text = atHead(file);
  try { return JSON.parse(text).people.length || 0; } catch { return 0; }
}

// True when most of the tree's lines at the last commit are gone: a script wrote the whole file
// again in a new layout. Small files are skipped; any edit to them changes most lines.
export function rewritten(text, headText) {
  if (headText === null) return false;
  const old = headText.split('\n').filter(l => l.trim());
  if (old.length < 20) return false;
  const left = new Map();
  for (const l of text.split('\n')) left.set(l, (left.get(l) ?? 0) + 1);
  let kept = 0;
  for (const l of old) {
    const n = left.get(l) ?? 0;
    if (n > 0) { kept++; left.set(l, n - 1); }
  }
  return kept < old.length / 2;
}

// A tree that can't be read, fails its checks, lost most of its people since the last commit
// (a script or merge emptied it), or was rewritten in a new layout. Returns { tree, problem }.
function readTree(file) {
  let tree;
  const text = readFileSync(file, 'utf8');
  try { tree = JSON.parse(text); } catch (e) {
    return { problem: `Tree can't be read (${file}): ${e.message}\nRestore it from the last commit (git show HEAD:<path>) and redo your changes.` };
  }
  const errors = checkTree(tree);
  if (errors.length) return { problem: `Tree has problems (${file}):\n- ${errors.join('\n- ')}\nFix them (format: agentree research-method skill, tree.md).` };
  if (rewritten(text, atHead(file))) {
    return { problem: `Tree was rewritten in a new layout (${file}): most of its lines changed since the last commit.\nA script likely loaded and saved the whole file. Restore it from the last commit (git show HEAD:<path>) and redo only your changes, as small edits. If the user asked for a new layout, ask them to commit it.` };
  }
  const before = peopleAtHead(file);
  const now = Array.isArray(tree.people) ? tree.people.length : 0;
  if (before >= 4 && now < before / 2) {
    return { problem: `Tree lost most of its people (${file}): ${before} at the last commit, ${now} now.\nA script or merge likely emptied it. Restore it from the last commit (git show HEAD:<path>) and redo your changes. If you meant to remove them, ask the user.` };
  }
  return { tree };
}

// Returns a list of problem messages (empty when all is well).
// unattended: also require review "pending" on tree additions since the last commit.
export function checkProject({ paths, checks }, { unattended = false } = {}) {
  const out = [];
  let entries = [];
  if (existsSync(paths.ledger)) {
    const r = checkLedgerFile(paths.ledger);
    entries = r.entries;
    if (r.errors.length) out.push(`Ledger has problems (${paths.ledger}):\n- ${r.errors.join('\n- ')}\nFix those lines (format: agentree research-method skill, ledger.md).`);
  }
  if (unattended && existsSync(paths.ledger) && !out.length) {
    const problems = unattendedProblems(ledgerAtHead(paths.ledger), entries);
    if (problems.length) out.push(`Unattended run (${paths.ledger}):\n- ${problems.join('\n- ')}\nSee "Unattended runs" in the agentree research-method skill.`);
  }
  if (existsSync(paths.tree)) {
    const { tree, problem } = readTree(paths.tree);
    if (problem) out.push(problem);
    const errors = tree && entries.length && !out.length ? checkLedgerLinks(tree, entries).errors : [];
    if (errors.length) out.push(`Tree doesn't match the ledger (${paths.tree}):\n- ${errors.join('\n- ')}\nList each confirmed find's ledger id in its tree source's "ledger", and set on_tree to match (agentree research-method skill, tree.md).`);
  }
  if (existsSync(paths.registers)) {
    const r = loadRegisters(paths.registers);
    if (r.errors.length) out.push(`Register maps have problems (${paths.registers}):\n- ${r.errors.join('\n- ')}\nFix them (format: agentree research-method skill, registers.md).`);
  }
  if (existsSync(paths.log)) {
    const problems = checkLog(readFileSync(paths.log, 'utf8'), entries, checks);
    if (problems.length) out.push(`Research log status is stale (${paths.log}):\n- ${problems.join('\n- ')}\n` +
      'Update the Status block and open-questions table at the top of the research log.');
  }
  return out;
}
