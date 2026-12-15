// FreeBMD (freebmd.org.uk): a free transcription of the GRO birth, marriage and death indexes for
// England and Wales, 1837 onward. Search adapter: index entries, no images. Doc: skills/research-method/freebmd.md
import * as polite from './polite.mjs';

export const BASE = 'https://www.freebmd.org.uk';
export const SITE = 'freebmd';
const BLOCK_MINUTES = 30;
export const FORM_URL = `${BASE}/cgi/search.pl`;

export const client = ({ fetch } = {}) => polite.client({ fetch, keyOf: () => SITE, name: () => 'FreeBMD', blockMinutes: BLOCK_MINUTES });
export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, BLOCK_MINUTES, 'FreeBMD');

export const TYPES = ['Births', 'Deaths', 'Marriages'];
export const QUARTERS = ['Mar', 'Jun', 'Sep', 'Dec'];
const FLAG = { DELETED: 8, SCAN: 64 };

const decode = s => {
  try { return decodeURIComponent(s); } catch { return unescape(s); }
};
const entities = s => String(s).replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// The search form -> { v, db, districts: [{ id, name }], counties: [{ id, name }] }.
// v is a short-lived token the search needs; db names the current database.
export function form(html) {
  const v = /name="v" value="([^"]+)"/.exec(html)?.[1];
  const db = /name="db" value="([^"]+)"/.exec(html)?.[1];
  if (!v || !db) {
    const bot = /altcha|Access check|Verifying your browser|captcha/i.test(html);
    throw new Error(`FreeBMD's search form has changed or didn't load${bot ? ' (a bot check answered; stop and tell the user, don\'t try to get around it)' : ''}`);
  }
  const options = name => {
    const sel = new RegExp(`<select name="${name}"[^>]*>([\\s\\S]*?)</select>`).exec(html)?.[1] ?? '';
    return [...sel.matchAll(/<option[^>]*value="([^"]+)"[^>]*>([^<]*)<\/option>/g)]
      .filter(m => m[1] !== 'all')
      .map(m => ({ id: m[1], name: entities(m[2]).trim() }));
  };
  return { v, db, districts: options('districtid'), counties: options('countyid') };
}

// Names -> option ids. "Holborn" matches "Holborn" and "Holborn (to 1930)"; any match on the name before " (".
function pick(list, wanted, what) {
  const ids = [];
  for (const w of [wanted].flat().flatMap(x => String(x).split(',')).map(x => x.trim()).filter(Boolean)) {
    const base = n => n.replace(/\s*\(.*\)$/, '').toLowerCase();
    const found = list.filter(o => base(o.name) === w.toLowerCase());
    if (!found.length) {
      const near = list.filter(o => o.name.toLowerCase().includes(w.toLowerCase())).map(o => o.name).slice(0, 8);
      throw new Error(`No ${what} named "${w}"${near.length ? `. Close: ${near.join('; ')}` : ''}`);
    }
    ids.push(...found.map(o => o.id));
  }
  return ids;
}

const TYPE_OF = { b: 'Births', birth: 'Births', births: 'Births', d: 'Deaths', death: 'Deaths', deaths: 'Deaths', m: 'Marriages', marriage: 'Marriages', marriages: 'Marriages' };

// Search options + the form -> the search URL.
// o: { surname, given, type, years, quarter, spouseSurname, spouseGiven, age, district, county, vol, pg, exact, soundex }
export function searchUrl(o, f) {
  if (!o.surname) throw new Error('Give a surname to search for');
  const types = String(o.type ?? 'all').toLowerCase() === 'all' ? TYPES
    : [...new Set(String(o.type).split(',').map(t => TYPE_OF[t.trim().toLowerCase()] ?? (() => { throw new Error(`--type takes births, deaths, marriages or all (got ${t})`); })()))];
  const y = /^(\d{4})(?:-(\d{4}))?$/.exec(o.years ?? '');
  if (o.years && !y) throw new Error(`--years takes YEAR or FROM-TO (got ${o.years})`);
  const q = new URLSearchParams();
  for (const t of types) q.append('type', t);
  q.set('surname', o.surname);
  if (o.given) q.set('given', o.given);
  if (o.spouseSurname) q.set('s_surname', o.spouseSurname);
  if (o.spouseGiven) q.set('s_given', o.spouseGiven);
  if (o.age) q.set('aad', o.age);
  let sq = 1, eq = 4;
  if (o.quarter) {
    const n = QUARTERS.findIndex(x => x.toLowerCase() === String(o.quarter).slice(0, 3).toLowerCase()) + 1 || Number(o.quarter);
    if (!(n >= 1 && n <= 4)) throw new Error(`--quarter takes 1-4 or Mar, Jun, Sep, Dec (got ${o.quarter})`);
    sq = eq = n;
  }
  if (y) {
    q.set('start', y[1]);
    q.set('end', y[2] ?? y[1]);
  }
  q.set('sq', String(sq));
  q.set('eq', String(eq));
  if (o.vol) q.set('vol', o.vol);
  if (o.pg) q.set('pgno', o.pg);
  if (o.district) for (const id of pick(f.districts, o.district, 'district')) q.append('districtid', id);
  if (o.county) for (const id of pick(f.counties, o.county, 'county')) q.append('countyid', id);
  if (o.exact) q.set('exactgiven', 'on');
  if (o.soundex) q.set('sndx', 'on');
  q.set('db', f.db);
  q.set('v', f.v);
  q.set('jsexec', '1');
  q.set('action', 'Find');
  return `${FORM_URL}?${q}`;
}

