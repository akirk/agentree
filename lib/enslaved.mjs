// Enslaved.org (Enslaved: Peoples of the Historical Slave Trade): people, events, places and sources
// gathered from many slavery databases, linked to each other. Data CC BY 4.0. No public API is
// documented; this uses the JSON endpoints the site's own search and record pages call, which answer
// HTML fragments. Search adapter. Doc: skills/research-method/enslaved.md
import * as polite from './polite.mjs';

export const SITE_URL = 'https://enslaved.org';
export const SITE = 'enslaved';
const BLOCK_MINUTES = 30;

export const client = ({ fetch } = {}) => polite.client({ fetch, keyOf: () => SITE, name: () => 'Enslaved.org', blockMinutes: BLOCK_MINUTES });
export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, BLOCK_MINUTES, 'Enslaved.org');

// --type -> the site's display name, and its key in the result counts.
export const TYPES = { people: 'people', events: 'event', places: 'place', sources: 'source' };
export const KINDS = ['person', 'event', 'place', 'source'];
export const MAX_COUNT = 50;

// Search options -> the API URL. o: { terms, type, years, sex, status, page, count }
export function searchUrl(o) {
  if (!o.terms) throw new Error('Give words to search for: a name, a place, an enslaver\'s name');
  const type = o.type ?? 'people';
  if (!(type in TYPES)) throw new Error(`--type takes one of ${Object.keys(TYPES).join(', ')}`);
  let years = o.years;
  if (years) {
    if (/^\d{4}$/.test(years)) years = `${years}-${years}`;
    if (!/^\d{4}-\d{4}$/.test(years)) throw new Error(`--years takes a year or a range, like 1850 or 1840-1860 (got ${o.years})`);
  }
  let sex = o.sex;
  if (sex) {
    sex = { male: 'Male', female: 'Female' }[sex.toLowerCase()];
    if (!sex) throw new Error('--sex takes male or female');
  }
  const count = Math.min(Number(o.count ?? 20), MAX_COUNT);
  const page = Number(o.page ?? 1);
  if (!(count >= 1) || !(page >= 1)) throw new Error('--count and --page take numbers from 1');
  const q = new URLSearchParams();
  q.set('preset', 'all');
  q.set('display', type);
  q.append('templates[]', 'gridCard');
  q.set('filters[searchbar]', o.terms);
  if (years) q.append('filters[date][]', years);
  if (sex) q.append('filters[gender][]', sex);
  if (o.status) q.append('filters[status][]', o.status);
  q.set('sort_field', 'label.sort');
  q.set('limit', String(count));
  q.set('offset', String((page - 1) * count));
  return `${SITE_URL}/api/keywordSearch?${q}`;
}

// "person/Q123", or a record link (enslaved.org/record/person/Q123) -> { kind, qid }
export function recordId(s) {
  const m = /^(?:.*\/record\/)?(person|event|place|source)\/(Q\d+)\/?$/.exec(String(s ?? '').trim());
  if (!m) throw new Error(`Not a record id: ${s}. Give the id search printed (like person/Q123), or the record's link`);
  return { kind: m[1], qid: m[2] };
}

export const recordUrl = (kind, qid) => `${SITE_URL}/api/getFullRecordHtml?QID=${qid}&type=${kind}`;
export const pageUrl = (kind, qid) => `${SITE_URL}/record/${kind}/${qid}`;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (all, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ENTITIES[e.toLowerCase()] ?? all;
});

