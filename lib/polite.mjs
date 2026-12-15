// Polite fetching for command-line adapters: an honest user agent, a 429 block, one download at a time,
// and batches with pauses. docs/adding-an-archive.md, "Be gentle".
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
export const USER_AGENT = `agentree/${pkg.version} (personal genealogy research; small batches with pauses)`;
export const stateDir = () => process.env.AGENTREE_STATE ?? join(homedir(), '.agentree');

export class RateLimited extends Error {}

// ---- state: a 429 block and a one-download lock, per key (a site name, or "iiif-<host>") ----
const stateFile = (key, what) => join(stateDir(), `${key}.${what}`);

export function blockedUntil(key, minutes = 30) {
  const f = stateFile(key, '429');
  if (!existsSync(f)) return null;
  const until = statSync(f).mtimeMs + minutes * 60000;
  return until > Date.now() ? new Date(until) : null;
}

export function block(key) {
  mkdirSync(stateDir(), { recursive: true });
  writeFileSync(stateFile(key, '429'), new Date().toISOString() + '\n');
}

// Throws if the key answered 429 within the last `minutes`.
export function refuseIfBlocked(key, minutes = 30, name = key) {
  const until = blockedUntil(key, minutes);
  if (until) throw new RateLimited(`Blocked: ${name} answered 429 recently. Wait until ${until.toLocaleTimeString()}, then try one request before any batch.`);
}

// One download per key at a time on this machine. Returns a release function, or throws.
export function lock(key, name = key) {
  mkdirSync(stateDir(), { recursive: true });
  const f = stateFile(key, 'lock');
  if (existsSync(f)) {
    const pid = Number(readFileSync(f, 'utf8'));
    let alive = false;
    try { process.kill(pid, 0); alive = true; } catch {}
    if (alive && pid !== process.pid) throw new Error(`another download from ${name} is running (pid ${pid}); run one at a time`);
  }
  writeFileSync(f, String(process.pid));
  return () => rmSync(f, { force: true });
}

// ---- client ----
// keyOf(url) names the state key for a URL; name(url) is how messages name the site.
export function client({ fetch: f = globalThis.fetch, keyOf, name = u => new URL(u).hostname, blockMinutes = 30, headers = {} } = {}) {
  async function call(url) {
    // Tests point every site at one fake server: AGENTREE_TEST_BASE=http://127.0.0.1:PORT keeps the path and query.
    const base = process.env.AGENTREE_TEST_BASE;
    const target = base ? `${base}${new URL(url).pathname}${new URL(url).search}` : url;
    const r = await f(target, { headers: { 'User-Agent': USER_AGENT, ...headers } });
    if (r.status === 429) {
      block(keyOf(url));
      throw new RateLimited(`${name(url)} answered 429 (too many requests). Blocked for ${blockMinutes} minutes; then try one request before any batch.`);
    }
    return r;
  }
  return {
    call,
    async text(url) {
      const r = await call(url);
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      return r.text();
    },
    // Parsed JSON. An HTML page instead means a wrong URL, an error page or a bot check.
    async json(url) {
      const raw = await this.text(url);
      try { return JSON.parse(raw); } catch {
        const bot = /Just a moment|challenge-platform|captcha/i.test(raw);
        throw new Error(`${url}: not JSON${bot ? ' (a bot check answered; stop and tell the user, don\'t try to get around it)' : ''}`);
      }
    },
    // Saves one image; returns 'ok', 'exists' or 'HTTP <code>'.
    async image(url, out) {
      if (existsSync(out) && statSync(out).size > 0) return 'exists';
      const r = await call(url);
      if (!r.ok) return `HTTP ${r.status}`;
      const type = r.headers?.get?.('content-type') ?? '';
      if (/text\/html/.test(type)) return 'not an image (an HTML page answered)';
      mkdirSync(dirname(out), { recursive: true });
      const tmp = out + '.part';
      writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
      renameSync(tmp, out);
      return 'ok';
    },
  };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Downloads image numbers `nums` of a list into dir as <prefix>-<n>.jpg: batchSize at a time,
// pauseSeconds between batches. Stops at the first 429.
// urls[n - 1] is image n's URL; it may also be a function n => Promise<url> (looked up lazily).
export async function download(c, urls, nums, dir, prefix, { batchSize = 3, pauseSeconds = 2, onProgress = () => {}, sleep: wait = sleep } = {}) {
  const res = { ok: [], exists: [], failed: [] };
  for (let i = 0; i < nums.length; i += batchSize) {
    const batch = nums.slice(i, i + batchSize);
    const out = await Promise.allSettled(batch.map(async n => {
      const u = typeof urls === 'function' ? await urls(n) : urls[n - 1];
      if (!u) return 'not in the image list';
      return c.image(u, join(dir, `${prefix}-${n}.jpg`));
    }));
    let stop = null;
    out.forEach((o, k) => {
      const n = batch[k];
      const s = o.status === 'fulfilled' ? o.value : o.reason;
      if (s === 'ok') res.ok.push(n);
      else if (s === 'exists') res.exists.push(n);
      else {
        res.failed.push(`${n}: ${s?.message ?? s}`);
        if (s instanceof RateLimited) stop = s;
      }
      onProgress(n, typeof s === 'string' ? s : s?.message);
    });
    if (stop) { res.stopped = stop.message; break; }
    if (i + batchSize < nums.length) await wait(pauseSeconds * 1000);
  }
  return res;
}

// ---- small CLI helpers shared by the bin/ adapters ----

// Splits argv into positional args and --name value options. Flags listed in `bools` take no value.
export function parseArgs(argv, bools = []) {
  const args = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { args.push(a); continue; }
    const k = a.slice(2);
    if (bools.includes(k)) { opt[k] = true; continue; }
    if (argv[i + 1] === undefined) throw new Error(`${a} needs a value`);
    opt[k] = argv[++i];
  }
  return { args, opt };
}

// A safe folder name: letters, digits, ".", "_", "-".
export const safeName = s => /^[A-Za-z0-9._-]+$/.test(s ?? '') && s !== '.' && s !== '..';

// Cuts text to n characters on one line.
export const oneLine = (s, n = 200) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
