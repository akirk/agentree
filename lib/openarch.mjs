// Open Archives (openarchieven.nl): a free index of Dutch, Belgian, French and Surinamese records.
// Search adapter: finds index entries; the scans stay at each archive. Doc: skills/research-method/openarch.md
import * as polite from './polite.mjs';

export const API = 'https://api.openarchieven.nl/1.1';
export const SITE = 'openarch';
const BLOCK_MINUTES = 30;

export const client = ({ fetch } = {}) => polite.client({ fetch, keyOf: () => SITE, name: () => 'Open Archives', blockMinutes: BLOCK_MINUTES });
export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, BLOCK_MINUTES, 'Open Archives');

const SORTS = { name: 1, role: 2, event: 3, date: 4, place: 5, source: 6 };

// Search options -> the API URL. o: { name, years, place, birthplace, role, source, archive, country, sort, page, count }
export function searchUrl(o) {
  if (!o.name) throw new Error('Give a name to search for');
  if (o.years && !/^\d{3,4}(-\d{3,4})?$/.test(o.years)) throw new Error(`--years takes YEAR or FROM-TO (got ${o.years})`);
  const count = Math.min(Number(o.count ?? 20), 100);
  const page = Number(o.page ?? 1);
  if (!(count >= 1) || !(page >= 1)) throw new Error('--count and --page take numbers from 1');
  const sort = o.sort ? (o.sort.startsWith('-') ? -1 : 1) * SORTS[o.sort.replace(/^-/, '')] : 1;
  if (!sort) throw new Error(`--sort takes one of ${Object.keys(SORTS).join(', ')} (- in front for descending)`);
  const q = new URLSearchParams({ name: [o.name, o.years].filter(Boolean).join(' '), lang: 'en', number_show: String(count), start: String((page - 1) * count), sort: String(sort) });
  for (const [k, p] of [['place', 'eventplace'], ['birthplace', 'birthplace'], ['role', 'relationtype'], ['source', 'sourcetype'], ['archive', 'archive_code'], ['country', 'country_code']]) {
    if (o[k]) q.set(p, o[k]);
  }
  return `${API}/records/search.json?${q}`;
}

const date = d => (d ? [d.year, d.month, d.day].filter(Boolean).map((x, i) => (i ? String(x).padStart(2, '0') : x)).join('-') : '');

// A search answer -> { total, hits: [{ id, date, event, role, name, place, source, archive, url }] }
export function hits(j) {
  const r = j.response ?? {};
  return {
    total: r.number_found ?? 0,
    hits: (r.docs ?? []).map(d => ({
      id: `${d.archive_code}:${d.identifier}`,
      date: date(d.eventdate),
      event: d.eventtype ?? '',
      role: d.relationtype ?? '',
      name: d.personname ?? '',
      place: [d.eventplace ?? []].flat().join(', '),
      source: d.sourcetype ?? '',
      archive: d.archive ?? d.archive_org ?? '',
      url: (d.url ?? '').replace(/\/en$/, ''),
    })),
  };
}

// "elo:d9c8…", or a record link (openarchieven.nl/elo:d9c8…/en, openarch.nl/…) -> { archive, identifier }
export function recordId(s) {
  const m = /(?:^|\/)([a-z0-9_]+):([0-9a-f-]{36})(?:[/?#].*)?$/i.exec(String(s ?? '').trim());
  if (!m) throw new Error(`Not a record id or link: ${s}. Give ARCHIVE:IDENTIFIER, as search printed it`);
  return { archive: m[1], identifier: m[2] };
}

export const showUrl = id => {
  const { archive, identifier } = recordId(id);
  return `${API}/records/show.md?${new URLSearchParams({ archive, identifier, lang: 'en' })}`;
};
