// Ellis Island (Statue of Liberty & Ellis Island Foundation): US arrival records and manifest pages, from
// FamilySearch through the Foundation's site. Command-line version of browser/ellisisland.js.
// Doc: skills/research-method/ellisisland.md
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as polite from './polite.mjs';

export const SITE = 'ellisisland';
export const NAME = 'the Ellis Island site';
const WWW = 'https://www.statueofliberty.org';
const AJAX = WWW + '/wp-admin/admin-ajax.php';
const FS = 'https://www.familysearch.org/ark:/61903/';
const DAS = 'https://sg30p0.familysearch.org/service/records/storage/dascloud/das/v2/';

export const refuseIfBlocked = () => polite.refuseIfBlocked(SITE, 30, NAME);

// ---- ids ----
export function passengerId(v) {
  const s = String(v ?? '').trim();
  const m = /^[A-Z0-9]{4}-[A-Z0-9]{2,4}$/i.exec(s) ? [, s] : /[?&]id=([A-Z0-9-]+)/i.exec(s) || /ark:\/61903\/1:1:([A-Z0-9-]+)/i.exec(s);
  if (!m) throw new Error(`Not a passenger id or arrival-details link: ${v}`);
  return m[1].toUpperCase();
}
export function imageId(v) {
  const m = /3:1:([A-Z0-9-]+)/i.exec(String(v ?? ''));
  if (!m) throw new Error(`Not a manifest image id (3:1:...) or link: ${v}`);
  return '3:1:' + m[1].toUpperCase();
}
export const detailsLink = id => `${WWW}/arrival-details/?id=${id}`;

// ---- the search form ----
// o: { last, first, exactFirst, exactLast, sex, bornFrom, bornTo, from, to, state, residence, ship, filter: ['field=value'], page, count }
export function searchForm(o) {
  const last = String(o.last ?? '').trim();
  if (last.length < 2) throw new Error('Give a last name (2 letters or more)');
  const page = Number(o.page ?? 1), count = Math.min(Number(o.count ?? 20), 100);
  if (!(page >= 1) || !(count >= 1)) throw new Error('--page and --count take numbers from 1');
  const f = [['action', 'passenger_search_api'], ['search_type', 'passenger'], ['page', String(page)], ['page_size', String(count)], ['last_name', last]];
  if (o.first) f.push(['first_name', String(o.first).trim()]);
  if (o.exactFirst) f.push(['exact_match_first', 'on']);
  if (o.exactLast) f.push(['exact_match_last', 'on']);
  if (o.sex) {
    const s = { male: 'Male', female: 'Female' }[String(o.sex).toLowerCase()];
    if (!s) throw new Error('--sex takes male or female');
    f.push(['sex', s]);
  }
  const year = (k, v) => { if (!/^\d{4}$/.test(String(v))) throw new Error(`--${k} takes a year (got ${v})`); return String(v); };
  if (o.bornFrom || o.bornTo) f.push(['birth_year_from', o.bornFrom ? year('born-from', o.bornFrom) : '1720'], ['birth_year_to', o.bornTo ? year('born-to', o.bornTo) : '1974']);
  if (o.from || o.to) f.push(['arrival_year_from', o.from ? year('from', o.from) : '1790'], ['arrival_year_to', o.to ? year('to', o.to) : '1974']);
  for (const [k, p] of [['state', 'arrival_location_us'], ['residence', 'residence_place'], ['ship', 'ship_name']]) if (o[k]) f.push([p, String(o[k]).trim()]);
  for (const x of [].concat(o.filter ?? [])) {
    const m = /^([\w()]+)=(.+)$/.exec(x);
    if (!m) throw new Error(`--filter takes FIELD=VALUE as facets printed it (got ${x})`);
    f.push([`facets[${m[1]}][]`, m[2]]);
  }
  return f;
}

// ---- answers ----
export const hits = j => ({
  total: Number(j.data?.total ?? 0),
  hits: (j.data?.results ?? j.data?.passengers ?? []).map(x => ({
    id: x.id, name: x.name ?? '', arrived: x.formatted_arrival_date || x.arrival_date || '', residence: x.residence_place ?? '',
    collection: x.arrival_collection ?? '', location: x.arrival_location ?? '',
  })),
});