// An HTML fragment -> lines of text. Tooltips go; a link to another record keeps its id: "Name (event/Q1)".
export function htmlLines(html) {
  const t = String(html ?? '')
    .replace(/<div class=['"]detail-menu[^'"]*['"][^>]*>[\s\S]*?<\/div>/g, '')
    .replace(/<a\b[^>]*href=['"][^'"]*\/record\/(person|event|place|source)\/(Q\d+)['"][^>]*>([\s\S]*?)<\/a>/g, (_, k, q, text) => `${text} (${k}/${q})`)
    .replace(/<\/div>\s*-\s*/g, ' - ')
    .replace(/<br\s*\/?>|<\/(?:div|p|li|h\d)>/g, '\n')
    .replace(/<[^>]*>/g, '');
  return decode(t).split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const text = html => htmlLines(html).join(' ');

// The "details" fragment of a record -> [{ label, values }].
export function details(html) {
  const out = [];
  const re = /<h3[^>]*>([\s\S]*?)<\/h3>\s*<div class=['"]detail-bottom['"]>([\s\S]*?)(?=<div class=['"]detail [^'"]*['"]>|$)/g;
  for (const m of String(html ?? '').matchAll(re)) {
    const values = [...new Set(htmlLines(m[2]))];
    if (values.length) out.push({ label: text(m[1]), values });
  }
  return out;
}

// One search result card -> { id, kind, title, fields: [[label, value]] }.
export function card(html) {
  const m = /href=['"][^'"]*\/record\/(person|event|place|source)\/(Q\d+)['"]/.exec(html);
  const title = /<div class=['"]card-title['"]>\s*<h3>([\s\S]*?)<\/h3>/.exec(html);
  const fields = [...html.matchAll(/<p class=['"]detail-title['"]>([\s\S]*?)<\/p>\s*<p>([\s\S]*?)<\/p>/g)]
    .map(f => [text(f[1]), text(f[2])]).filter(([, v]) => v);
  return { id: m ? `${m[1]}/${m[2]}` : '', kind: m?.[1] ?? '', title: title ? text(title[1]) : '', fields };
}

// One request -> { total, items }.
export async function search(c, url) {
  const r = await c.json(url);
  const display = new URL(url).searchParams.get('display');
  const bucket = (r.total?.type?.buckets ?? []).find(b => b.key === TYPES[display]);
  return { total: bucket?.doc_count ?? 0, items: (r.gridCard ?? []).map(card) };
}

export const connectionsUrl = (kind, qid) => `${SITE_URL}/api/getFullRecordConnections?Qid=${qid}&recordForm=${kind}`;

// Connection groups the site returns, in print order: [key, heading, record kind or null].
const GROUPS = [
  ['Person', 'Related people', 'person'],
  ['CloseMatch', 'Possibly the same person (close matches)', 'person'],
  ['Event', 'Events', 'event'],
  ['Place', 'Places', 'place'],
  ['RelatedPlace', 'Related places', 'place'],
  ['Source', 'Sources', 'source'],
  ['Project', 'Projects (the database it came from)', null],
];

// The connections JSON (SPARQL-style rows) -> [{ label, values }] in the same shape as details.
// A person's events are left out: their roles already list them.
export function connections(kind, json) {
  const out = [];
  for (const [key, heading, k] of GROUPS) {
    if (kind === 'person' && key === 'Event') continue;
    const rows = Array.isArray(json?.[key]) ? json[key] : [];
    const values = rows.map(row => {
      const uri = Object.entries(row).find(([n, v]) => v?.type === 'uri' && !/Qid$/.test(n))?.[1]?.value ?? '';
      const lits = Object.entries(row).filter(([, v]) => v?.type === 'literal');
      const name = lits.find(([n]) => /(label|name)$/i.test(n) && !/^relations/i.test(n))?.[1]?.value ?? '';
      const how = (row.relationslabel ?? row.role)?.value;
      const q = /(Q\d+)$/.exec(uri)?.[1];
      return [name || q, how ? `(${how})` : '', k && q ? `(${k}/${q})` : ''].filter(Boolean).join(' ');
    }).filter(Boolean);
    const total = json?.[`${key}-count`];
    if (values.length) out.push({ label: total > values.length ? `${heading}, ${values.length} of ${total}` : heading, values });
  }
  return out;
}

// A record's JSON ({ header, description, details }) -> fields to print.
// extra: more record JSON (a person's status and roles); conn: the connections JSON.
export function record(kind, qid, json, extra = [], conn = null) {
  const h1 = /<h1>([\s\S]*?)<\/h1>/.exec(json.header ?? '');
  return {
    id: `${kind}/${qid}`,
    kind,
    title: h1 ? text(h1[1]) : '',
    description: htmlLines(json.description).join('\n'),
    details: [...details(json.details), ...extra.flatMap(e => details(e?.details)), ...connections(kind, conn)],
    url: pageUrl(kind, qid),
  };
}

// The connections answer is a single space when a record has none.
export async function fetchConnections(c, kind, qid) {
  const url = connectionsUrl(kind, qid);
  const raw = (await c.text(url)).trim();
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { throw new Error(`${url}: not JSON (a wrong URL or a bot check answered; stop and tell the user, don't try to get around it)`); }
}

export const citation = f => `"${f.title || f.id}," Enslaved: Peoples of the Historical Slave Trade, ${f.url} (CC BY 4.0)`;

// One record in full, as text.
export function showText(f) {
  const lines = [`# ${f.title || f.id}`, '', `- **Record:** ${f.kind}, ${f.url}`];
  for (const d of f.details) {
    if (d.values.length === 1) lines.push(`- **${d.label}:** ${d.values[0]}`);
    else lines.push(`- **${d.label}:**`, ...d.values.map(v => `  - ${v}`));
  }
  if (f.description) lines.push('', '## Description', '', f.description);
  lines.push('', `Cite: ${citation(f)}`);
  return lines.join('\n');
}

// A person's status and roles come from two more requests, as on the site's own page.
export const PERSON_EXTRA = ['person-status', 'person-roles'];
