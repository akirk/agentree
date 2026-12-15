// Name index: every entry readers have read, one JSON line per entry, in *.jsonl files in one folder.
// Format: skills/research-method/name-index.md
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const REQUIRED = ['src', 'img', 'people'];

// Folds spelling noise so variants compare equal: case, accents, j/y -> i, doubled letters.
// Apostrophes, "[?]", "?" and "." are dropped; other punctuation splits words.
// "Bajardo" == "Baiardo" == "BAYARDO"; "Ferrara" == "Ferara"; "D'Amico" == "damico";
// "Ferrara?/Bajardo?" -> "ferara baiardo".
export function fold(s) {
  return String(s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[jy]/g, 'i')
    .replace(/['’`?[\].]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// A test for one folded word of a name, from a --given value: the word starts with the value ("Gius" finds
// Giuseppe), or, when the value is a whole name in one of the project's `givenNames` groups (agentree.json),
// is another form in that group. Other forms match whole words only, so "Anne" doesn't find Annunziata.
export function givenMatch(given, groups = []) {
  const g = fold(given);
  const forms = new Set(groups.filter(grp => grp.some(w => fold(w) === g)).flatMap(grp => grp.map(fold)));
  return w => w.startsWith(g) || forms.has(w);
}

// The config entry for a surname, matched on its name or any variant; or null.
export function surnameEntry(surname, surnames = []) {
  const f = fold(surname);
  return surnames.find(s => [s.name, ...(s.variants ?? [])].some(v => fold(v) === f)) ?? null;
}

// All spellings for a surname: itself plus config variants.
export function spellings(surname, surnames = []) {
  const entry = surnameEntry(surname, surnames);
  return entry ? [entry.name, ...(entry.variants ?? [])] : [surname];
}

// True when any word run in `name` matches one of the folded spellings (whole words).
function nameHas(name, folded) {
  const words = ` ${fold(name)} `;
  return folded.some(v => words.includes(` ${v} `));
}

// Parses one folder. Returns { entries: [{file, line, e}], errors }.
export function readIndex(dir) {
  const entries = [];
  const errors = [];
  if (!existsSync(dir)) return { entries, errors };
  for (const file of readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort()) {
    readFileSync(join(dir, file), 'utf8').split('\n').forEach((text, i) => {
      if (!text.trim()) return;
      const where = `${file}:${i + 1}`;
      let e;
      try { e = JSON.parse(text); } catch (err) { errors.push(`${where}: not valid JSON`); return; }
      if (e === null || typeof e !== 'object' || Array.isArray(e)) { errors.push(`${where}: must be a JSON object`); return; }
      const bad = REQUIRED.filter(k => !(k in e)).map(k => `${where}: missing "${k}"`);
      if ('people' in e && !(Array.isArray(e.people) && e.people.every(p => Array.isArray(p) && typeof p[0] === 'string'))) {
        bad.push(`${where}: "people" must be a list of ["name", "role"]`);
      }
      if (bad.length) errors.push(...bad);
      else entries.push({ file, line: i + 1, e });
    });
  }
  return { entries, errors };
}

// The year an entry's date starts with, or null.
const yearOf = e => { const m = /^(\d{4})/.exec(String(e.date ?? '')); return m ? Number(m[1]) : null; };

function typeYearOk(e, { type, from, to }) {
  if (type && fold(e.type ?? '') !== fold(type)) return false;
  const y = yearOf(e);
  return !(y !== null && ((from && y < from) || (to && y > to)));
}

// Entries where someone's name contains one of the spellings.
// opts: given (first name, also folded), givenNames (groups of forms of one name), role, type, from, to (years; entries with no year are kept).
export function search(entries, spellingList, { given, givenNames, role, type, from, to } = {}) {
  const folded = spellingList.map(fold).filter(Boolean);
  const g = given ? givenMatch(given, givenNames) : null;
  return entries.filter(({ e }) => {
    if (!Array.isArray(e.people) || !typeYearOk(e, { type, from, to })) return false;
    return e.people.some(([name, r]) =>
      nameHas(name, folded) &&
      (!role || fold(r ?? '').startsWith(fold(role))) &&
      (!g || fold(name).split(' ').some(g)));
  });
}

// Entries not found by search() whose note names one of the spellings (finds that never made it
// into "people", but also notes like "no Rossi"). opts: type, from, to, as in search().
export function searchNotes(entries, spellingList, found = [], opts = {}) {
  const folded = spellingList.map(fold).filter(Boolean);
  const skip = new Set(found);
  return entries.filter(h => !skip.has(h) && typeof h.e.note === 'string' &&
    typeYearOk(h.e, opts) && nameHas(h.e.note, folded));
}

// One short line per entry for the terminal.
export function formatHit({ file, line, e }, max = 220, withNote = false) {
  let people = e.people.map(([n, r]) => (r ? `${n} (${r})` : n)).join('; ');
  if (withNote) people = `note: ${e.note} || ${people}`;
  const head = [e.date || '?', e.type || '?', `${e.src} img ${e.img}${e.side ? ` ${e.side}` : ''}${e.entry ? ` ${e.entry}` : ''}`].join(' | ');
  const s = `${file}:${line} | ${head} | ${people}`;
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
