// GEDCOM -> tree JSON (format: skills/research-method/tree.md), for importing a tree made elsewhere.
// Reads people (name, sex, birth or baptism, death or burial, other life events, notes), families
// (partners, children, marriage) and sources cited on those. Everything else is skipped and counted in `skipped`.
// No Node imports, like tree.mjs.
import { splitName } from './tree.mjs';

// Person tags read into `events`. Tags in LABELS become type "other" with the label as text.
const TYPES = { RESI: 'residence', CENS: 'census', OCCU: 'occupation', IMMI: 'immigration', EMIG: 'emigration', NATU: 'naturalization', _MILT: 'military' };
const LABELS = {
  EDUC: 'Education', GRAD: 'Graduation', RELI: 'Religion', PROP: 'Property', RETI: 'Retirement', ADOP: 'Adoption',
  CONF: 'Confirmation', FCOM: 'First communion', ORDN: 'Ordination', BARM: 'Bar mitzvah', BASM: 'Bat mitzvah',
  CHRA: 'Adult christening', PROB: 'Probate', WILL: 'Will', CREM: 'Cremation', NATI: 'Nationality', TITL: 'Title', DSCR: 'Description',
};

const MONTHS = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
const FULL = { JANUARY: 1, FEBRUARY: 1, MARCH: 1, APRIL: 1, JUNE: 1, JULY: 1, AUGUST: 1, SEPTEMBER: 1, OCTOBER: 1, NOVEMBER: 1, DECEMBER: 1 };

// GEDCOM lines -> nested records: { tag, xref, value, children }.
export function parseGedcom(text) {
  const roots = [];
  const stack = [];
  for (const raw of String(text).replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
    const m = /^\s*(\d+)\s+(@[^@]+@\s+)?(\S+)(?: (.*))?$/.exec(raw);
    if (!m) continue;
    const level = +m[1];
    const node = { tag: m[3].toUpperCase(), xref: m[2] ? m[2].trim() : null, value: m[4] ?? '', children: [] };
    stack.length = level;
    const parent = stack[level - 1];
    if (node.tag === 'CONC' && parent) { parent.value += node.value; continue; }
    if (node.tag === 'CONT' && parent) { parent.value += '\n' + node.value; continue; }
    (parent ? parent.children : roots).push(node);
    stack[level] = node;
  }
  return roots;
}

// GEDCOM date -> tree date. Returns { date } when it converts exactly, { date, approx: true } when
// it had to be widened, or {} when it can't be read.
//   13 DEC 1815 -> 1815-12-13   ABT/EST/CAL 1815 -> ~1815   BEF 1820 -> <1820   AFT 1820 -> >1820
//   BET 1916 AND 1917 -> 1916/1917   BET 1920 AND 1929 -> 192?   other ranges -> ~ the first year (approx)
// Also reads the free-form dates some websites export: "17 August 1938", "July 21, 1672", "Abt. 1798",
// "circa 1627", "C 1724", "03Nov1924", "8/28/1926" (numeric only when one part is over 12: 3/10/2007 could
// be March or October).
export function treeDate(g) {
  const s = String(g || '').trim().toUpperCase()
    .replace(/(\d)([A-Z])/g, '$1 $2').replace(/([A-Z])(\d)/g, '$1 $2') // 03NOV1924 -> 03 NOV 1924
    .replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(ABOUT|CIRCA|CA|C|APPROX)\b/, 'ABT').replace(/^BEFORE\b/, 'BEF').replace(/^AFTER\b/, 'AFT')
    .replace(/\b(BETWEEN)\b/, 'BET');
  if (!s) return {};
  const mon = w => (w.length === 3 || w === 'SEPT' || FULL[w]) ? MONTHS[w.slice(0, 3)] ?? null : null;
  const exact = d => {
    let m;
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(d))) {
      const [a, b] = [+m[1], +m[2]];
      const [mo, day] = a === b || (b > 12 && a <= 12) ? [a, b] : a > 12 && b <= 12 ? [b, a] : [0, 0];
      return mo ? `${m[3]}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}` : null;
    }
    const w = d.split(' ');
    const y = w.pop();
    if (!/^\d{4}$/.test(y)) return null;
    if (!w.length) return y;
    let day, mo;
    if (w.length === 1) mo = mon(w[0]);
    else if (w.length === 2 && /^\d{1,2}$/.test(w[0])) { day = w[0]; mo = mon(w[1]); }
    else if (w.length === 2 && /^\d{1,2}$/.test(w[1])) { day = w[1]; mo = mon(w[0]); }
    if (!mo || (day && !(+day >= 1 && +day <= 31))) return null;
    return [y, mo, day && day.padStart(2, '0')].filter(Boolean).join('-');
  };
  let m;
  if ((m = /^(?:BET|FROM) (.+) (?:AND|TO) (.+)$/.exec(s))) {
    const a = exact(m[1]), b = exact(m[2]);
    if (!a || !b) return {};
    const ya = +a.slice(0, 4), yb = +b.slice(0, 4);
    if (a.length === 4 && b.length === 4 && yb === ya + 1) return { date: `${ya}/${yb}` };
    if (a.length === 4 && b.length === 4 && ya % 10 === 0 && yb === ya + 9) return { date: `${String(ya).slice(0, 3)}?` };
    return { date: `~${ya}`, approx: true };
  }
  const q = /^(ABT|EST|CAL|BEF|AFT) (.+)$/.exec(s);
  const d = exact(q ? q[2] : s);
  if (!d) return {};
  return { date: (q ? { ABT: '~', EST: '~', CAL: '~', BEF: '<', AFT: '>' }[q[1]] : '') + d };
}

