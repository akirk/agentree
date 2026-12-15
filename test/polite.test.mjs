import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let p, state;
before(async () => {
  state = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-state-')));
  process.env.AGENTREE_STATE = state;
  delete process.env.AGENTREE_TEST_BASE;
  p = await import('../lib/polite.mjs');
});

// A fake fetch: url -> { status, body, type }.
const fake = routes => async (url, opts) => {
  fake.seen.push({ url, ua: opts?.headers?.['User-Agent'] });
  const r = routes(url) ?? { status: 404, body: '' };
  const body = r.body ?? '';
  return {
    status: r.status ?? 200, ok: (r.status ?? 200) < 400,
    headers: { get: k => (k === 'content-type' ? r.type ?? 'application/json' : null) },
    text: async () => body, arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  };
};
fake.seen = [];

test('parseArgs, safeName, oneLine', () => {
  assert.deepEqual(p.parseArgs(['search', 'Rossi', '--years', '1800-1820', '--full', 'x'], ['full']), { args: ['search', 'Rossi', 'x'], opt: { years: '1800-1820', full: true } });
  assert.throws(() => p.parseArgs(['--place']), /--place needs a value/);
  assert.ok(p.safeName('v1_a-b.c'));
  assert.ok(!p.safeName('..') && !p.safeName('a/b') && !p.safeName(''));
  assert.equal(p.oneLine(' a\n b  c '), 'a b c');
  assert.equal(p.oneLine('abcdef', 4), 'abc…');
});

test('client: user agent, JSON, bot check, HTML instead of an image', async () => {
  const c = p.client({ keyOf: () => 'site-a', fetch: fake(u => ({
    'https://x.test/ok.json': { body: '{"a":1}' },
    'https://x.test/bot': { body: '<html><title>Just a moment...</title></html>', type: 'text/html' },
    'https://x.test/page': { body: '<html></html>', type: 'text/html' },
    'https://x.test/img.jpg': { body: 'jpeg bytes', type: 'image/jpeg' },
  }[u])) });
  assert.deepEqual(await c.json('https://x.test/ok.json'), { a: 1 });
  assert.match(fake.seen.at(-1).ua, /^agentree\/\d/);
  await assert.rejects(c.json('https://x.test/bot'), /not JSON \(a bot check answered; stop and tell the user/);
  await assert.rejects(c.json('https://x.test/page'), e => /not JSON$/.test(e.message));
  await assert.rejects(c.json('https://x.test/none'), /HTTP 404/);
  const out = join(state, 'img', 'a.jpg');
  assert.equal(await c.image('https://x.test/page', out), 'not an image (an HTML page answered)');
  assert.equal(await c.image('https://x.test/img.jpg', out), 'ok');
  assert.equal(readFileSync(out, 'utf8'), 'jpeg bytes');
  assert.equal(await c.image('https://x.test/img.jpg', out), 'exists');
});

test('client: a 429 blocks the key; refuseIfBlocked throws until it expires', async () => {
  const c = p.client({ keyOf: () => 'site-b', name: () => 'Site B', blockMinutes: 60, fetch: fake(() => ({ status: 429 })) });
  await assert.rejects(c.json('https://b.test/x'), e => e instanceof p.RateLimited && /Site B answered 429.*Blocked for 60 minutes/.test(e.message));
  assert.ok(p.blockedUntil('site-b', 60) > new Date());
  assert.throws(() => p.refuseIfBlocked('site-b', 60, 'Site B'), /Blocked: Site B answered 429/);
  assert.equal(p.blockedUntil('site-c'), null);
  p.refuseIfBlocked('site-c');
});

test('download: lazy URL lookup, batches with pauses, stops at a 429', async () => {
  const c = p.client({ keyOf: () => 'site-d', fetch: fake(u => (u.endsWith('/3.jpg') ? { status: 429 } : { body: `img ${u.slice(-5)}`, type: 'image/jpeg' })) });
  const dir = join(state, 'dl');
  const sleeps = [];
  const looked = [];
  const urlOf = async n => { looked.push(n); return n === 2 ? null : `https://d.test/${n}.jpg`; };
  const r = await p.download(c, urlOf, [1, 2, 3, 4], dir, 'v', { batchSize: 1, pauseSeconds: 5, sleep: async ms => sleeps.push(ms) });
  assert.deepEqual(r.ok, [1]);
  assert.match(r.failed.join(';'), /2: not in the image list;3: d\.test answered 429/);
  assert.match(r.stopped, /429/);
  assert.deepEqual(looked, [1, 2, 3]);
  assert.deepEqual(sleeps, [5000, 5000]);
  assert.ok(!existsSync(join(dir, 'v-4.jpg')));
});

test('lock: one per key', () => {
  const release = p.lock('site-e', 'Site E');
  writeFileSync(join(state, 'site-e.lock'), String(process.ppid));
  assert.throws(() => p.lock('site-e', 'Site E'), /another download from Site E is running/);
  release();
  p.lock('site-e')();
});

test('AGENTREE_TEST_BASE sends every request to one server, keeping path and query', async () => {
  process.env.AGENTREE_TEST_BASE = 'http://127.0.0.1:9';
  try {
    const c = p.client({ keyOf: () => 'k', fetch: fake(() => ({ body: '{}' })) });
    await c.json('https://api.example.org/a/b?x=1');
    assert.equal(fake.seen.at(-1).url, 'http://127.0.0.1:9/a/b?x=1');
  } finally { delete process.env.AGENTREE_TEST_BASE; }
});
