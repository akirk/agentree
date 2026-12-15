// The family tree as neutral JSON, its checker, and a GEDCOM 5.5.1 writer.
// Format: skills/research-method/tree.md. No Node imports, so a web page can use it too.

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const EVENTS = ['birth', 'death', 'burial'];
// Other life events on a person (`events`), and their GEDCOM tags. military and other are written as EVEN with a TYPE.
export const EVENT_TAGS = { residence: 'RESI', census: 'CENS', occupation: 'OCCU', immigration: 'IMMI', emigration: 'EMIG', naturalization: 'NATU', military: 'EVEN', other: 'EVEN' };
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// The person's event a source cite points at: birth/death, or the one event of that type (matching `date` if given).
// Returns the event, or null with the reason.
export function citedEvent(p, c) {
  if (EVENTS.includes(c.event)) return { ev: p[c.event] };
  if (!(c.event in EVENT_TAGS)) return { why: `event must be ${EVENTS.join(', ')} or an event type (${Object.keys(EVENT_TAGS).join(', ')})` };
  const m = (p.events || []).filter(e => e && e.type === c.event && (c.date === undefined || e.date === c.date));
  if (m.length === 1) return { ev: m[0] };
  return { why: m.length ? `${p.id} has ${m.length} ${c.event} events${c.date ? ` dated ${c.date}` : ''}: add the date` : `${p.id} has no ${c.event} event${c.date ? ` dated ${c.date}` : ''}` };
}

// Tree date -> GEDCOM date, or null if it can't be read.
//   1815-12-13 -> 13 DEC 1815   1815-12 -> DEC 1815   1815 -> 1815
//   ~1815 -> ABT 1815   1916/1917 -> BET 1916 AND 1917   192? -> BET 1920 AND 1929
//   <1820 -> BEF 1820   >1820 -> AFT 1820
export function gedDate(s) {
  if (typeof s !== 'string') return null;
  s = s.trim();
  let m;
  if ((m = /^(\d{4})\/(\d{4})$/.exec(s))) return +m[1] < +m[2] ? `BET ${m[1]} AND ${m[2]}` : null;
  if ((m = /^(\d{1,3})(\?{1,3})$/.exec(s)) && m[1].length + m[2].length === 4) {
    return `BET ${m[1]}${'0'.repeat(m[2].length)} AND ${m[1]}${'9'.repeat(m[2].length)}`;
  }
  const q = { '~': 'ABT ', '<': 'BEF ', '>': 'AFT ' }[s[0]] || '';
  if (q) s = s.slice(1);
  if (!(m = /^(\d{4})(?:-(\d\d)(?:-(\d\d))?)?$/.exec(s))) return null;
  const [, y, mo, d] = m;
  if (mo && !(+mo >= 1 && +mo <= 12)) return null;
  if (d && !(+d >= 1 && +d <= 31)) return null;
  return q + [d && String(+d), mo && MONTHS[mo - 1], y].filter(Boolean).join(' ');
}

const yearOf = s => { const m = /\d{4}/.exec(s || ''); return m ? +m[0] : null; };

