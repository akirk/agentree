// Ledger: one JSON object per line, one line per find. Format: skills/research-method/ledger.md
import { readFileSync } from 'node:fs';

export const STATUSES = ['lead', 'confirmed', 'rejected'];
export const PROOFS = ['direct', 'indirect', '—', '-'];
export const NEEDS_USER = ['judgement', 'reading'];
const REQUIRED = ['id', 'date_logged', 'person', 'source', 'verbatim', 'status', 'on_tree'];
const STRINGS = ['id', 'date_logged', 'question', 'person', 'source', 'image', 'page_type', 'crop',
  'verbatim', 'spelling_seen', 'reading_by', 'status', 'proof', 'skeptic', 'needs_user', 'review'];

// The first word of status/proof is the value; anything after it is a note.
const head = s => String(s).trim().split(/[\s(;,:]/)[0].toLowerCase();

// Returns { entries, errors }. Errors are strings starting with "line N:".
export function checkLedger(text) {
  const entries = [];
  const errors = [];
  const seen = new Map();
  text.split('\n').forEach((line, i) => {
    const n = i + 1;
    if (!line.trim()) return;
    let e;
    try { e = JSON.parse(line); } catch (err) { errors.push(`line ${n}: not valid JSON (${err.message})`); return; }
    if (e === null || typeof e !== 'object' || Array.isArray(e)) { errors.push(`line ${n}: must be a JSON object`); return; }
    const where = `line ${n}${typeof e.id === 'string' ? ` (${e.id})` : ''}`;
    for (const k of REQUIRED) if (!(k in e)) errors.push(`${where}: missing "${k}"`);
    for (const k of STRINGS) if (k in e && typeof e[k] !== 'string') errors.push(`${where}: "${k}" must be a string`);
    if (typeof e.id === 'string') {
      if (!e.id) errors.push(`${where}: "id" is empty`);
      else if (seen.has(e.id)) errors.push(`${where}: id also used on line ${seen.get(e.id)}`);
      else seen.set(e.id, n);
    }
    if (typeof e.date_logged === 'string' && !/^\d{4}-\d{2}-\d{2}/.test(e.date_logged)) errors.push(`${where}: "date_logged" must start with YYYY-MM-DD`);
    if (typeof e.status === 'string' && !STATUSES.includes(head(e.status))) errors.push(`${where}: "status" must start with ${STATUSES.join(', ')}`);
    if (typeof e.proof === 'string' && e.proof && !PROOFS.includes(head(e.proof))) errors.push(`${where}: "proof" must start with direct, indirect or —`);
    if ('on_tree' in e && typeof e.on_tree !== 'boolean') errors.push(`${where}: "on_tree" must be true or false`);
    if (e.on_tree === true && typeof e.status === 'string' && head(e.status) !== 'confirmed') errors.push(`${where}: on the tree but status is not confirmed`);
    if (typeof e.needs_user === 'string') {
      if (!NEEDS_USER.includes(e.needs_user)) errors.push(`${where}: "needs_user" must be judgement or reading`);
      // A confirmed line may be parked only when it's on the tree: a tree fact in doubt.
      else if (e.needs_user === 'judgement' && typeof e.status === 'string' && head(e.status) === 'confirmed' && e.on_tree !== true) errors.push(`${where}: needs_user is judgement but status is confirmed and it isn't on the tree`);
    }
    if (typeof e.review === 'string') {
      if (e.review !== 'pending' && !/^done \d{4}-\d{2}-\d{2}/.test(e.review)) errors.push(`${where}: "review" must be pending or "done YYYY-MM-DD"`);
      else if (e.review === 'pending' && e.on_tree !== true) errors.push(`${where}: review is pending but on_tree is not true`);
    }
    if ('box' in e && e.box !== null && !(typeof e.box === 'string' || (Array.isArray(e.box) && e.box.length === 4 && e.box.every(Number.isFinite)))) {
      errors.push(`${where}: "box" must be "x0,y0,x1,y1", a list of 4 numbers, or null`);
    }
    if ('ask' in e) for (const p of askProblems(e.ask)) errors.push(`${where}: ${p}`);
    entries.push(e);
  });
  return { entries, errors };
}

// A box as fractions of the image: "x0,y0,x1,y1" or [x0, y0, x1, y1], each 0–1, x1 > x0, y1 > y0.
const goodBox = b => {
  const v = Array.isArray(b) ? b : typeof b === 'string' ? b.split(/[\s,]+/).filter(Boolean).map(Number) : null;
  return !!v && v.length === 4 && v.every(n => Number.isFinite(n) && n >= 0 && n <= 1) && v[2] > v[0] && v[3] > v[1];
};

// `ask`: the question for the user in the Document Reviewer (skills/research-method/ledger.md).
export function askProblems(ask) {
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(ask)) return ['"ask" must be an object'];
  const out = [];
  if (typeof ask.question !== 'string' || !ask.question.trim()) out.push('"ask.question" must be a non-empty string');
  if (!Array.isArray(ask.choices) || !ask.choices.every(c => typeof c === 'string' && c.trim())) out.push('"ask.choices" must be a list of non-empty strings');
  for (const k of ['where', 'why']) if (ask[k] !== undefined && typeof ask[k] !== 'string') out.push(`"ask.${k}" must be a string`);
  if (ask.box !== undefined && !goodBox(ask.box)) out.push('"ask.box" must be "x0,y0,x1,y1" as fractions');
  if (ask.examples !== undefined) {
    if (!Array.isArray(ask.examples)) out.push('"ask.examples" must be a list');
    else ask.examples.forEach((x, i) => {
      if (!isObj(x)) { out.push(`"ask.examples[${i}]" must be an object`); return; }
      if (typeof x.image !== 'string' || !x.image.trim()) out.push(`"ask.examples[${i}].image" must name the image`);
      if (!goodBox(x.box)) out.push(`"ask.examples[${i}].box" must be "x0,y0,x1,y1" as fractions`);
      if (typeof x.label !== 'string' || !x.label.trim()) out.push(`"ask.examples[${i}].label" must be a non-empty string`);
    });
  }
  if (ask.lines !== undefined) {
    if (!Array.isArray(ask.lines)) out.push('"ask.lines" must be a list');
    else ask.lines.forEach((l, i) => {
      if (!isObj(l) || typeof l.text !== 'string') { out.push(`"ask.lines[${i}].text" must be a string`); return; }
      if (l.box !== undefined && !goodBox(l.box)) out.push(`"ask.lines[${i}].box" must be "x0,y0,x1,y1" as fractions`);
      if (l.en !== undefined && typeof l.en !== 'string') out.push(`"ask.lines[${i}].en" must be a string`);
    });
  }
  return out;
}

// Ancestry hint ids cited in the ledger's `source` fields ("Ancestry hint 1008: ..."), sorted, no repeats.
export function hintIds(entries) {
  const ids = new Set();
  for (const e of entries) {
    for (const m of String(e.source ?? '').matchAll(/Ancestry hint (\d+)/gi)) ids.add(m[1]);
  }
  return [...ids].sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
}

// During an unattended run: every line newly on the tree must be marked review "pending",
// and nothing may come off the tree. `before` is the ledger at the last commit.
export function unattendedProblems(before, after) {
  const was = new Set(before.filter(e => e.on_tree === true).map(e => e.id));
  const now = new Map(after.map(e => [e.id, e]));
  const problems = [];
  for (const e of after) {
    if (e.on_tree === true && !was.has(e.id) && e.review !== 'pending') problems.push(`${e.id}: added to the tree during an unattended run; set "review": "pending"`);
  }
  for (const id of was) {
    if (now.get(id)?.on_tree !== true) problems.push(`${id}: taken off the tree during an unattended run; park it for the person instead (needs_user)`);
  }
  return problems;
}

export function checkLedgerFile(file) {
  return checkLedger(readFileSync(file, 'utf8'));
}
