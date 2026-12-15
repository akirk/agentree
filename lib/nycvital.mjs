// NYC Municipal Archives historical vital records: births, deaths and marriages, with certificate images.
// Search: the indexes on NYC Open Data (no sign-in, works from the command line).
// Images: a PDF per certificate, through a signed link the site's view page hands out (browser/nycvital.js).
// Doc: skills/research-method/nycvital.md
import { join } from 'node:path';
import * as polite from './polite.mjs';

export const SITE = 'nycvital';
export const API = 'https://data.cityofnewyork.us/resource';
export const VIEW_SITE = 'https://a860-historicalvitalrecords.nyc.gov';
const PDF_HOST = 'dorisarchive.blob.core.windows.net';
const BLOCK_MINUTES = 30;

export const client = ({ fetch } = {}) => polite.client({ fetch, keyOf: () => SITE, name: () => 'NYC Open Data', blockMinutes: BLOCK_MINUTES });
export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, BLOCK_MINUTES, 'NYC Open Data');

export const SETS = { birth: '5gq7-rgmv', death: '797j-9xvg', marriage: 'j62e-7maa' };
const TYPE_LETTER = { birth: 'B', death: 'D', marriage: 'M' };
const BOROUGHS = [
  { code: 'MANHATTAN', letter: 'M', names: ['manhattan', 'new york'] },
  { code: 'KINGS', letter: 'K', names: ['kings', 'brooklyn'] },
  { code: 'BRONX', letter: 'B', names: ['bronx', 'the bronx'] },
  { code: 'QUEENS', letter: 'Q', names: ['queens'] },
  { code: 'RICHMOND', letter: 'R', names: ['richmond', 'staten island', 'staten-island'] },
];

// "Brooklyn", "kings", "staten-island" -> { code: 'KINGS', letter: 'K' }
export function borough(name) {
  const n = String(name ?? '').trim().toLowerCase().replace(/_/g, ' ');
  const b = BOROUGHS.find(x => x.names.includes(n) || x.names.includes(n.replace(/-/g, ' ')));
  if (!b) throw new Error(`--borough takes manhattan, brooklyn, bronx, queens or staten-island (got ${name})`);
  return { code: b.code, letter: b.letter };
}
const boroughOfCode = code => BOROUGHS.find(b => b.code === String(code ?? '').toUpperCase());

// American Soundex, the code the indexes carry (Rossi -> R200).
export function soundex(name) {
  const s = String(name ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!s) return '';
  const code = c => ('BFPV'.includes(c) ? '1' : 'CGJKQSXZ'.includes(c) ? '2' : 'DT'.includes(c) ? '3' : c === 'L' ? '4' : 'MN'.includes(c) ? '5' : c === 'R' ? '6' : '');
  let out = s[0];
  let last = code(s[0]);
  for (const c of s.slice(1)) {
    const d = code(c);
    if (d && d !== last) out += d;
    if (c !== 'H' && c !== 'W') last = d;
    if (out.length === 4) break;
  }
  return out.padEnd(4, '0');
}

const quote = s => `'${String(s).replace(/'/g, "''")}'`;

// One index set's query URL. o: { surname, first, borough, years, soundex, count, page }
export function searchUrl(type, o) {
  if (!SETS[type]) throw new Error(`--type takes birth, death, marriage or all (got ${type})`);
  if (!o.surname) throw new Error('Give a surname to search for');
  const count = Math.min(Number(o.count ?? 50), 1000);
  const page = Number(o.page ?? 1);
  if (!(count >= 1) || !(page >= 1)) throw new Error('--count and --page take numbers from 1');
  const where = [o.soundex ? `soundex=${quote(soundex(o.surname))}` : `upper(last_name)=${quote(o.surname.trim().toUpperCase())}`];
  if (o.first) where.push(`upper(first_name) like ${quote(o.first.trim().toUpperCase() + '%')}`);
  if (o.borough) where.push(`upper(county)=${quote(borough(o.borough).code)}`);
  if (o.years) {
    const m = /^(\d{4})(?:-(\d{4}))?$/.exec(String(o.years));
    if (!m) throw new Error(`--years takes YEAR or FROM-TO (got ${o.years})`);
    where.push(`year between ${quote(m[1])} and ${quote(m[2] ?? m[1])}`);
  }
  const q = new URLSearchParams({ $where: where.join(' AND '), $order: 'year,last_name,first_name,number', $limit: String(count), $offset: String((page - 1) * count) });
  return `${API}/${SETS[type]}.json?${q}`;
}

const MONTHS = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
const title = s => String(s ?? '').trim().replace(/\S+/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());

// Index rows -> [{ id, date, type, name, borough, age }]
export function hits(type, rows) {
  return (rows ?? []).map(r => {
    const b = boroughOfCode(r.county);
    const month = MONTHS[String(r.month ?? '').toUpperCase().slice(0, 3)];
    // A day can hold a note, like "26'09" (married 26 Dec 1909, filed in 1910): shown as it is.
    const day = String(r.day ?? '').trim();
    const date = [r.year, month, month && /^\d{1,2}$/.test(day) ? day.padStart(2, '0') : ''].filter(Boolean).join('-') + (day && !/^\d{1,2}$/.test(day) ? ` (day ${day})` : '');
    return {
      id: b && r.year && r.number ? `${TYPE_LETTER[type]}-${b.letter}-${r.year}-${String(r.number).padStart(7, '0')}` : '',
      date,
      type,
      name: [r.first_name, r.last_name].filter(Boolean).map(title).join(' '),
      borough: b ? title(b.code) : title(r.county),
      age: r.age ?? '',
    };
  });
}

// "B-K-1905-0030708" or "b-k-1905-30708" -> { type, letter, year, number, id, volume }
export function certId(s) {
  const m = /^([BDM])-([MKBQR])-(\d{4})-(\d{1,7})$/i.exec(String(s ?? '').trim());
  if (!m) throw new Error(`Not a certificate id: ${s}. Give it as search printed it, like B-K-1905-0001234`);
  const [, t, l, year, num] = m;
  const type = Object.keys(TYPE_LETTER).find(k => TYPE_LETTER[k] === t.toUpperCase());
  const letter = l.toUpperCase();
  const number = Number(num);
  const volume = `${t.toUpperCase()}-${letter}-${year}`;
  return { type, letter, year, number, id: `${volume}-${String(number).padStart(7, '0')}`, volume };
}

// Where a certificate's PDF goes: <archive>/nycvital/B-K-1905/B-K-1905-30708.pdf
export function pdfPath(root, id) {
  const c = certId(id);
  return join(root, SITE, c.volume, `${c.volume}-${c.number}.pdf`);
}

// Only the archive's own signed links.
export function checkLink(url) {
  let u;
  try { u = new URL(url); } catch { throw new Error(`Not a link: ${url}`); }
  if (u.protocol !== 'https:' || u.hostname !== PDF_HOST) throw new Error(`Not a certificate link from ${PDF_HOST}. Get one with agentree.nyc.record() in the browser`);
  return u.href;
}