export function facets(j) {
  const flat = (list, group) => (list ?? []).flatMap(v => {
    const label = v.label ?? v.displayName ?? '';
    return [{ label, value: v.value ?? v.query ?? v.params ?? '', count: Number(v.count ?? 0), ...(group ? { group } : {}) }, ...flat(v.facets, label)];
  }).filter(v => v.count > 0);
  return (j.data?.facets ?? []).map(f => ({ field: f.field, name: f.name ?? '', values: flat(f.values) }));
}

const KNOWN = {
  name: 'full_name', sex: 'sex', age: 'age', born: 'birth_year', arrived: 'arrival_date', location: 'arrival_location',
  residence: 'residence_place', nationality: 'nationality', marital: 'marital_status', ship: 'ship_name', departure: 'departure_port',
  line: 'line_number', frame: 'frame', imageRef: 'image_reference', collection: 'arrival_collection',
};
export function passenger(j, id) {
  const p = j.data?.data ?? {};
  const out = { id };
  for (const [k, f] of Object.entries(KNOWN)) out[k] = String(p[f] ?? '').trim();
  const used = new Set([...Object.values(KNOWN), 'id', 'passenger_id', 'given_name', 'surname', 'image_ark_url', 'formatted_arrival_date', 'certificate_arrival_date', 'film_number']);
  out.other = Object.fromEntries(Object.entries(p).filter(([k, v]) => !used.has(k) && String(v ?? '').trim()));
  out.image = p.image_ark_url ? imageId(p.image_ark_url) : null;
  out.record = FS + '1:1:' + id;
  out.link = detailsLink(id);
  return out;
}

