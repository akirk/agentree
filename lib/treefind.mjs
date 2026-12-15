// Finds people already on the tree, so a "new" person from a record is checked against it first.
// Format of the tree: skills/research-method/tree.md.
import { fold, givenMatch } from './names.mjs';
import { splitName } from './tree.mjs';

const yearOf = s => { const m = /\d{4}/.exec(s || ''); return m ? +m[0] : null; };
const LIFESPAN = 90;

function names(p) {
  const s = splitName(p.name);
  return { given: p.given ?? s.given, surname: p.surname ?? s.surname, nick: s.nick };
}

const hasWord = (text, folded) => folded.some(v => ` ${fold(text)} `.includes(` ${v} `));

// People whose surname is one of the spellings, and people married to one ("by marriage").
// opts: given (start of any given name or nickname), givenNames (groups of forms of one name), from, to (years: the person's likely life must overlap them;
// people nothing on the tree dates are kept, last, marked undated). Returns [{ person, byMarriage, undated }].
export function findPeople(tree, spellingList, { given, givenNames, from, to } = {}) {
  const folded = spellingList.map(fold).filter(Boolean);
  const g = given ? givenMatch(given, givenNames) : null;
  const people = tree.people || [];
  const byId = new Map(people.map(p => [p.id, p]));
  const own = new Set(people.filter(p => hasWord(names(p).surname, folded)).map(p => p.id));
  const married = new Set();
  for (const f of tree.families || []) {
    const ps = f.partners || [];
    for (const a of ps) for (const b of ps) if (a !== b && own.has(b) && !own.has(a) && byId.has(a)) married.add(a);
  }
  const givenOk = p => {
    if (!g) return true;
    const { given: gv, nick } = names(p);
    return fold(`${gv} ${nick || ''}`).split(' ').some(g);
  };
  const fams = tree.families || [];
  // The years the person could have been alive: from birth/death, else their own marriages and events,
  // else their parents' marriage. null when nothing on the tree dates them.
  const span = p => {
    let b = yearOf(p.birth?.date), d = yearOf(p.death?.date);
    if (b !== null || d !== null) return [b ?? d - LIFESPAN, d ?? b + LIFESPAN];
    const ys = [
      ...fams.filter(f => (f.partners || []).includes(p.id)).map(f => yearOf(f.marriage?.date)),
      ...(p.events || []).map(e => yearOf(e.date)),
    ].filter(y => y !== null);
    if (ys.length) return [Math.min(...ys) - 50, Math.max(...ys) + 60];
    const m = yearOf(fams.find(f => (f.children || []).includes(p.id))?.marriage?.date);
    return m === null ? null : [m, m + 25 + LIFESPAN];
  };
  const dated = [], undated = [];
  for (const [ids, byMarriage] of [[own, false], [married, true]]) {
    for (const id of ids) {
      const p = byId.get(id);
      if (!givenOk(p)) continue;
      if (!from && !to) { dated.push({ person: p, byMarriage }); continue; }
      const s = span(p);
      if (!s) undated.push({ person: p, byMarriage, undated: true });
      else if (!((from && s[1] < from) || (to && s[0] > to))) dated.push({ person: p, byMarriage });
    }
  }
  return [...dated, ...undated];
}

// One short line per person: id, name, birth, death, parents, spouses.
export function formatPerson(tree, { person: p, byMarriage, undated }) {
  const byId = new Map((tree.people || []).map(x => [x.id, x]));
  const nameOf = id => byId.get(id)?.name ?? id;
  const ev = (label, e) => (e && (e.date || e.place) ? `${label} ${[e.date, e.place].filter(Boolean).join(' ')}` : null);
  const fams = tree.families || [];
  const parents = fams.find(f => (f.children || []).includes(p.id));
  const spouses = fams.filter(f => (f.partners || []).includes(p.id)).map(f => {
    const other = (f.partners || []).filter(x => x !== p.id);
    if (!other.length) return null;
    const m = f.marriage?.date ? ` (m. ${f.marriage.date})` : '';
    return other.map(nameOf).join(', ') + m;
  }).filter(Boolean);
  return [
    p.id, p.name + (byMarriage ? ' (by marriage)' : '') + (undated ? ' (no dates on the tree)' : ''),
    ev('b.', p.birth), ev('d.', p.death),
    parents && (parents.partners || []).length ? `parents ${parents.partners.map(nameOf).join(' × ')}` : null,
    spouses.length ? `sp. ${spouses.join('; ')}` : null,
  ].filter(Boolean).join(' | ');
}
