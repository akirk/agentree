// FamilySearch adapter: film and waypoint image lists, image downloads, name-index search.
// Doc: skills/research-method/familysearch.md. Uses the user's own signed-in session token.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { expandHome } from './config.mjs';
import { safari } from './safari.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
export const USER_AGENT = `agentree/${pkg.version} (personal genealogy research; small batches with pauses)`;
// FamilySearch's firewall blocks the image-data call from the agentree user agent, so that one call sends a browser's.
export const BROWSER_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

export const HOSTS = {
  site: process.env.AGENTREE_FS_SITE ?? 'https://www.familysearch.org',
  images: process.env.AGENTREE_FS_IMAGES ?? 'https://sg30p0.familysearch.org',
};
export const STATE_DIR = process.env.AGENTREE_STATE ?? join(homedir(), '.agentree');
const BLOCK_MINUTES = 30;

export const arkOf = s => { const m = /(3:1:[^?/\s"]+)/.exec(String(s)); return m ? m[1] : null; };
export const dgsNum = d => { const s = String(d).replace(/\D/g, ''); return s.length < 9 ? s.padStart(9, '0') : s; };
export const filmId = d => String(d).replace(/\D/g, '').replace(/^0+/, '');

// ---- state: token, 429 block, one-download lock ----
const stateFile = name => join(STATE_DIR, name);

export function tokenFile(cfg) {
  return cfg?.tokenFile ? expandHome(cfg.tokenFile) : stateFile('familysearch-token');
}
// A token as pasted or saved: the bare value, or "fssessionid=value; ..." from a cookie string. Null if it isn't one.
export function cleanToken(s) {
  const t = String(s ?? '').trim();
  const v = (/(?:^|;\s*)fssessionid=([^;\s]+)/.exec(t) || [])[1] ?? t;
  return /^[^\s;=]{8,}$/.test(v) ? v : null;
}
export function readToken(file) {
  if (!existsSync(file)) return null;
  return readFileSync(file, 'utf8').trim() || null;
}
export function writeToken(file, tok) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, tok + '\n', { mode: 0o600 });
  chmodSync(file, 0o600);
}

// Copies the fssessionid cookie from a signed-in familysearch.org tab in the user's own Safari (macOS),
// not the Safari MCP server's automated copies. Needs Develop > "Allow JavaScript from Apple Events".
export function tokenFromSafari() {
  try {
    return safari().inTab('familysearch.org', "(document.cookie.match(/fssessionid=([^;]+)/)||[])[1]||''") || null;
  } catch {
    return null;
  }
}

export function blockedUntil() {
  const f = stateFile('familysearch-429');
  if (!existsSync(f)) return null;
  const until = statSync(f).mtimeMs + BLOCK_MINUTES * 60000;
  return until > Date.now() ? new Date(until) : null;
}
function block() {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(stateFile('familysearch-429'), new Date().toISOString() + '\n');
}

// One FamilySearch download at a time on this machine. Returns a release function, or throws.
export function lock() {
  mkdirSync(STATE_DIR, { recursive: true });
  const f = stateFile('familysearch.lock');
  if (existsSync(f)) {
    const pid = Number(readFileSync(f, 'utf8'));
    let alive = false;
    try { process.kill(pid, 0); alive = true; } catch {}
    if (alive && pid !== process.pid) throw new Error(`another FamilySearch download is running (pid ${pid}); run one at a time`);
  }
  writeFileSync(f, String(process.pid));
  return () => rmSync(f, { force: true });
}

// ---- client ----
const SIGN_IN = 'Sign in at familysearch.org, then either keep a Safari tab open (Develop > Allow JavaScript from Apple Events on), ' +
  'or in any browser run agentree.fs.saveToken() in the tab and then familysearch.mjs token download.';
export class RateLimited extends Error {}
export class SignedOut extends Error {}

// opts: tokenFile, refresh (() => token | null; default Safari), fetch (for tests).
export function client({ tokenFile: tf, refresh = tokenFromSafari, fetch: f = globalThis.fetch } = {}) {
  let tok = readToken(tf);
  async function call(url, init = {}) {
    for (let attempt = 1; ; attempt++) {
      if (!tok) {
        tok = refresh();
        if (tok) writeToken(tf, tok);
        else throw new SignedOut(`no FamilySearch token. ${SIGN_IN}`);
      }
      const headers = typeof init.headers === 'function' ? init.headers(tok) : init.headers;
      const r = await f(url, { ...init, headers: { 'User-Agent': USER_AGENT, Authorization: `Bearer ${tok}`, ...headers } });
      if (r.status === 401 && attempt === 1) { tok = null; continue; }
      if (r.status === 401) throw new SignedOut(`FamilySearch says signed out (401). ${SIGN_IN}`);
      if (r.status === 429) { block(); throw new RateLimited(`FamilySearch answered 429 (too many requests). Blocked for ${BLOCK_MINUTES} minutes; then test one image before any batch.`); }
      return r;
    }
  }
  const json = async (url, init) => {
    const r = await call(url, init);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  };
  // The viewer's image-data call. On a refused image it answers 403 with the roles that would be allowed.
  // It ignores the Bearer token and takes the session cookie instead; see BROWSER_USER_AGENT for the user agent.
  const imageData = async ark => {
    const r = await call(`${HOSTS.site}/search/filmdatainfo/image-data`, {
      method: 'POST',
      headers: t => ({ 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': BROWSER_USER_AGENT, Cookie: `fssessionid=${t}` }),
      body: JSON.stringify({ type: 'image-data', args: { imageURL: `${HOSTS.site}/ark:/61903/${ark}`, state: { imageOrFilmUrl: `/ark:/61903/${ark}`, viewMode: 'i', selectedImageIndex: -1 }, locale: 'en' } }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && r.status !== 403) throw new Error(`${ark}: HTTP ${r.status}`);
    return { status: r.status, j };
  };
  return {
    // Image ARKs of a film, in order (line n = image n).
    async film(dgs) {
      const j = await json(`${HOSTS.site}/search/filmdatainfo/film-data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ type: 'film-data', args: { dgsNum: dgsNum(dgs), state: {}, locale: 'en' } }),
      });
      return (j.images ?? []).map(arkOf).filter(Boolean);
    },
    // A waypoint's sub-waypoints [{title, id}] and image ARKs (all pages of 1000).
    async waypoint(id, collection) {
      const children = [];
      const arks = [];
      for (let start = 0; ; start += 1000) {
        const j = await json(`${HOSTS.site}/platform/records/waypoints/${id}?cc=${collection}&start=${start}&count=1000`, { headers: { Accept: 'application/x-fs-v1+json' } });
        const sd = j.sourceDescriptions ?? [];
        for (const s of sd) {
          const about = s.about ?? '';
          if (/waypoints\//.test(about) && start === 0) children.push({ title: s.titles?.[0]?.value ?? '', id: about.replace(/.*waypoints\//, '').replace(/\?.*/, '') });
          const a = arkOf(about);
          if (a) arks.push(a);
        }
        if (sd.filter(s => arkOf(s.about)).length < 1000) break;
      }
      return { children, arks };
    },
    // Saves one image; returns 'ok', 'exists' or 'HTTP <code>'.
    async image(ark, out) {
      if (existsSync(out) && statSync(out).size > 0) return 'exists';
      const r = await call(`${HOSTS.images}/service/records/storage/dascloud/das/v2/${ark}/dist.jpg?proxy=true`);
      if (!r.ok) return `HTTP ${r.status}`;
      mkdirSync(dirname(out), { recursive: true });
      const tmp = out + '.part';
      writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
      renameSync(tmp, out);
      return 'ok';
    },
    // Fields of FamilySearch's image-data record for an ARK whose names mention dgs (film), index or title:
    // [[path, value], ...]. Read the film number and image index from them.
    // A refused image throws with who may see it.
    async info(ark) {
      const { status, j } = await imageData(ark);
      if (status === 403) {
        const { text } = accessOf(status, j);
        throw new Error(Object.values(NOT_AN_ANSWER).includes(text) ? `${ark}: HTTP 403, ${text}` : `${ark}: refused (HTTP 403). Access: ${text}`);
      }
      return scalarPaths(j).filter(([p]) => /dgs|index|title/i.test(p.split('.').pop())).slice(0, 40);
    },
    // Who may see one image: { status, roles, viewOnly, text }. One call, no download.
    async access(ark) {
      const { status, j } = await imageData(ark);
      return accessOf(status, j);
    },
    // Name-index search. query: FamilySearch q.* parameters, e.g. "q.surname=Rossi&q.givenName=Anna".
    // Returns { total, rows: [{ people, ark }] }; place keeps rows whose facts mention it.
    async search(query, { collection, place, count = 100 } = {}) {
      const j = await json(`${HOSTS.site}/service/search/hr/v2/personas?${query}${collection ? `&f.collectionId=${collection}` : ''}&count=${count}`, { headers: { Accept: 'application/json' } });
      const rows = [];
      for (const e of j.entries ?? []) {
        const g = e.content?.gedcomx ?? {};
        const persons = g.persons ?? [];
        if (place && !persons.some(p => (p.facts ?? []).some(f => String(f.place?.original ?? '').toLowerCase().includes(place.toLowerCase())))) continue;
        const people = persons.map(p => {
          const n = p.names?.[0]?.nameForms?.[0]?.fullText ?? '?';
          const facts = (p.facts ?? []).map(f => `${String(f.type ?? '').split('/').pop()}:${f.date?.original ?? ''}`).join(',');
          return facts ? `${n} [${facts}]` : n;
        });
        rows.push({ people, ark: (g.sourceDescriptions ?? []).map(s => arkOf(s.about)).find(Boolean) ?? null });
      }
      return { total: j.results ?? rows.length, rows };
    },
    // Catalog titles for a place: [{ title, id }] (id like "koha:123456").
    async catalog(place) {
      const j = await json(`${HOSTS.site}/service/search/catalog/v3/search?count=50&query=${encodeURIComponent(catalogQuery(place))}`, { headers: { Accept: 'application/json' } });
      return (j.searchHits ?? []).map(h => h.metadataHit?.metadata).filter(Boolean)
        .map(m => ({ title: texts(m.title).join(' '), id: String(texts(m.identifier)[0] ?? '').replace(/^.*\/item\//, '') }));
    },
    // Films of a catalog item: [{ film, text }] (film = digital film number).
    async item(id) {
      const j = await json(`${HOSTS.site}/service/search/catalog/item/${String(id).replace(/[^A-Za-z0-9:_-]/g, '')}`, { headers: { Accept: 'application/json' } });
      return withKey(j, 'digital_film_no').map(o => ({ film: String(o.digital_film_no), text: o.text ?? '' }));
    },
  };
}

// Access levels, worded for the coverage file's "Not online" Access column so they can be searched.
export const ACCESS = {
  open: 'Open online',
  affiliate: 'Affiliate library OK',
  centerOrMember: 'FamilySearch Center or member',
  center: 'FamilySearch Center only',
  member: 'Church member only',
  staff: 'Staff only',
};
// Plain level from the roles FamilySearch says would be allowed (Crx and Themis forms come in pairs).
// CrxRoleAnyone shows up on images that download fine, so it means open.
export function accessLevel(roles = [], viewOnly = false) {
  const r = new Set(roles.map(x => String(x).replace(/^(Crx|Themis)Role/, '')));
  let t;
  if (!r.size || r.has('Anyone')) t = ACCESS.open;
  else if (r.has('Affiliate')) t = ACCESS.affiliate;
  else if (r.has('Fhlc') && r.has('LdsMember')) t = ACCESS.centerOrMember;
  else if (r.has('Fhlc')) t = ACCESS.center;
  else if (r.has('LdsMember')) t = ACCESS.member;
  else if ([...r].every(x => x === 'PipelineOperator')) return ACCESS.staff;
  else return `Restricted (roles: ${[...new Set(roles)].join(', ')})`;
  return viewOnly ? `${t}, view only` : t;
}
export const NOT_AN_ANSWER = {
  firewall: "blocked by FamilySearch's firewall (not an access answer)",
  signedOut: 'signed-out answer; token not accepted (not an access answer)',
};
// Reads an image-data answer: failedRoles, and allowDownload=false in the rights URL (view only).
// A firewall block, or a 403 that fails only the *Anyone roles (the call wasn't seen as signed in), is not an access level.
export function accessOf(status, j) {
  if (status === 403 && (String(j?.errorCode) === '15' || /blocked by our security service/i.test(String(j?.description ?? ''))))
    return { status, roles: [], viewOnly: false, text: NOT_AN_ANSWER.firewall };
  const rights = JSON.stringify(j ?? {}).match(/accessControl\?[^"]*/g) ?? [];
  const viewOnly = rights.some(s => /[?&]allowDownload=false/.test(s));
  let roles = [];
  if (status === 403) {
    roles = j?.error?.failedRoles ?? [];
    if (!roles.length) roles = rights.flatMap(s => [...s.matchAll(/[?&]failedRole=([^&]*)/g)].flatMap(m => decodeURIComponent(m[1]).split(','))).filter(Boolean);
  }
  const onlyAnyone = roles.length && roles.every(x => /^(Crx|Themis)RoleAnyone$/.test(String(x)));
  const text = status === 403 && !roles.length ? 'Restricted (no reason given)'
    : status === 403 && onlyAnyone ? NOT_AN_ANSWER.signedOut
    : accessLevel(roles, viewOnly);
  return { status, roles, viewOnly, text };
}
// Looks up access for each ARK, one call at a time with pauseSeconds between. Stops at a 429 or sign-out.
// Returns { results: [{ ark, text, status }], stopped }.
export async function checkAccess(fs, arks, { pauseSeconds = 10, pauseFirst = false, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const results = [];
  for (let i = 0; i < arks.length; i++) {
    if (i > 0 || pauseFirst) await sleep(pauseSeconds * 1000);
    try {
      const a = await fs.access(arks[i]);
      results.push({ ark: arks[i], text: a.text, status: a.status });
    } catch (e) {
      if (e instanceof RateLimited || e instanceof SignedOut) return { results, stopped: e.message };
      results.push({ ark: arks[i], text: `lookup failed: ${e.message}`, status: null });
    }
  }
  return { results };
}

// Catalog query for a place. A name with spaces must be quoted, or only its first word is the place.
export function catalogQuery(place) {
  const p = String(place).trim().replace(/^"(.*)"$/, '$1');
  return '+place:' + (/\s/.test(p) ? `"${p}"` : p);
}
// Catalog fields come as one { value } or a list of them.
const texts = x => [].concat(x ?? []).map(v => (v && typeof v === 'object' ? v.value : v)).filter(v => v != null);
// Every object in a JSON value that has key k.
function withKey(o, k, out = []) {
  if (o && typeof o === 'object') {
    if (!Array.isArray(o) && k in o) out.push(o);
    for (const v of Object.values(o)) withKey(v, k, out);
  }
  return out;
}

// Every scalar in a JSON value as [dotted.path, value].
function scalarPaths(o, path = '') {
  if (o === null || typeof o !== 'object') return [[path, o]];
  return Object.entries(o).flatMap(([k, v]) => scalarPaths(v, path ? `${path}.${k}` : k));
}

// Downloads image numbers `nums` of a list into dir as <prefix>-<n>.jpg: batchSize at a time,
// pauseSeconds between batches. Stops at the first 429. onProgress(n, status) per image.
export async function download(fs, arks, nums, dir, prefix, { batchSize = 3, pauseSeconds = 10, onProgress = () => {}, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const res = { ok: [], exists: [], failed: [] };
  for (let i = 0; i < nums.length; i += batchSize) {
    const batch = nums.slice(i, i + batchSize);
    const out = await Promise.allSettled(batch.map(n => {
      const ark = arks[n - 1];
      if (!ark) return Promise.resolve('not in the image list');
      return fs.image(ark, join(dir, `${prefix}-${n}.jpg`));
    }));
    let stop = null;
    out.forEach((o, k) => {
      const n = batch[k];
      const s = o.status === 'fulfilled' ? o.value : o.reason;
      if (s === 'ok') res.ok.push(n);
      else if (s === 'exists') res.exists.push(n);
      else {
        res.failed.push(`${n}: ${s?.message ?? s}`);
        if (s instanceof RateLimited || s instanceof SignedOut) stop = s;
      }
      onProgress(n, typeof s === 'string' ? s : s?.message);
    });
    if (stop) { res.stopped = stop.message; break; }
    if (i + batchSize < nums.length) await sleep(pauseSeconds * 1000);
  }
  return res;
}