const unescape = s => s.replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// The text version of one manifest page (HTML) -> [{ id, name, arrived, residence }]
export function pageList(html) {
  const span = (row, cls) => unescape((new RegExp(`class="[^"]*\\b${cls}\\b[^"]*"[^>]*>([^<]*)<`).exec(row)?.[1] ?? '').replace(/\s+/g, ' ').trim());
  return [...String(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(m => m[1]).filter(r => /passenger-name/.test(r)).map(r => ({
    id: /arrival-details\/\?id=([A-Z0-9-]+)/i.exec(r)?.[1] ?? null,
    name: span(r, 'passenger-name'), arrived: span(r, 'arrival-year'), residence: span(r, 'residence-place'),
  }));
}

// An image list answer -> { total, images: [{ n, image }], key } (key: the FamilySearch key in the thumbnail links)
export function images(j) {
  const list = j.data?.images ?? [];
  const key = list.map(x => /[?&]access_token=([^&"]+)/.exec(x.thumbnailUrl ?? '')?.[1]).find(Boolean) ?? null;
  return {
    total: Number(j.data?.total_results ?? 0),
    images: list.map(x => ({ n: Number(x.image_number), image: imageId(x.arkUrl) })),
    key: key ? decodeURIComponent(key) : null,
  };
}

// "18 December 1898" -> "1898-12-18"; anything else as it is.
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export function isoDate(s) {
  const m = /^(\d{1,2}) ([A-Za-z]+) (\d{4})$/.exec(String(s ?? '').trim());
  const k = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  return k >= 0 ? `${m[3]}-${String(k + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` : String(s ?? '').trim();
}
// One archive volume per ship arrival: "La Bretagne", "18 December 1898" -> "La-Bretagne-1898-12-18".
export const volumeOf = p => [p.ship, isoDate(p.arrived)].filter(Boolean).join('-').replace(/[^A-Za-z0-9.]+/g, '-').replace(/^-+|-+$/g, '') || 'unknown';

// ---- the session: a cookie, the site's token, POSTs ----
export function session({ fetch: f = globalThis.fetch } = {}) {
  let cookie = '', nonce = null, key = null;
  const target = url => {
    const base = process.env.AGENTREE_TEST_BASE;
    return base ? base + new URL(url).pathname + new URL(url).search : url;
  };
  const blocked = who => {
    polite.block(SITE);
    return new polite.RateLimited(`${who} answered 429 (too many requests). Blocked for 30 minutes; then try one request before any batch.`);
  };
  async function post(data, { html = false } = {}) {
    const body = new URLSearchParams(data);
    const r = await f(target(AJAX), { method: 'POST', headers: { 'User-Agent': polite.USER_AGENT, ...(cookie ? { Cookie: cookie } : {}) }, body });
    if (r.status === 429) throw blocked(NAME);
    const set = r.headers?.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map(c => c.split(';')[0]).join('; ');
    if (!r.ok) throw new Error(`${NAME}: HTTP ${r.status}`);
    const t = await r.text();
    if (html) return t;
    try { return JSON.parse(t); } catch {
      throw new Error(`${NAME} answered a web page, not data${/Just a moment|challenge-platform|captcha/i.test(t) ? ' (a bot check: stop and tell the user, don\'t try to get around it)' : ''}`);
    }
  }
  const fresh = async () => {
    const j = await post([['action', 'passenger_refresh_nonce']]);
    nonce = j?.data?.nonce ?? null;
    if (!nonce) throw new Error(`${NAME} gave no security token`);
  };
  // Calls one of the site's actions with its token; fetches the token again once if the site says it is stale.
  async function ajax(fields, opts) {
    if (!nonce) await fresh();
    const withNonce = () => [...fields, ['nonce', nonce]];
    let j = await post(withNonce(), opts);
    if (j && typeof j === 'object' && !j.success && /invalid security token|nonce expired/i.test(JSON.stringify(j.data ?? ''))) {
      await polite.sleep(1000);
      await fresh();
      j = await post(withNonce(), opts);
    }
    return j;
  }
  const ok = (j, what) => {
    if (j?.success) return j;
    throw new Error(`${NAME} could not ${what}: ${j?.data?.message ?? j?.data ?? 'no answer'}`);
  };
  return {
    ajax,
    async search(o) { return ok(await ajax(searchForm(o)), 'search'); },
    async passenger(id) {
      const j = await ajax([['action', 'passenger_details_page'], ['passenger_id', id]]);
      if (!j?.success && [400, 404].includes(j?.data?.response_code)) return null;
      return ok(j, 'read the passenger');
    },
    async page(img) {
      return ajax([['action', 'get_arrival_records_text_version'], ['records_ark_url', `https://www.familysearch.org/platform/records/images/${img}/records`]], { html: true });
    },
    // The 7 images centred on image n (or around the given image when n is missing). The site needs this
    // session to have opened a passenger on the same film first (passenger()), or it answers "Waypoint URL Empty".
    async images(img, n) {
      const j = ok(await ajax([['action', 'get_passenger_images'], ['passenger_data', FS + img], ...(n == null ? [['initial_load', 'true']] : [['offset', String(n - 1)]])]), 'list the images');
      const r = images(j);
      if (r.key) key = r.key;
      return r;
    },
    // Saves image `img` to out: full size from FamilySearch with the key, else the site's own smaller image.
    // Returns 'ok', 'ok (small)', 'exists' or a problem; throws RateLimited on a 429.
    async save(img, out) {
      if (existsSync(out) && statSync(out).size > 0) return 'exists';
      let bytes = null, small = false;
      if (key) {
        const r = await f(target(`${DAS}${img}/dist.jpg?access_token=${encodeURIComponent(key)}`), { headers: { 'User-Agent': polite.USER_AGENT } });
        if (r.status === 429) throw blocked('FamilySearch');
        if (r.ok && /^image\//.test(r.headers?.get?.('content-type') ?? '')) bytes = Buffer.from(await r.arrayBuffer());
        else key = null;
      }
      if (!bytes) {
        const j = await ajax([['action', 'get_full_image_url'], ['ark_url', FS + img]]);
        const m = /^data:image\/[\w+.-]+;base64,(.+)$/.exec(j?.data?.full_image_url ?? '');
        if (!j?.success || !m) return 'no image';
        bytes = Buffer.from(m[1], 'base64');
        small = true;
      }
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out + '.part', bytes);
      renameSync(out + '.part', out);
      return small ? 'ok (small)' : 'ok';
    },
  };
}
