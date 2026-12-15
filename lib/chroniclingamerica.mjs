// Chronicling America (Library of Congress): US newspapers 1736-1963 with searchable text.
// Search adapter, plus page downloads. Doc: skills/research-method/chroniclingamerica.md
import * as polite from './polite.mjs';

export const SITE = 'chroniclingamerica';
export const BLOCK_MINUTES = 60;
const LOC = 'https://www.loc.gov';

export const client = ({ fetch } = {}) => polite.client({ fetch, keyOf: () => SITE, name: () => 'Library of Congress', blockMinutes: BLOCK_MINUTES });
export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, BLOCK_MINUTES, 'Library of Congress');

// Search options -> the loc.gov collection search URL (JSON).
// o: { words, state, from, to, paper, count, page }
export function searchUrl(o, base = LOC) {
  if (!o.words) throw new Error('Give words to search for');
  const count = Math.min(Number(o.count ?? 10), 100);
  const page = Number(o.page ?? 1);
  if (!(count >= 1) || !(page >= 1)) throw new Error('--count and --page take numbers from 1');
  for (const k of ['from', 'to']) if (o[k] && !/^\d{4}(-\d{2}-\d{2})?$/.test(o[k])) throw new Error(`--${k} takes a year or YYYY-MM-DD (got ${o[k]})`);
  if (o.paper && !/^s[nf]\s?\d+$/i.test(o.paper)) throw new Error(`--paper takes a paper's LCCN, like sn12345678 (got ${o.paper})`);
  const q = new URLSearchParams({ q: o.words, fo: 'json', c: String(count), sp: String(page), at: 'results,pagination' });
  if (o.from || o.to) q.set('dates', `${o.from ?? '1736'}/${o.to ?? '1963'}`);
  const fa = [];
  if (o.state) fa.push(`location_state:${o.state.toLowerCase()}`);
  if (o.paper) fa.push(`number_lccn:${o.paper.replace(/\s/g, '').toLowerCase()}`);
  if (fa.length) q.set('fa', fa.join('|'));
  return `${base}/collections/chronicling-america/?${q}`;
}

// A page reference: LCCN/DATE/ed-N/IMAGE, or a loc.gov resource link with ?sp=IMAGE, or an old
// chroniclingamerica.loc.gov link (…/lccn/LCCN/DATE/ed-N/seq-IMAGE/). Image may be missing (whole issue).
export function pageRef(s) {
  const t = String(s ?? '').trim();
  let m = /^(s[nf]\d+)\/(\d{4}-\d{2}-\d{2})\/ed-(\d+)(?:\/(\d+))?\/?$/i.exec(t);
  if (m) return { lccn: m[1].toLowerCase(), date: m[2], ed: Number(m[3]), image: m[4] ? Number(m[4]) : null };
  m = /loc\.gov\/(?:resource|item)\/(s[nf]\d+)\/(\d{4}-\d{2}-\d{2})\/ed-(\d+)\/?(?:\?(.*))?$/i.exec(t);
  if (m) {
    const sp = new URLSearchParams(m[4] ?? '').get('sp');
    return { lccn: m[1].toLowerCase(), date: m[2], ed: Number(m[3]), image: sp ? Number(sp) : null };
  }
  m = /chroniclingamerica\.loc\.gov\/lccn\/(s[nf]\d+)\/(\d{4}-\d{2}-\d{2})\/ed-(\d+)(?:\/seq-(\d+))?/i.exec(t);
  if (m) return { lccn: m[1].toLowerCase(), date: m[2], ed: Number(m[3]), image: m[4] ? Number(m[4]) : null };
  throw new Error(`Not a newspaper page: ${s}. Give LCCN/DATE/ed-N/IMAGE, as search printed it`);
}

export const refText = r => `${r.lccn}/${r.date}/ed-${r.ed}${r.image ? `/${r.image}` : ''}`;
export const volumeOf = r => `${r.lccn}_${r.date}_ed-${r.ed}`;
export const viewerUrl = r => `${LOC}/resource/${r.lccn}/${r.date}/ed-${r.ed}/${r.image ? `?sp=${r.image}` : ''}`;
export const pageJsonUrl = (r, base = LOC) => `${base}/resource/${r.lccn}/${r.date}/ed-${r.ed}/?fo=json&sp=${r.image ?? 1}`;

// IIIF image service (from any image URL on tile.loc.gov) -> the full-size JPEG.
export function fullImage(u) {
  const m = /^(https?:\/\/[^?#]*?\/image-services\/iiif\/[^/]+)(?:\/|$)/.exec(String(u ?? ''));
  return m ? `${m[1]}/full/full/0/default.jpg` : null;
}

// One search answer -> { total, hits: [{ ref, date, paper, image, url, snippetUrl }] }
export function hits(j) {
  const p = j.pagination ?? {};
  const out = [];
  for (const r of j.results ?? []) {
    let ref;
    try { ref = pageRef(r.id ?? r.url); } catch { continue; }
    const paper = /of (.+), [A-Z][a-z]+ \d{1,2}, \d{4}$/.exec(r.title ?? '')?.[1] ?? (r.partof_title ?? [])[0] ?? '';
    out.push({ ref: refText(ref), date: r.date ?? ref.date, paper, image: ref.image, url: viewerUrl(ref), snippetUrl: r.word_coordinates_url ?? null });
  }
  return { total: p.of ?? p.total ?? out.length, hits: out };
}

// The word-coordinates answer -> { snippet, boxes: [[x0,y0,x1,y1] fractions] }
export function snippet(j) {
  const v = Object.values(j ?? {})[0];
  if (!v) return { snippet: '', boxes: [] };
  const w = Number(v.width), h = Number(v.height);
  const r = x => Math.round(x * 1000) / 1000;
  const boxes = [];
  for (const list of Object.values(v.searchTerms ?? {})) {
    for (const [x, y, bw, bh] of list) if (w && h) boxes.push([r(x / w), r(y / h), r((x + bw) / w), r((y + bh) / h)]);
  }
  const text = String(v.relevant_snippet ?? '').replace(/\[\[tag\]\]/g, '[[').replace(/\[\[\/tag\]\]/g, ']]').replace(/\s+/g, ' ').trim();
  return { snippet: text, boxes };
}

// A page's resource JSON -> its full-size image URL and some facts.
export function page(j) {
  const files = j.page ?? [];
  const jp2 = files.find(f => /jp2/.test(f.mimetype ?? '')) ?? files.find(f => f.info);
  const img = fullImage(jp2?.info ?? '') ?? fullImage(j.resource?.image ?? '');
  return {
    image: img,
    images: j.resource?.segment_count ?? j.pagination?.of ?? null,
    title: j.item?.title ?? '',
    segment: j.segment_id ?? null,
  };
}

// Word coordinates for one page and some words.
export const wordsUrl = (segment, words) => `https://tile.loc.gov/text-services/word-coordinates-service?${new URLSearchParams({ segment, format: 'alto_xml', q: words, relevant_snippet: '1' })}`;
