// Arkivalieronline (Danish National Archives, Rigsarkivet): parish registers, censuses and more, free
// with no sign-in. Image adapter: lists a volume's images and downloads them.
// Doc: skills/research-method/arkivalieronline.md
import * as polite from './polite.mjs';

export const SITE = 'arkivalieronline';
export const WEB = 'https://arkivalieronline.rigsarkivet.dk';
export const API = 'https://api.rigsarkivet.dk/ao/v1/billedviser';
const BLOCK_MINUTES = 30;

export const client = ({ fetch } = {}) => polite.client({ fetch, keyOf: () => SITE, name: () => 'Arkivalieronline', blockMinutes: BLOCK_MINUTES });
export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, BLOCK_MINUTES, 'Arkivalieronline');
export const lock = () => polite.lock(SITE, 'Arkivalieronline');

// Collections that list parishes the same way (a county and a parish picker).
export const COLLECTIONS = { 5: 'Parish registers, all of Denmark (kirkebøger)', 47: 'Parish registers, South Jutland', 3: 'Person registers, South Jutland', 12: 'Civil marriages (borgerlige vielser)' };

export const collectionUrl = (c, base = WEB) => `${base}/da/geo/geo-collection/${c}`;
export const seriesUrl = (c, ngId, base = WEB) => `${base}/da/geo/archive-series/${c}/${ngId}`;
export const volumesUrl = (q, base = API) => `${base}/indeks-top?${new URLSearchParams(q)}`;
export const imagesUrl = (bsid, base = API) => `${base}/billed-reference-lister?bsid=${bsid}`;
export const describeUrl = (q, base = API) => `${base}/ep-beskrivelse?${new URLSearchParams({ ...q, Sprog: 'da' })}`;
export const viewerUrl = (bsid, imageId) => `${WEB}/da/billedviser?bsid=${bsid}${imageId ? `#${bsid},${imageId}` : ''}`;

// The parish list embedded in a collection page: var data = [{"Amt", "Arkivskaber", "NgId"}, ...];
export function parishList(html) {
  const m = /var data = (\[[\s\S]*?\]);/.exec(html);
  if (!m) throw new Error('Arkivalieronline: no parish list on this page (the site may have changed)');
  return JSON.parse(m[1]).map(d => ({ county: d.Amt, parish: d.Arkivskaber, id: d.NgId }));
}

// Lowercase, no accents, aa = å, so "Aarhus" finds "Århus".
export const fold = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/aa/g, 'a');

// Parishes whose name (or county) has a word starting with each word of the query. One line per parish, counties merged.
export function findParishes(list, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const byId = new Map();
  for (const p of list) {
    const hay = fold(`${p.parish} ${p.county}`).split(/[^a-z0-9æø]+/).filter(Boolean);
    if (!words.every(w => hay.some(h => h.startsWith(w)))) continue;
    const seen = byId.get(p.id);
    if (seen) { if (!seen.counties.includes(p.county)) seen.counties.push(p.county); } else byId.set(p.id, { id: p.id, parish: p.parish, counties: [p.county] });
  }
  return [...byId.values()].sort((a, b) => a.parish.localeCompare(b.parish, 'da'));
}

const unescape = s => String(s).replace(/&aring;/g, 'å').replace(/&Aring;/g, 'Å').replace(/&aelig;/g, 'æ').replace(/&AElig;/g, 'Æ')
  .replace(/&oslash;/g, 'ø').replace(/&Oslash;/g, 'Ø').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).trim();

// A parish's register series (HTML fragment) -> [{ epid, title, note }]
export function seriesList(html) {
  const out = [];
  const re = /data-epid="(\d+)"[\s\S]*?<a [^>]*>([^<]*)<\/a>\s*<span[^>]*>([\s\S]*?)<\/span>/g;
  for (let m; (m = re.exec(html));) out.push({ epid: Number(m[1]), title: unescape(m[2]), note: unescape(m[3].replace(/<[^>]+>/g, '')) });
  return out;
}

// A viewer link, "epid=N", "bsid=N", or a bare number (taken as a register id, epid) -> { epid } or { bsid }.
export function viewerRef(s, bare = 'epid') {
  const t = String(s ?? '').trim();
  const b = /[?&#]bsid=(\d+)/.exec(t) ?? /^bsid[=:](\d+)$/.exec(t);
  if (b) return { bsid: b[1] };
  const e = /[?&]epid=(\d+)/.exec(t) ?? /^epid[=:](\d+)$/.exec(t);
  if (e) return { epid: e[1] };
  if (/^\d+$/.test(t)) return { [bare]: t };
  throw new Error(`Not an Arkivalieronline register or volume: ${s}. Give a viewer link, epid=N or bsid=N`);
}

// indeks-top answer -> [{ bsid, title }]
export const volumeList = j => [j].flat().filter(Boolean).map(v => ({ bsid: Number(v.key), title: unescape(v.title ?? '') }));

// billed-reference-lister answer -> { urls (index n-1 = image n), ids }
export function imageList(j) {
  const urls = (j.SA_URLs ?? []).map(u => (u.startsWith('//') ? `https:${u}` : u));
  const ids = (j.SA_GUIDs ?? []).map(g => String(g).split(',')[1] ?? '');
  if (!urls.length) throw new Error('Arkivalieronline: no images in this volume');
  return { urls, ids };
}

// ep-beskrivelse answer -> "Parish: Series"
export const describe = j => [j].flat().filter(Boolean).map(d => [d.Arkivskaber, d.Arkivserie].filter(Boolean).join(': ')).join('; ');
