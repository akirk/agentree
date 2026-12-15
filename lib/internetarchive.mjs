// Internet Archive: scanned books such as city directories, county histories, family histories and
// some microfilmed records. Search adapter; downloads go through the IIIF adapter.
// Doc: skills/research-method/internetarchive.md
import * as polite from './polite.mjs';

export const SITE = 'internetarchive';
const BLOCK_MINUTES = 30;

export const client = ({ fetch } = {}) => polite.client({ fetch, keyOf: () => SITE, name: () => 'Internet Archive', blockMinutes: BLOCK_MINUTES });
export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, BLOCK_MINUTES, 'Internet Archive');

// An item id, or an archive.org/details/<id> link.
export function itemId(s) {
  const t = String(s ?? '').trim();
  const m = /archive\.org\/details\/([^/?#]+)/.exec(t);
  const id = m ? m[1] : t;
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new Error(`Not an Internet Archive item id or link: ${s}`);
  return id;
}

// Search options -> the advanced search URL. Texts only (books, directories, microfilm).
export function searchUrl(o, base = 'https://archive.org') {
  if (!o.words) throw new Error('Give words to search for');
  const count = Math.min(Number(o.count ?? 20), 100);
  const page = Number(o.page ?? 1);
  if (!(count >= 1) || !(page >= 1)) throw new Error('--count and --page take numbers from 1');
  for (const k of ['from', 'to']) if (o[k] && !/^\d{4}$/.test(o[k])) throw new Error(`--${k} takes a year (got ${o[k]})`);
  const parts = [`(${o.words})`, 'mediatype:texts'];
  if (o.from || o.to) parts.push(`year:[${o.from ?? '0000'} TO ${o.to ?? '9999'}]`);
  if (o.collection) parts.push(`collection:(${o.collection})`);
  const q = new URLSearchParams({ q: parts.join(' AND '), rows: String(count), page: String(page), output: 'json' });
  for (const f of ['identifier', 'title', 'year', 'date', 'volume', 'imagecount', 'collection']) q.append('fl[]', f);
  return `${base}/advancedsearch.php?${q}`;
}

export function hits(j) {
  const r = j.response ?? {};
  return {
    total: r.numFound ?? 0,
    hits: (r.docs ?? []).map(d => ({
      id: d.identifier,
      year: String(d.year ?? d.date ?? '').slice(0, 4),
      title: [d.title, d.volume].flat().filter(Boolean).join(', '),
      images: d.imagecount ?? '',
    })),
  };
}

export const metadataUrl = (id, base = 'https://archive.org') => `${base}/metadata/${itemId(id)}`;

// Item metadata -> what the search-inside call needs, and a short description.
export function item(meta) {
  if (!meta || !meta.metadata) throw new Error('Internet Archive: no such item');
  const m = meta.metadata;
  return {
    id: m.identifier,
    title: [m.title, m.volume].flat().filter(Boolean).join(', '),
    year: String(m.year ?? m.date ?? '').slice(0, 4),
    images: Number(m.imagecount ?? 0) || null,
    server: meta.server ?? meta.d1,
    dir: meta.dir,
  };
}

// The search-inside URL for one item. `scheme` lets tests point it at a fake server.
export function insideUrl(it, words, scheme = 'https') {
  if (!it.server || !it.dir) throw new Error(`${it.id}: no server for this item; it may have no text`);
  const q = new URLSearchParams({ item_id: it.id, doc: it.id, path: it.dir, q: words });
  return `${scheme}://${it.server}/fulltext/inside.php?${q}`;
}

const round = x => Math.round(x * 1000) / 1000;

// Text cut to about n characters each side of the first [[match]].
export function around(text, n = 100) {
  const i = text.indexOf('[[');
  if (i < 0 || text.length <= 2 * n) return text;
  const from = Math.max(0, i - n);
  const to = Math.min(text.length, text.indexOf(']]', i) + 2 + n);
  return `${from > 0 ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`;
}

// Search-inside answer -> [{ image, text, box: [x0,y0,x1,y1] fractions of the page }].
// "page" in the answer is the image number in the item's IIIF manifest (image n = page n).
export function insideHits(j) {
  if (j.error) throw new Error(`Internet Archive: ${j.error}`);
  if (j.indexed === false) throw new Error('Internet Archive: this item has no searchable text');
  const out = [];
  for (const m of j.matches ?? []) {
    const text = around(String(m.text ?? '').replace(/<\/?IA_FTS_MATCH>/g, (t) => (t.startsWith('</') ? ']]' : '[[')).replace(/\s+/g, ' ').trim());
    for (const p of m.par ?? []) {
      const w = p.page_width, h = p.page_height;
      const box = w && h ? [round(p.l / w), round(p.t / h), round(p.r / w), round(p.b / h)] : null;
      out.push({ image: p.page, text, box });
    }
  }
  return out;
}