// The column after the given names changes by type and date (age at death, then date of birth; mother's maiden
// name on births from Sep 1911; spouse's surname on marriages from 1912). The page says which, per quarter.
function columnNames(html) {
  const heads = /tableHeaders = \[([\s\S]*?)\];/.exec(html)?.[1] ?? '';
  const labels = [...heads.matchAll(/"([^"]*)"/g)].map(m => [...m[1].matchAll(/<th>([^<&]*)/g)].map(x => x[1].trim())[2] ?? '');
  const splits = [...(/headerSplits =\s*\[([\s\S]*?)\]/.exec(html)?.[1] ?? '').matchAll(/\d+/g)].map(Number);
  return qn => {
    const i = splits.findIndex(s => s > qn);
    return labels[i < 0 ? labels.length - 1 : i] ?? '';
  };
}

// A results page -> { db, message, hits: [{ type, year, quarter, surname, given, extra, extraLabel, district, districtDoubt, vol, page, rec, scan }] }
// message is set when the site refused the search (too many matches, a bad field) instead of answering.
export function results(html) {
  const db = /var dbId = "([^"]+)"/.exec(html)?.[1] ?? '';
  const data = /var searchData = new Array \(([\s\S]*?)\)\s*\n/.exec(html);
  if (!data) {
    if (/altcha|Access check|Verifying your browser/i.test(html)) throw new Error('A bot check answered FreeBMD\'s search. Stop and tell the user; don\'t try to get around it.');
    const msg = /<b>(Sorry[^<]*)<\/b>/i.exec(html)?.[1] ?? /<font color="?red"?[^>]*>([^<]+)/i.exec(html)?.[1];
    return { db, message: msg ? entities(msg).trim() : 'FreeBMD answered without results; the search form may have changed', hits: [] };
  }
  const label = columnNames(html);
  const yearAtATime = Number(/var yearAtATimeYear = (\d+)/.exec(html)?.[1] ?? 1984);
  const suspect = Number(/var districtSuspect = (\d+)/.exec(html)?.[1] ?? 62);
  const rows = [...data[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => m[1]);
  const hits = [];
  let head = null, sep = ';';
  const prev = {};
  for (const row of rows) {
    if (row[0] === ' ') {
      sep = row[1];
      const [, ev, qu, yr] = row.split(sep);
      head = { type: TYPES[Number(ev)], quarter: Number(qu), year: Number(yr) };
      continue;
    }
    if (!head) throw new Error('FreeBMD results start without a heading; the page format may have changed');
    const el = row.split(sep);
    const flags = parseInt(el[0], 16);
    const keep = (k, i) => {
      const v = el[i];
      if (v) prev[k] = decode(v);
      return prev[k] ?? '';
    };
    const h = {
      type: head.type,
      year: head.year,
      quarter: head.year >= yearAtATime ? null : head.quarter,
      surname: keep('surname', 1),
      given: keep('given', 2),
      extra: keep('extra', 3).trim(),
      extraLabel: label((head.year - 1837) * 4 + head.quarter),
      districtFlag: keep('districtFlag', 4),
      district: keep('district', 5),
      vol: keep('vol', 6),
      page: keep('page', 7),
      rec: el[8] ?? '',
      scan: Boolean(flags & FLAG.SCAN),
    };
    h.districtDoubt = Boolean(Number(h.districtFlag) & suspect);
    delete h.districtFlag;
    if (flags & FLAG.DELETED) continue;
    hits.push(h);
  }
  return { db, hits };
}

// "Jun 1900", or "1990" from 1984 on (the index is yearly from then).
export const when = h => (h.quarter ? `${QUARTERS[h.quarter - 1]} ${h.year}` : String(h.year));

// The entry's page on FreeBMD, for the user to open in a browser (it sits behind a bot check).
export const infoUrl = (h, db) => `${BASE}/cgi/information.pl?r=${h.rec}&d=${db}`;
