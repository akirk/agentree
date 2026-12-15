// The Document Reviewer's data: what waits on the user, where each item's images are on disk, and the
// answers the user gives on the page. The page never changes the ledger or tree; the agent applies
// the answers (skills/review-queue/SKILL.md).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, appendFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { expandHome } from './config.mjs';
import { reviewQueue } from './queue.mjs';
import { askProblems } from './ledger.mjs';

export const KINDS = ['review', 'judgement', 'reading'];
// What the user can answer, by kind.
export const ANSWERS = {
  review: ['holds', 'wrong'],
  judgement: ['confirm', 'lead', 'reject'],
  reading: ['reading', 'unsure'],
};
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.tif', '.tiff']);

export const answersFile = paths => join(dirname(paths.ledger), 'review-answers.jsonl');
export const settingsFile = paths => join(dirname(paths.ledger), 'review-settings.json');

// "x0,y0,x1,y1" or [x0,y0,x1,y1] as fractions → [x0,y0,x1,y1], or null.
export function parseBox(box) {
  const v = Array.isArray(box) ? box : typeof box === 'string' ? box.split(/[\s,]+/).filter(Boolean).map(Number) : null;
  if (!v || v.length !== 4 || !v.every(Number.isFinite)) return null;
  const [x0, y0, x1, y1] = v;
  if (x1 <= x0 || y1 <= y0 || x0 < 0 || y0 < 0 || x1 > 1 || y1 > 1) return null;
  return v;
}

const isFile = p => { try { return statSync(p).isFile(); } catch { return false; } };

// "123-0004" and "123-4" are the same image: compare names in lower case, without leading zeros
// in the last number.
export const nameKey = s => String(s).toLowerCase().replace(/-0+(\d+)$/, '-$1');
const ARK = /(?:3[:_]1[:_])?([0-9A-Z]{4}-[0-9A-Z]{3,4}-[0-9A-Z]{3,4}(?:-[0-9A-Z]{1,2})?)\b/g;

// Every image in the archive, by name (nameKey of the file name without extension) and by
// FamilySearch ARK id ("ark:3Q9M-..."): from by-ark file names and each volume's images.txt
// (line n = the ARK of image n). Built once per call; a few thousand files take milliseconds.
export function archiveIndex(archive) {
  const index = new Map();
  const dirs = d => { try { return readdirSync(d, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name); } catch { return []; } };
  for (const site of dirs(archive)) {
    for (const vol of dirs(join(archive, site))) {
      const dir = join(archive, site, vol);
      let names = [];
      try { names = readdirSync(dir); } catch { continue; }
      const byNumber = new Map();
      for (const f of names) {
        if (!IMAGE_EXT.has(extname(f).toLowerCase())) continue;
        const stem = f.slice(0, -extname(f).length);
        const p = join(dir, f);
        if (!index.has(nameKey(stem))) index.set(nameKey(stem), p);
        const n = stem.match(/-0*(\d+)$/);
        if (n) byNumber.set(Number(n[1]), p);
        for (const m of stem.toUpperCase().replace(/_/g, ':').matchAll(ARK)) index.set(`ark:${m[1]}`, p);
      }
      if (names.includes('images.txt')) {
        const lines = readFileSync(join(dir, 'images.txt'), 'utf8').split('\n');
        lines.forEach((line, i) => {
          const p = byNumber.get(i + 1);
          if (!p) return;
          for (const m of line.toUpperCase().matchAll(ARK)) if (!index.has(`ark:${m[1]}`)) index.set(`ark:${m[1]}`, p);
        });
      }
    }
  }
  return index;
}

