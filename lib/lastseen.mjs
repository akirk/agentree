// Last Seen: Finding Family After Slavery (informationwanted.org): "Information Wanted" ads placed by
// people looking for family separated by slavery, with transcriptions. An Omeka site with an open JSON API.
// Search adapter: finds ads; the ad images stay on the site. Doc: skills/research-method/lastseen.md
import * as polite from './polite.mjs';

export const SITE_URL = 'https://informationwanted.org';
export const API = `${SITE_URL}/api`;
export const SITE = 'lastseen';
const BLOCK_MINUTES = 30;

export const client = ({ fetch } = {}) => polite.client({ fetch, keyOf: () => SITE, name: () => 'Last Seen', blockMinutes: BLOCK_MINUTES });
export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, BLOCK_MINUTES, 'Last Seen');

// The site's item types worth searching, by Omeka id.
export const TYPES = { ad: 1, obituary: 24, letter: 23, all: null };
// Dublin Core element ids on this site: Coverage holds where the lost family was (Relation: where the
// searcher lived), Date the issue date.
const ELEMENT = { place: 38, date: 40 };
export const MAX_COUNT = 50;

// Search options -> the API URL. o: { terms, place, year, tag, type, page, count }
export function searchUrl(o) {
  if (!o.terms && !o.place && !o.tag) throw new Error('Give words to search for (a name, a place, a word like "blacksmith"), or --place or --tag');
  if (o.year && !/^\d{4}$/.test(o.year)) throw new Error(`--year takes one year, like 1866 (got ${o.year})`);
  const type = o.type ?? 'ad';
  if (!(type in TYPES)) throw new Error(`--type takes one of ${Object.keys(TYPES).join(', ')}`);
  const count = Math.min(Number(o.count ?? 20), MAX_COUNT);
  const page = Number(o.page ?? 1);
  if (!(count >= 1) || !(page >= 1)) throw new Error('--count and --page take numbers from 1');
  const q = new URLSearchParams();
  if (o.terms) q.set('search', o.terms);
  if (TYPES[type]) q.set('item_type', String(TYPES[type]));
  if (o.tag) q.set('tags', o.tag);
  let n = 0;
  for (const [k, v] of [['place', o.place], ['date', o.year]]) {
    if (!v) continue;
    q.set(`advanced[${n}][joiner]`, 'and');
    q.set(`advanced[${n}][element_id]`, String(ELEMENT[k]));
    q.set(`advanced[${n}][type]`, 'contains');
    q.set(`advanced[${n}][terms]`, v);
    n++;
  }
  q.set('per_page', String(count));
  q.set('page', String(page));
  return `${API}/items?${q}`;
}

// "1234", or an item link (informationwanted.org/items/show/1234, /api/items/1234) -> 1234
export function itemId(s) {
  const m = /^(?:\d+|.*\/items\/(?:show\/)?(\d+)(?:[/?#].*)?)$/.exec(String(s ?? '').trim());
  if (!m) throw new Error(`Not an item id or link: ${s}. Give the number search printed, or the item's link`);
  return Number(m[1] ?? s.trim());
}

export const showUrl = id => `${API}/items/${itemId(id)}`;
export const pageUrl = id => `${SITE_URL}/items/show/${id}`;

// All texts of one element, by its name ("Title", "Coverage", "Transcription").
const texts = (item, name) => (item.element_texts ?? []).filter(e => e.element?.name === name).map(e => String(e.text ?? '').trim()).filter(Boolean);
const first = (item, name) => texts(item, name)[0] ?? '';

// An API item -> the fields the adapter prints.
export function fields(item) {
  return {
    id: item.id,
    type: item.item_type?.name ?? '',
    title: first(item, 'Title'),
    date: first(item, 'Date'),
    newspaper: first(item, 'Source'),
    placesNamed: texts(item, 'Coverage'),
    searcherPlace: texts(item, 'Relation'),
    description: first(item, 'Description'),
    transcription: first(item, 'Transcription'),
    tags: (item.tags ?? []).map(t => t.name),
    images: item.files?.count ?? 0,
    url: pageUrl(item.id),
  };
}

// The site's own citation form, as on each item page.
export const citation = f => `"${f.title}," ${f.newspaper}, ${f.date}, Last Seen: Finding Family After Slavery, ${f.url}`;

// The API's total is a header, not in the body: one request -> { total, items }.
export async function search(c, url) {
  const r = await c.call(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const raw = await r.text();
  let items;
  try { items = JSON.parse(raw); } catch {
    throw new Error(`${url}: not JSON (a wrong URL or a bot check answered; stop and tell the user, don't try to get around it)`);
  }
  const total = Number(r.headers.get('omeka-total-results') ?? items.length);
  return { total, items: items.map(fields) };
}

// One item in full, as text.
export function showText(f) {
  const line = (k, v) => (v && (!Array.isArray(v) || v.length) ? `- **${k}:** ${[v].flat().join('; ')}` : null);
  return [
    `# ${f.title || `Item ${f.id}`}`,
    '',
    line('Type', f.type),
    line('Date', f.date),
    line('Newspaper', f.newspaper),
    line('Places searched', f.placesNamed),
    line('Searcher lived in', f.searcherPlace),
    line('Tags', f.tags),
    line('Page', f.url),
    f.images ? `- **Image:** ${f.images} on the item page; open it in a browser (the adapter doesn't fetch images)` : null,
    '',
    f.description ? `## Summary\n\n${f.description}\n` : null,
    f.transcription ? `## Transcription (volunteer, check against the image)\n\n${f.transcription.replace(/\r\n/g, '\n')}\n` : null,
    `Cite: ${citation(f)}`,
  ].filter(x => x !== null).join('\n');
}