// "Giuseppe “Peppe” Rossi (II)" -> given "Giuseppe", surname "Rossi", nick "Peppe".
// The surname is the project's known surname the name ends with (surnames from agentree.json, any spelling),
// longest first, so "Anna Della Rocca" -> "Della Rocca" when that is listed. Otherwise it is the last word.
// A particle before it joins the surname ("Anna di Stefano" -> "di Stefano").
const PARTICLES = /^(di|de|d'|da|del|della|lo|la|li|van|von|der|du|le)$/i;
const foldWord = w => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function splitName(full, surnames = []) {
  const nick = (/[“"]([^”"]+)[”"]/.exec(full) || [])[1];
  const words = String(full).replace(/[“"][^”"]*[”"]/g, '').replace(/\([^)]*\)/g, '').replace(/\*/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { given: words[0] || '', surname: '', nick };
  const tail = words.map(foldWord).join(' ');
  let n = 1;
  for (const s of surnames) for (const v of [s.name, ...(s.variants || [])]) {
    const k = String(v || '').trim().split(/\s+/).filter(Boolean).map(foldWord);
    if (k.length > n && k.length < words.length && (' ' + tail).endsWith(' ' + k.join(' '))) n = k.length;
  }
  let i = words.length - n;
  if (i > 1 && PARTICLES.test(words[i - 1])) i--;
  return { given: words.slice(0, i).join(' '), surname: words.slice(i).join(' '), nick };
}

// Returns a list of problems (empty when the tree is good).
export function checkTree(t) {
  const errors = [];
  if (!isObj(t)) return ['top level must be an object'];
  for (const k of ['people', 'families', 'sources']) {
    if (t[k] !== undefined && !Array.isArray(t[k])) errors.push(`${k} must be a list`);
  }
  if (t.places !== undefined && !isObj(t.places)) errors.push('places must be an object');
  if (errors.length) return errors;
  const people = t.people || [], families = t.families || [], sources = t.sources || [];

  const ids = new Map();
  const seen = (id, where) => {
    if (typeof id !== 'string' || !id) { errors.push(`${where}: id must be a non-empty string`); return; }
    if (ids.has(id)) errors.push(`${where}: id "${id}" also used by ${ids.get(id)}`);
    else ids.set(id, where);
  };
  const person = new Set();
  const byPerson = new Map();
  const event = (e, where) => {
    if (e === undefined) return;
    if (!isObj(e)) { errors.push(`${where} must be an object with date and/or place`); return; }
    if (e.date !== undefined && !gedDate(e.date)) errors.push(`${where}.date "${e.date}" can't be read (use YYYY-MM-DD, YYYY-MM, YYYY, ~, <, >, YYYY/YYYY, 19??)`);
    if (e.place !== undefined && (typeof e.place !== 'string' || !e.place)) errors.push(`${where}.place must be a non-empty string`);
    else if (e.place && t.places && !(e.place in t.places)) errors.push(`${where}.place "${e.place}" has no full name in places`);
  };

  people.forEach((p, i) => {
    const w = `people[${i}]${p && p.id ? ` (${p.id})` : ''}`;
    if (!isObj(p)) { errors.push(`${w} must be an object`); return; }
    seen(p.id, w);
    person.add(p.id);
    if (typeof p.name !== 'string' || !p.name.trim()) errors.push(`${w}: name must be a non-empty string`);
    if (p.sex !== undefined && !['m', 'f', 'u'].includes(p.sex)) errors.push(`${w}: sex must be m, f or u`);
    if (p.living !== undefined && typeof p.living !== 'boolean') errors.push(`${w}: living must be true or false`);
    for (const k of EVENTS) event(p[k], `${w}.${k}`);
    if (p.note !== undefined && typeof p.note !== 'string') errors.push(`${w}: note must be a string`);
    if (p.events !== undefined && !Array.isArray(p.events)) errors.push(`${w}: events must be a list`);
    else (p.events || []).forEach((e, j) => {
      const we = `${w}.events[${j}]`;
      if (!isObj(e)) { errors.push(`${we} must be an object`); return; }
      if (!(e.type in EVENT_TAGS)) errors.push(`${we}: type must be one of ${Object.keys(EVENT_TAGS).join(', ')}`);
      if (e.text !== undefined && (typeof e.text !== 'string' || !e.text.trim())) errors.push(`${we}: text must be a non-empty string`);
      else if ((e.type === 'occupation' || e.type === 'other') && !e.text) errors.push(`${we}: ${e.type} needs text`);
      const { type, text, ...rest } = e;
      event(rest, we);
    });
    if (!byPerson.has(p.id)) byPerson.set(p.id, p);
  });

  const childIn = new Map();
  const family = new Set();
  families.forEach((f, i) => {
    const w = `families[${i}]${f && f.id ? ` (${f.id})` : ''}`;
    if (!isObj(f)) { errors.push(`${w} must be an object`); return; }
    seen(f.id, w);
    family.add(f.id);
    if (!Array.isArray(f.partners) || f.partners.length < 1 || f.partners.length > 2) errors.push(`${w}: partners must list 1 or 2 people`);
    else f.partners.forEach(id => { if (!person.has(id)) errors.push(`${w}: partner "${id}" is not a person`); });
    if (f.children !== undefined && !Array.isArray(f.children)) errors.push(`${w}: children must be a list`);
    else (f.children || []).forEach(id => {
      if (!person.has(id)) errors.push(`${w}: child "${id}" is not a person`);
      else if (childIn.has(id)) errors.push(`${w}: child "${id}" is already a child in ${childIn.get(id)}`);
      else childIn.set(id, f.id);
      if (Array.isArray(f.partners) && f.partners.includes(id)) errors.push(`${w}: "${id}" is both partner and child`);
    });
    if (f.unmarried !== undefined && typeof f.unmarried !== 'boolean') errors.push(`${w}: unmarried must be true or false`);
    event(f.marriage, `${w}.marriage`);
  });

  sources.forEach((s, i) => {
    const w = `sources[${i}]${s && s.id ? ` (${s.id})` : ''}`;
    if (!isObj(s)) { errors.push(`${w} must be an object`); return; }
    seen(s.id, w);
    if (typeof s.title !== 'string' || !s.title.trim()) errors.push(`${w}: title must be a non-empty string`);
    if (s.url !== undefined && typeof s.url !== 'string') errors.push(`${w}: url must be a string`);
    for (const k of ['page', 'text']) if (s[k] !== undefined && (typeof s[k] !== 'string' || !s[k].trim())) errors.push(`${w}: ${k} must be a non-empty string`);
    if (s.date !== undefined && !gedDate(s.date)) errors.push(`${w}.date "${s.date}" can't be read`);
    if (s.ledger !== undefined && !(Array.isArray(s.ledger) && s.ledger.length && s.ledger.every(id => typeof id === 'string' && id))) errors.push(`${w}: ledger must be a list of ledger ids`);
    if (!Array.isArray(s.cites)) { errors.push(`${w}: cites must be a list`); return; }
    s.cites.forEach((c, j) => {
      if (isObj(c) && c.family !== undefined) {
        if (!family.has(c.family)) errors.push(`${w}.cites[${j}]: family must be a family's id`);
        else if (c.person !== undefined || (c.event ?? 'marriage') !== 'marriage' || c.date !== undefined) errors.push(`${w}.cites[${j}]: a family cite takes only event "marriage"`);
      } else if (!isObj(c) || !person.has(c.person)) errors.push(`${w}.cites[${j}]: person must be a person's id`);
      else if (c.date !== undefined && (c.event === undefined || EVENTS.includes(c.event))) errors.push(`${w}.cites[${j}]: date is only for picking one of the person's events`);
      else if (c.event !== undefined && !EVENTS.includes(c.event)) {
        const { why } = citedEvent(byPerson.get(c.person), c);
        if (why) errors.push(`${w}.cites[${j}]: ${why}`);
      }
    });
  });
  return errors;
}

// The tree against the ledger (entries from checkLedger). Every ledger id a source lists must be a confirmed
// line with on_tree true, and every on_tree line must be listed by a source. Skipped (linked: false) until
// some source lists ledger ids, so trees made before this field keep passing.
// Returns { linked, errors, unlinked }: unlinked = ids of sources that list no ledger ids.
export function checkLedgerLinks(t, entries) {
  const sources = (t && t.sources) || [];
  if (!sources.some(s => s && Array.isArray(s.ledger))) return { linked: false, errors: [], unlinked: [] };
  const byId = new Map(entries.map(e => [e.id, e]));
  const listed = new Set();
  const errors = [];
  for (const s of sources) {
    for (const id of s.ledger || []) {
      listed.add(id);
      const e = byId.get(id);
      const status = String(e?.status ?? '').trim().split(/[\s(;,:]/)[0].toLowerCase();
      if (!e) errors.push(`source ${s.id}: ledger ${id} is not in the ledger`);
      else if (status !== 'confirmed') errors.push(`source ${s.id}: ledger ${id} has status ${status || 'missing'}; only confirmed finds go on the tree`);
      else if (e.on_tree !== true) errors.push(`source ${s.id}: ledger ${id} has on_tree false; set it to true`);
    }
  }
  for (const e of entries) if (e.on_tree === true && !listed.has(e.id)) errors.push(`ledger ${e.id} has on_tree true, but no tree source lists it`);
  return { linked: true, errors, unlinked: sources.filter(s => !Array.isArray(s.ledger)).map(s => s.id) };
}

// Who may still be living: no death, and born within `years` years of `now`. Someone with no birth
// year borrows an estimate from a partner, a child (-25) or a parent (+25); anyone still without one
// counts as living, to be safe. A person's own `living` field overrides this.
export function livingIds(t, now = new Date(), years = 100) {
  const people = t.people || [], families = t.families || [];
  const cutoff = now.getFullYear() - years, est = new Map();
  for (const p of people) { const y = yearOf(p.birth && p.birth.date); if (y) est.set(p.id, y); }
  for (let pass = 0; pass < 6; pass++) {
    for (const p of people) {
      if (est.has(p.id)) continue;
      for (const f of families) {
        if ((f.partners || []).includes(p.id)) {
          const other = f.partners.find(x => x !== p.id && est.has(x));
          if (other) { est.set(p.id, est.get(other)); break; }
          const kid = (f.children || []).find(c => est.has(c));
          if (kid) { est.set(p.id, est.get(kid) - 25); break; }
        }
        if ((f.children || []).includes(p.id)) {
          const par = f.partners.find(x => est.has(x));
          if (par) { est.set(p.id, est.get(par) + 25); break; }
        }
      }
    }
  }
  return new Set(people.filter(p => p.living ?? (!p.death && (!est.has(p.id) || est.get(p.id) > cutoff))).map(p => p.id));
}

// The tree as GEDCOM 5.5.1 text (CRLF lines). Living people get name, sex and family links only.
// opts: { now: Date } for the header date and the living rule; { surnames } from agentree.json for splitting names.
export function toGedcom(t, opts = {}) {
  const now = opts.now || new Date();
  const people = t.people || [], families = t.families || [], sources = t.sources || [];
  const places = t.places || {};
  const living = livingIds(t, now);
  const byId = new Map(people.map(p => [p.id, p]));
  const ix = new Map(people.map((p, i) => [p.id, `@I${i + 1}@`]));
  const fx = new Map(families.map((f, i) => [f.id, `@F${i + 1}@`]));
  const sx = new Map(sources.map((s, i) => [s.id, `@S${i + 1}@`]));
  const sexOf = id => (byId.get(id) || {}).sex || 'u';

  const out = [];
  // Long values go on CONC lines; "@" in text is doubled (record links like @I12@ are left alone).
  // With multi, each line of the text after the first goes on a CONT line (notes).
  const line = (lvl, tag, val, multi) => {
    if (val === undefined || val === null || val === '') { out.push(`${lvl} ${tag}`); return; }
    const parts = multi ? String(val).trim().split(/\r\n|\r|\n/).map(s => s.replace(/[ \t]+/g, ' ').trim()) : [String(val).replace(/\s+/g, ' ').trim()];
    parts.forEach((s, k) => {
      const v = /^@[A-Z]\d+@$/.test(s) ? s : s.replace(/@/g, '@@');
      out.push(k ? `${lvl + 1} CONT${v ? ' ' + v.slice(0, 200) : ''}` : `${lvl} ${tag} ${v.slice(0, 200)}`);
      for (let i = 200; i < v.length; i += 200) out.push(`${lvl + 1} CONC ${v.slice(i, i + 200)}`);
    });
  };
  const has = e => !!(e && (gedDate(e.date) || e.place));
  // A citation: the source, where in it (PAGE), and the record's date.
  const cite = (lvl, s) => {
    line(lvl, 'SOUR', sx.get(s.id));
    if (s.page) line(lvl + 1, 'PAGE', s.page);
    if (gedDate(s.date)) { line(lvl + 1, 'DATA'); line(lvl + 2, 'DATE', gedDate(s.date)); }
  };
  const event = (lvl, tag, e, srcs = []) => {
    if (!has(e)) return;
    line(lvl, tag);
    if (gedDate(e.date)) line(lvl + 1, 'DATE', gedDate(e.date));
    if (e.place) line(lvl + 1, 'PLAC', places[e.place] || e.place);
    srcs.forEach(s => cite(lvl + 1, s));
  };
  // A person's other event: RESI, CENS… An occupation's text is the tag's value; military and other are EVEN + TYPE;
  // otherwise the text is a NOTE. Written even with no date or place, since the type or text is the fact.
  const other = (lvl, e, srcs) => {
    const tag = EVENT_TAGS[e.type];
    line(lvl, tag, e.type === 'occupation' ? e.text : undefined);
    if (tag === 'EVEN') line(lvl + 1, 'TYPE', e.type === 'military' ? 'Military' : e.text);
    if (gedDate(e.date)) line(lvl + 1, 'DATE', gedDate(e.date));
    if (e.place) line(lvl + 1, 'PLAC', places[e.place] || e.place);
    if (e.text && e.type !== 'occupation' && e.type !== 'other') line(lvl + 1, 'NOTE', e.text, true);
    srcs.forEach(s => cite(lvl + 1, s));
  };

  const famById = new Map(families.map(f => [f.id, f]));
  const livingFam = id => ((famById.get(id) || {}).partners || []).some(p => living.has(p));
  const cites = new Map(), famCites = new Map();
  const add = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const s of sources) for (const c of s.cites || []) {
    if (c.family !== undefined) { if (!livingFam(c.family)) add(famCites, c.family, s); continue; }
    if (!living.has(c.person)) add(cites, c.person, { s, c });
  }
  // A record that names someone living keeps its title and link but not its text.
  const namesLiving = s => (s.cites || []).some(c => (c.family !== undefined ? livingFam(c.family) : living.has(c.person)));
  const famc = new Map(), fams = new Map();
  for (const f of families) {
    for (const c of f.children || []) if (!famc.has(c)) famc.set(c, f.id);
    for (const p of f.partners || []) { if (!fams.has(p)) fams.set(p, []); fams.get(p).push(f.id); }
  }

  const title = t.title || 'Family tree';
  line(0, 'HEAD');
  line(1, 'SOUR', 'AGENTREE');
  line(2, 'NAME', 'agentree');
  line(1, 'DATE', `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`);
  line(1, 'SUBM', '@U1@');
  line(1, 'GEDC');
  line(2, 'VERS', '5.5.1');
  line(2, 'FORM', 'LINEAGE-LINKED');
  line(1, 'CHAR', 'UTF-8');
  line(0, '@U1@ SUBM');
  line(1, 'NAME', title);

  for (const p of people) {
    // A person's own `surname` is split off first, so `given` needn't be set with it.
    const sp = splitName(p.name, p.surname ? [{ name: p.surname }] : opts.surnames);
    const given = p.given ?? sp.given, surname = p.surname ?? sp.surname, nick = p.nick ?? sp.nick;
    const cs = (cites.get(p.id) || []).map(({ s, c }) => ({ s, event: c.event, ev: c.event ? citedEvent(p, c).ev : undefined }));
    line(0, `${ix.get(p.id)} INDI`);
    line(1, 'NAME', `${given} /${surname}/`.trim());
    if (given) line(2, 'GIVN', given);
    if (surname) line(2, 'SURN', surname);
    if (nick) line(2, 'NICK', nick);
    line(1, 'SEX', { m: 'M', f: 'F' }[p.sex] || 'U');
    if (!living.has(p.id)) {
      for (const [k, tag] of [['birth', 'BIRT'], ['death', 'DEAT'], ['burial', 'BURI']]) event(1, tag, p[k], cs.filter(c => c.event === k).map(c => c.s));
      for (const e of p.events || []) other(1, e, cs.filter(c => c.ev === e).map(c => c.s));
      // Records with no event, or for a birth, death or burial with no date or place, go on the person.
      cs.filter(c => !c.ev || (EVENTS.includes(c.event) && !has(c.ev))).forEach(c => cite(1, c.s));
      if (p.note) line(1, 'NOTE', p.note, true);
    }
    // The tree's id, so a program re-importing the file can match the same person.
    line(1, 'REFN', p.id);
    if (famc.has(p.id)) line(1, 'FAMC', fx.get(famc.get(p.id)));
    for (const f of fams.get(p.id) || []) line(1, 'FAMS', fx.get(f));
  }

  for (const f of families) {
    let [a, b] = f.partners;
    if (sexOf(a) === 'f' || (b && sexOf(b) === 'm')) [a, b] = [b, a];
    line(0, `${fx.get(f.id)} FAM`);
    if (a) line(1, 'HUSB', ix.get(a));
    if (b) line(1, 'WIFE', ix.get(b));
    for (const c of f.children || []) if (famc.get(c) === f.id) line(1, 'CHIL', ix.get(c));
    // Marriage records go on the marriage, or on the family when it has no date or place.
    const fs = famCites.get(f.id) || [];
    const marr = !f.unmarried && !livingFam(f.id) && has(f.marriage);
    if (marr) event(1, 'MARR', f.marriage, fs);
    else fs.forEach(s => cite(1, s));
  }

  // The link goes in WWW, which many programs read, and in a NOTE, which all of them show.
  for (const s of sources) {
    line(0, `${sx.get(s.id)} SOUR`);
    line(1, 'TITL', s.title);
    if (s.text && !namesLiving(s)) line(1, 'TEXT', s.text, true);
    if (s.url) { line(1, 'WWW', s.url); line(1, 'NOTE', s.url); }
  }
  line(0, 'TRLR');
  return out.join('\r\n') + '\r\n';
}