// The local image file a ledger `image` field names, or null. The field is free text, e.g.
// "FS film 123 image 4; archive/familysearch/123/123-0004.jpg", "archive 123-0004.jpg", "123-0004",
// or an ARK id. Paths are looked for next to the project, the research folder and the archive;
// names, "film N image N" and ARK ids in the archive index.
export function localImage(field, paths, root, index = null) {
  if (typeof field !== 'string') return null;
  const tokens = field.split(/[;,\s()]+/).filter(Boolean);
  const parts = tokens.filter(t => IMAGE_EXT.has(extname(t).toLowerCase()));
  for (const t of parts) {
    const p = expandHome(t);
    const tries = isAbsolute(p) ? [p] : [
      join(root, p),
      join(dirname(paths.ledger), p),
      join(dirname(paths.archive), p),
      join(paths.archive, p),
      join(paths.archive, p.replace(/^archive\//, '')),
    ];
    const hit = tries.find(isFile);
    if (hit) return hit;
  }
  if (!index) return null;
  // File names without a folder, with or without an extension: "123-0004.jpg", "123-0004".
  for (const t of tokens) {
    const stem = IMAGE_EXT.has(extname(t).toLowerCase()) ? t.slice(0, -extname(t).length) : t;
    const p = index.get(nameKey(stem.split('/').pop()));
    if (p) return p;
  }
  // "film 123 image 4", "film 123 img 4".
  const fi = field.match(/film\s+(\d+)\D{0,20}?\b(?:image|img)\s+(\d+)/i);
  if (fi && index.get(nameKey(`${fi[1]}-${fi[2]}`))) return index.get(nameKey(`${fi[1]}-${fi[2]}`));
  for (const m of field.toUpperCase().matchAll(ARK)) if (index.get(`ark:${m[1]}`)) return index.get(`ark:${m[1]}`);
  return null;
}

export function localCrop(crop, paths, root) {
  if (typeof crop !== 'string' || !crop) return null;
  const p = expandHome(crop);
  if (isAbsolute(p)) return isFile(p) ? p : null;
  return [join(paths.crops, p), join(root, p)].find(isFile) ?? null;
}

// The answers file: answers in file order, plus marks. `{"submit": time}` is the user pressing Submit:
// every answer above it is `submitted`; answers after the last one are drafts. `{"seen": time}` is the
// agent reading the answers up to that submit (review.mjs answers or wait). Bad lines are skipped.
// Handwriting examples asked for on the page: `{"want_examples": id, "at": time}` is the user asking,
// `{"examples_done": id, "at": time}` the agent saving them (or finding none), `{"requests_seen": time}`
// the agent reading the requests up to then.
export function readAnswerLog(file) {
  const log = { answers: [], lastSubmit: '', lastSeen: '', requests: [], done: [], lastRequestSeen: '' };
  if (!existsSync(file)) return log;
  let start = 0;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let a;
    try { a = JSON.parse(line); } catch { continue; }
    if (!a || typeof a !== 'object') continue;
    if (typeof a.submit === 'string') {
      for (const x of log.answers.slice(start)) x.submitted = true;
      start = log.answers.length;
      log.lastSubmit = a.submit;
    } else if (typeof a.seen === 'string') log.lastSeen = a.seen;
    else if (typeof a.want_examples === 'string' && typeof a.at === 'string') log.requests.push({ id: a.want_examples, at: a.at });
    else if (typeof a.examples_done === 'string' && typeof a.at === 'string') log.done.push({ id: a.examples_done, at: a.at });
    else if (typeof a.requests_seen === 'string') log.lastRequestSeen = a.requests_seen;
    else if (a.id && a.kind) log.answers.push({ ...a, submitted: false });
  }
  return log;
}

// ---------- Handwriting examples on demand: the user asks on the page, the agent finds them ----------

export function requestExamples(file, id) {
  appendFileSync(file, JSON.stringify({ want_examples: id, at: new Date().toISOString() }) + '\n');
}
export function examplesDone(file, id) {
  appendFileSync(file, JSON.stringify({ examples_done: id, at: new Date().toISOString() }) + '\n');
}
// For each line asked about: 'wanted' (asked, the agent hasn't answered yet) or 'done' (answered since).
export function exampleStates(log) {
  const m = new Map();
  for (const r of log.requests) m.set(r.id, { state: 'wanted', at: r.at });
  for (const d of log.done) { const r = m.get(d.id); if (r && d.at >= r.at) m.set(d.id, { state: 'done', at: d.at }); }
  return new Map([...m].map(([id, v]) => [id, v.state]));
}
// Requests the agent hasn't read yet and hasn't answered: one per line, oldest first.
export function unseenRequests(log) {
  const states = exampleStates(log);
  const seen = new Set();
  return log.requests.filter(r => r.at > log.lastRequestSeen && states.get(r.id) === 'wanted' && !seen.has(r.id) && seen.add(r.id));
}
export function markRequestsSeen(file, log) {
  const last = log.requests.at(-1)?.at;
  if (last && last > log.lastRequestSeen) appendFileSync(file, JSON.stringify({ requests_seen: last }) + '\n');
}

// Puts `examples` on line `id`'s ask, keeping the rest of the ask. Other lines stay byte for byte.
export function setExamples(text, id, examples) {
  let found = false;
  const out = text.split('\n').map(line => {
    if (!line.trim()) return line;
    let e;
    try { e = JSON.parse(line); } catch { return line; }
    if (e?.id !== id) return line;
    found = true;
    if (!e.ask || typeof e.ask !== 'object') throw new Error(`${id} has no question (ask) yet: write it first with review.mjs ask`);
    const ask = { ...e.ask, examples };
    const problems = askProblems(ask);
    if (problems.length) throw new Error(problems.join('\n'));
    e.ask = ask;
    return JSON.stringify(e);
  });
  if (!found) throw new Error(`no ledger line ${id}`);
  return out.join('\n');
}
export const readAnswers = file => readAnswerLog(file).answers;

// The user pressed Submit: everything answered so far goes to the agent.
export function submitAnswers(file) {
  appendFileSync(file, JSON.stringify({ submit: new Date().toISOString() }) + '\n');
}
// The agent has read the answers up to this submit.
export function markSeen(file, submit) {
  if (submit) appendFileSync(file, JSON.stringify({ seen: submit }) + '\n');
}
// A submit the agent hasn't read yet.
export const unseenSubmit = log => !!log.lastSubmit && log.lastSubmit > log.lastSeen;

// The newest answer for each "kind:id".
export function latestAnswers(answers) {
  const m = new Map();
  for (const a of answers) m.set(`${a.kind}:${a.id}`, a);
  return m;
}

// Submitted answers not yet applied: the newest submitted per item, for items still in the queue. Once
// the agent applies an answer, the ledger line leaves the queue and its answer drops out here.
// drafts: true lists answers picked since the last submit instead.
export function pendingAnswers(entries, answers, { drafts = false } = {}) {
  answers = answers.filter(a => (drafts ? a.submitted === false : a.submitted !== false));
  const q = reviewQueue(entries);
  const open = new Set([
    ...q.reviews.map(e => `review:${e.id}`),
    ...q.judgements.map(e => `judgement:${e.id}`),
    ...q.readings.map(e => `reading:${e.id}`),
  ]);
  const order = new Map(entries.map((e, i) => [e.id, i]));
  return [...latestAnswers(answers).entries()]
    .filter(([k, a]) => open.has(k) && a.answer !== 'skip')
    .map(([, a]) => a)
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

// Checks an answer from the page. Returns the answer to store, or throws. A line with an `ask`
// takes `choice` (one of its choices, or the user's own words with `typed: true`) or `unsure`.
export function checkAnswer(a, entries) {
  if (!a || typeof a !== 'object') throw new Error('answer must be an object');
  if (!KINDS.includes(a.kind)) throw new Error(`kind must be one of: ${KINDS.join(', ')}`);
  const entry = entries.find(e => e.id === a.id);
  if (!entry) throw new Error(`no ledger line ${a.id}`);
  const allowed = entry.ask ? ['choice', 'unsure'] : ANSWERS[a.kind];
  if (![...allowed, 'skip'].includes(a.answer)) throw new Error(`answer for this ${a.kind} must be one of: ${allowed.join(', ')}`);
  if (a.answer === 'reading' && !(typeof a.reading === 'string' && a.reading.trim())) throw new Error('a reading needs the words read');
  if (a.answer === 'choice' && !(typeof a.choice === 'string' && a.choice.trim())) throw new Error('a choice needs the words chosen');
  const out = { id: a.id, kind: a.kind, answer: a.answer };
  if (a.answer === 'reading') out.reading = a.reading.trim();
  if (a.answer === 'choice') {
    out.choice = a.choice.trim();
    if (!(entry.ask.choices || []).includes(out.choice)) out.typed = true;
    out.question = entry.ask.question;
  }
  if (typeof a.note === 'string' && a.note.trim()) out.note = a.note.trim();
  if (a.adjust && typeof a.adjust === 'object') out.adjust = a.adjust;
  out.at = new Date().toISOString();
  return out;
}

export function addAnswer(file, answer) {
  appendFileSync(file, JSON.stringify(answer) + '\n');
}

// Short lines for the agent. One per answer.
export function formatAnswer(a) {
  const extra = [
    a.question ? `asked: ${JSON.stringify(a.question)}` : '',
    a.choice ? `${a.typed ? 'typed' : 'picked'}: ${JSON.stringify(a.choice)}` : '',
    a.reading ? `reading: ${JSON.stringify(a.reading)}` : '',
    a.note ? `note: ${JSON.stringify(a.note)}` : '',
  ].filter(Boolean).join('  ');
  return `${a.id}  ${a.kind}: ${a.answer}${extra ? '  ' + extra : ''}`;
}

// The book an image belongs to (its folder, as site/volume inside the archive when it is there), so
// image settings can carry across a book's pages.
export function bookOf(file, archive) {
  if (!file) return '';
  const dir = dirname(file);
  const rel = relative(archive, dir);
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.split(sep).join('/') : dir;
}

// Queue items for the page. Each item: kind, the ledger line's fields the page shows, and keys for
// its image and crop (served by key, so the page can only load files the ledger names). `files`
// maps each key to its path. `others` are the other ledger lines about the same person, for comparing.
// `examples` (exampleStates) says which lines the user asked handwriting examples for.
export function buildItems(entries, answers, paths, root, examples = new Map()) {
  const files = new Map();
  const keyFor = p => {
    if (!p) return null;
    const k = createHash('sha1').update(p).digest('hex').slice(0, 16);
    files.set(k, p);
    return k;
  };
  const latest = latestAnswers(answers);
  const index = archiveIndex(paths.archive);
  const view = e => {
    const image = localImage(e.image, paths, root, index);
    const crop = localCrop(e.crop, paths, root);
    return {
      id: e.id, person: e.person ?? '', source: e.source ?? '', verbatim: e.verbatim ?? '', status: e.status ?? '',
      proof: e.proof ?? '', skeptic: e.skeptic ?? '', question: e.question ?? '', page_type: e.page_type ?? '',
      date_logged: e.date_logged ?? '', reading_by: e.reading_by ?? '', on_tree: e.on_tree === true,
      box: parseBox(e.box), image: keyFor(image), crop: keyFor(crop), book: bookOf(image, paths.archive),
      imageField: e.image ?? '', crop_name: e.crop ?? '',
      ask: e.ask && typeof e.ask === 'object' ? {
        question: String(e.ask.question ?? ''), where: String(e.ask.where ?? ''), why: String(e.ask.why ?? ''),
        choices: Array.isArray(e.ask.choices) ? e.ask.choices.map(String) : [],
        box: parseBox(e.ask.box),
        lines: Array.isArray(e.ask.lines) ? e.ask.lines.map(l => ({ text: String(l?.text ?? ''), en: String(l?.en ?? ''), box: parseBox(l?.box) })) : [],
        // Handwriting examples for comparing letterforms: other words by the same hand.
        examples: Array.isArray(e.ask.examples) ? e.ask.examples.map(x => ({
          label: String(x?.label ?? ''), box: parseBox(x?.box), imageField: String(x?.image ?? ''),
          image: keyFor(localImage(x?.image, paths, root, index)),
        })) : [],
      } : null,
    };
  };
  const items = [];
  // Lines waiting without a complete question: the page only counts them.
  const missing = [];
  for (const { kind, entry: e } of queueItems(entries)) {
    const gaps = askGaps(kind, e);
    if (gaps.length) { missing.push({ kind, id: e.id, person: e.person ?? '', gaps }); continue; }
    const others = entries.filter(o => o.id !== e.id && o.person && o.person === e.person).map(view);
    items.push({ kind, ...view(e), answer: latest.get(`${kind}:${e.id}`) ?? null, others, examplesAsked: examples.get(e.id) ?? null });
  }
  return { items, files, missing };
}

// Everything waiting on the user that goes to the page, in queue order: { kind, entry }.
// A judgement call with no ask is asked in chat: the user needn't see the image to answer it.
export function queueItems(entries) {
  const q = reviewQueue(entries);
  return [['review', q.reviews], ['judgement', q.judgements.filter(e => e.ask)], ['reading', q.readings]]
    .flatMap(([kind, list]) => list.map(entry => ({ kind, entry })));
}

// What a question still lacks before the page shows it: every question needs where to look and the
// entry line by line, each line with its box; a reading also needs the box on the word.
// Returns a list of short gaps; empty when ready.
export function askGaps(kind, entry) {
  const ask = entry.ask;
  if (!ask || typeof ask !== 'object') return ['no question'];
  const gaps = [];
  if (!String(ask.where ?? '').trim()) gaps.push('where');
  const lines = Array.isArray(ask.lines) ? ask.lines : [];
  if (!lines.length) gaps.push('lines');
  else if (!lines.every(l => parseBox(l?.box))) gaps.push('line boxes');
  if (kind === 'reading' && !parseBox(ask.box)) gaps.push('word box');
  return gaps;
}

// Puts `ask` on ledger line `id` in the ledger's text and returns the new text. Other lines stay
// byte for byte. Throws when the line isn't there or the ask has problems (askProblems).
export function setAsk(text, id, ask) {
  const problems = askProblems(ask);
  if (problems.length) throw new Error(problems.join('\n'));
  let found = false;
  const out = text.split('\n').map(line => {
    if (!line.trim()) return line;
    let e;
    try { e = JSON.parse(line); } catch { return line; }
    if (e?.id !== id) return line;
    found = true;
    e.ask = ask;
    return JSON.stringify(e);
  });
  if (!found) throw new Error(`no ledger line ${id}`);
  return out.join('\n');
}

// Waiting lines whose question is missing or incomplete: the agent finishes them before the user reviews.
export function missingAsks(entries) {
  return queueItems(entries)
    .map(({ kind, entry }) => ({ kind, id: entry.id, person: entry.person ?? '', gaps: askGaps(kind, entry) }))
    .filter(m => m.gaps.length);
}

export function readSettings(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return { books: {}, presets: {} }; }
}

export function writeSettings(file, s) {
  const out = { books: s && typeof s.books === 'object' ? s.books : {}, presets: s && typeof s.presets === 'object' ? s.presets : {} };
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  return out;
}
