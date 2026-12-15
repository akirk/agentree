// WikiTree: a free, shared world tree with cited sources. Search adapter: profiles are leads, not proof.
// Doc: skills/research-method/wikitree.md
import * as polite from './polite.mjs';

export const API = 'https://api.wikitree.com/api.php';
export const SITE = 'wikitree';
const APP_ID = 'agentree';
const BLOCK_MINUTES = 30;
const FIELDS = 'Id,Name,FirstName,MiddleName,LastNameAtBirth,LastNameCurrent,Gender,BirthDate,DeathDate,BirthLocation,DeathLocation,Father,Mother';

export const client = ({ fetch } = {}) => polite.client({ fetch, keyOf: () => SITE, name: () => 'WikiTree', blockMinutes: BLOCK_MINUTES });
export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, BLOCK_MINUTES, 'WikiTree');

const url = params => `${API}?${new URLSearchParams({ ...params, appId: APP_ID })}`;

// A WikiTree id: Surname-123 (letters, spaces as _, then a number), or a profile link.
export function wikiId(s) {
  const t = String(s ?? '').trim();
  const m = /(?:wikitree\.com\/wiki\/)?([^/\s?#]+-\d+)(?:[?#].*)?$/.exec(t);
  if (!m) throw new Error(`Not a WikiTree id: ${s}. Give one like Rossi-123`);
  return decodeURIComponent(m[1]);
}

export function searchUrl(o) {
  if (!o.last) throw new Error('Give a last name to search for');
  const count = Math.min(Number(o.count ?? 20), 100);
  const page = Number(o.page ?? 1);
  if (!(count >= 1) || !(page >= 1)) throw new Error('--count and --page take numbers from 1');
  for (const k of ['born', 'died']) if (o[k] && !/^\d{3,4}$/.test(o[k])) throw new Error(`--${k} takes a year (got ${o[k]})`);
  const p = { action: 'searchPerson', LastName: o.last, limit: String(count), start: String((page - 1) * count), fields: FIELDS };
  if (o.first) p.FirstName = o.first;
  if (o.born) p.BirthDate = o.born;
  if (o.died) p.DeathDate = o.died;
  if (o.place) p.BirthLocation = o.place;
  return url(p);
}

export const relativesUrl = id => url({ action: 'getRelatives', keys: wikiId(id), getParents: '1', getSpouses: '1', getChildren: '1', getSiblings: '1', fields: FIELDS });
export const bioUrl = id => url({ action: 'getProfile', key: wikiId(id), fields: 'Name,Bio', bioFormat: 'text' });
export const ancestorsUrl = (id, depth) => url({ action: 'getPeople', keys: wikiId(id), ancestors: String(depth), fields: FIELDS });

// "1799-00-00" -> "1799"; "0000-00-00" -> "".
export const day = d => String(d ?? '').replace(/^0000-00-00$/, '').replace(/-00-00$/, '').replace(/-00$/, '');

export function line(p) {
  if (!p) return '';
  const name = [p.FirstName, p.MiddleName, p.LastNameAtBirth].filter(Boolean).join(' ');
  const married = p.LastNameCurrent && p.LastNameCurrent !== p.LastNameAtBirth ? ` (later ${p.LastNameCurrent})` : '';
  const b = [day(p.BirthDate), p.BirthLocation].filter(Boolean).join(', ');
  const d = [day(p.DeathDate), p.DeathLocation].filter(Boolean).join(', ');
  return `${p.Name}  ${name}${married}${b ? `  b. ${b}` : ''}${d ? `  d. ${d}` : ''}`;
}

// The search answer -> { total, people }
export function matches(j) {
  const r = [j].flat()[0] ?? {};
  if (r.status && r.status !== 0) throw new Error(`WikiTree: ${r.status}`);
  return { total: r.total ?? (r.matches ?? []).length, people: r.matches ?? [] };
}

// getRelatives answer -> the person with Parents, Spouses, Children, Siblings as lists.
export function relatives(j) {
  const item = [j].flat()[0]?.items?.[0];
  const p = item?.person;
  if (!p) throw new Error('WikiTree: no such profile, or it is private');
  const list = o => Object.values(o ?? {});
  return { person: p, parents: list(p.Parents), spouses: list(p.Spouses), children: list(p.Children), siblings: list(p.Siblings) };
}

// Biography wiki text -> { text, sources }. Drops categories and templates; numbers the <ref> sources.
export function bio(j) {
  const raw = [j].flat()[0]?.profile?.bio ?? '';
  const sources = [];
  let text = raw
    .replace(/<!--[\s\S]*?-->\n?/g, '')
    .replace(/<ref\b[^>]*\/>/gi, '')
    .replace(/<ref\b[^>]*>([\s\S]*?)<\/ref>/gi, (_, s) => { sources.push(s.replace(/<br\s*\/?>/gi, '; ').replace(/'{2,3}/g, '').replace(/\s+/g, ' ').trim()); return `[${sources.length}]`; })
    .replace(/\[\[Category:[^\]]*\]\]\n?/gi, '')
    .replace(/\{\{[^}]*\}\}\n?/g, '')
    .replace(/<references\s*\/>/gi, '')
    .replace(/'''?/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  // Sources written as a list under "== Sources ==" (no <ref>) stay in the text.
  text = text.replace(/\n== Sources ==\s*$/i, '');
  return { text, sources };
}

// getPeople answer -> ancestors in Ahnentafel order: [{ n, gen, person }] (1 = the person, 2 father, 3 mother, ...)
export function ancestors(j, id) {
  const r = [j].flat()[0] ?? {};
  const people = r.people ?? {};
  const startId = Object.values(r.resultByKey ?? {})[0]?.Id;
  const start = people[startId] ?? Object.values(people).find(p => p.Name === id);
  if (!start) throw new Error('WikiTree: no such profile, or it is private');
  const out = [];
  const walk = (p, n, gen) => {
    if (!p) return;
    out.push({ n, gen, person: p });
    walk(people[p.Father], 2 * n, gen + 1);
    walk(people[p.Mother], 2 * n + 1, gen + 1);
  };
  walk(start, 1, 0);
  return out.sort((a, b) => a.n - b.n);
}