const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';

// Returns { tree, warnings, skipped }. warnings: one line per date that couldn't convert exactly.
export function fromGedcom(text, { title } = {}) {
  const roots = parseGedcom(text);
  const warnings = [];
  const skipped = {};
  const get = (n, tag) => n.children.find(c => c.tag === tag);
  const all = (n, tag) => n.children.filter(c => c.tag === tag);

  const head = roots.find(r => r.tag === 'HEAD');
  const tree = { title: title || get(head || { children: [] }, 'FILE')?.value || 'Imported tree', places: {}, people: [], families: [], sources: [] };

  // Places: the first part of the GEDCOM place is the short name, unless two places share it.
  const fullByShort = new Map();
  const place = full => {
    full = full.replace(/\s*,\s*/g, ', ').replace(/(, )+$/, '').trim();
    if (!full) return undefined;
    let short = full.split(', ')[0];
    if (fullByShort.has(short) && fullByShort.get(short) !== full) short = full;
    fullByShort.set(short, full);
    tree.places[short] = full;
    return short;
  };

  // Ids are unique across people, families and sources (tree.md).
  const used = new Set();
  const uniq = base => {
    let id = base, n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    return id;
  };

  const sourceIds = new Map();
  for (const r of roots.filter(r => r.tag === 'SOUR' && r.xref)) {
    const t = (get(r, 'TITL')?.value || get(r, 'ABBR')?.value || r.xref).replace(/\s+/g, ' ').trim();
    const url = (get(r, 'WWW')?.value || '').trim();
    const id = uniq(slug(t).slice(0, 40));
    sourceIds.set(r.xref, id);
    tree.sources.push({ id, title: t, ...(url ? { url } : {}), cites: [] });
  }
  const sourceById = new Map(tree.sources.map(s => [s.id, s]));

  const personIds = new Map();
  const notes = new Map(roots.filter(r => r.tag === 'NOTE' && r.xref).map(r => [r.xref, r.value]));

  const indis = roots.filter(r => r.tag === 'INDI' && r.xref);
  for (const r of indis) {
    const nm = get(r, 'NAME');
    const raw = (nm?.value || '').trim();
    const tidy = s => String(s ?? '').replace(/\s+/g, ' ').trim();
    const surname = tidy(get(nm || { children: [] }, 'SURN')?.value ?? (/\/([^/]*)\//.exec(raw) || [])[1]);
    const given = tidy(get(nm || { children: [] }, 'GIVN')?.value ?? raw.replace(/\/[^/]*\//, ''));
    const nick = tidy(get(nm || { children: [] }, 'NICK')?.value);
    const name = [given, nick && `“${nick}”`, surname].filter(Boolean).join(' ') || 'Unknown';
    const pick = (...tags) => tags.map(t => get(r, t)).find(Boolean);
    const born = pick('BIRT', 'CHR', 'BAPM'), died = pick('DEAT', 'BURI');
    const birthYear = born && /\d{4}/.exec(get(born, 'DATE')?.value || '')?.[0];
    const id = uniq(slug(given.split(' ')[0] || surname || 'person') + (birthYear ? `-${birthYear}` : surname ? `-${slug(surname)}` : ''));
    personIds.set(r.xref, id);
    const p = { id, name };
    // Keep given and surname when the tree's own name split would get them wrong (e.g. "Mary Ann Van Dyke").
    const sp = splitName(name);
    if (sp.given !== given || sp.surname !== surname) Object.assign(p, { given, surname });
    const sex = { M: 'm', F: 'f' }[(get(r, 'SEX')?.value || '').trim().toUpperCase()];
    if (sex) p.sex = sex;
    for (const [key, ev] of [['birth', born], ['death', died]]) {
      if (!ev) continue;
      const e = event(ev, `${name}, ${key}`);
      if (e) p[key] = e;
      if (key === 'death' && !e) p.living = false; // "1 DEAT Y": dead, no details
      for (const s of all(ev, 'SOUR')) cite(s, id, key);
    }
    for (const s of all(r, 'SOUR')) cite(s, id);
    const events = [], cited = [];
    for (const c of r.children) {
      if (['NAME', 'SEX', 'BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'FAMC', 'FAMS', 'SOUR'].includes(c.tag)) continue;
      if (c.tag === 'NOTE') { const t = noteText(c); if (t) p.note = p.note ? `${p.note}\n\n${t}` : t; continue; }
      const e = lifeEvent(c, `${name}, ${c.tag}`);
      if (!e) { skipped[c.tag] = (skipped[c.tag] || 0) + 1; continue; }
      events.push(e);
      for (const s of all(c, 'SOUR')) cited.push([s, e]);
    }
    if (events.length) p.events = events;
    // A source cited on an event points at it by type, plus the date when the person has several of that type.
    // When that can't pick it out (same type, same or no date), the source goes on the person.
    for (const [s, e] of cited) {
      const same = events.filter(x => x.type === e.type);
      if (same.length === 1) cite(s, id, e.type);
      else if (e.date && same.filter(x => x.date === e.date).length === 1) cite(s, id, e.type, e.date);
      else cite(s, id);
    }
    tree.people.push(p);
  }

  // A person's other life event, or null when the tag isn't one we read.
  function lifeEvent(c, where) {
    let type = TYPES[c.tag], text;
    const typ = (get(c, 'TYPE')?.value || '').replace(/\s+/g, ' ').trim();
    const val = c.value.replace(/\s+/g, ' ').trim();
    const extra = [get(c, 'ADDR')?.value, ...all(c, 'NOTE').map(noteText)].map(s => String(s || '').trim()).filter(Boolean);
    if (c.tag === 'EVEN') {
      type = /milit|draft|service|war\b/i.test(typ) ? 'military' : 'other';
      text = type === 'other' ? [[typ || 'Event', val].filter(Boolean).join(': '), ...extra].join('; ') : [/^military$/i.test(typ) ? '' : typ, val, ...extra].filter(Boolean).join('; ');
    } else if (LABELS[c.tag]) {
      type = 'other';
      text = [[LABELS[c.tag], val].filter(Boolean).join(': '), ...extra].join('; ');
    } else if (type === 'occupation') {
      text = val || typ;
      if (!text) return null;
    } else if (type) {
      text = [val, ...extra].filter(Boolean).join('; ');
    } else return null;
    const e = { type, ...(event(c, where) || {}) };
    if (text) e.text = text;
    return e;
  }
  function noteText(n) {
    const v = n.value.trim();
    return (/^@[^@]+@$/.test(v) ? notes.get(v) || '' : n.value).trim();
  }

  function event(ev, where) {
    const out = {};
    const d = get(ev, 'DATE')?.value;
    if (d && !/^\s*unknown\s*$/i.test(d)) {
      const t = treeDate(d);
      if (t.date) out.date = t.date;
      if (!t.date || t.approx) { out.gedcom = d.trim(); warnings.push(`${where}: "${d.trim()}" ${t.date ? `became ${t.date}` : "can't be read; kept as gedcom"}`); }
    }
    const pl = get(ev, 'PLAC')?.value;
    if (pl && place(pl)) out.place = place(pl);
    return Object.keys(out).length ? out : null;
  }
  function cite(node, person, ev, date) {
    const s = sourceById.get(sourceIds.get(node.value.trim()));
    if (!s) return;
    if (!s.cites.some(c => c.person === person && c.event === ev && c.date === date)) s.cites.push(ev ? { person, event: ev, ...(date ? { date } : {}) } : { person });
  }

  const childOf = new Set();
  for (const r of roots.filter(r => r.tag === 'FAM' && r.xref)) {
    const partners = ['HUSB', 'WIFE'].map(t => personIds.get(get(r, t)?.value.trim())).filter(Boolean);
    const children = [];
    for (const c of all(r, 'CHIL')) {
      const id = personIds.get(c.value.trim());
      if (!id) continue;
      if (childOf.has(id)) { warnings.push(`${id}: a child in two families; kept only the first`); continue; }
      childOf.add(id);
      children.push(id);
    }
    if (!partners.length) { if (children.length) skipped['FAM without partners'] = (skipped['FAM without partners'] || 0) + 1; continue; }
    const f = { id: uniq(partners.map(id => id.replace(/-\d{4}$/, '')).join('-')), partners };
    if (children.length) f.children = children;
    const marr = get(r, 'MARR');
    if (marr) { const e = event(marr, `${f.id}, marriage`); if (e) f.marriage = e; }
    tree.families.push(f);
  }

  if (!Object.keys(tree.places).length) delete tree.places;
  tree.sources = tree.sources.filter(s => s.cites.length);
  return { tree, warnings, skipped };
}
