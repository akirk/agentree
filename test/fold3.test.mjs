import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// page.js + fold3.js, run as function bodies against a fake site.
const HIT = {
  id: { ct: 'SUB_IMAGE', id: '5001' }, t: 'Rossi, Pietro', pid: 20, im: 4010, sl: 'rossi-pietro-census',
  md: [{ n: 'estimated-birth-year', v: '1880', l: 'Estimated Birth Year' }, { n: 'family-number', v: '', l: 'Family Number' }],
};
const CONTENT = {
  id: { ct: 'FILE', id: '7001' }, t: 'Rossi, Pietro', sl: 'rossi-pietro-page-1-draft-cards', ic: 2, im: 7001,
  md: [{ n: 'state', v: 'State X', l: 'State' }, { n: 'birth-date', v: '1 Jan 1890', l: 'Birth Date' }],
  p: { id: 959, t: 'US, WWI, Draft Registration Cards, 1917-1918', cp: { n: 'The National Archives' } },
};
// One district of 130 images (ids 4001-4130), with other districts on each side.
const GROUP = 'g.district';
const node = i => ({ i: 4000 + i, t: 'Sheet ' + i, c: i >= 1 && i <= 130 ? GROUP : 'g.other', o: i >= 1 && i <= 130 ? i - 1 : 0 });
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => node(a + k));

function site({ status, html, noToken, pieceStatus } = {}) {
  const calls = [];
  const ok = (body, type = 'application/json') => ({ ok: true, status: 200, headers: { get: () => type }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), blob: async () => new Blob(['x']) });
  const fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ url, body, credentials: opts.credentials });
    if (status) return { ok: false, status, headers: { get: () => '' }, text: async () => '' };
    if (html) return ok('<!doctype html><html></html>', 'text/html');
    const u = new URL(url);
    const p = u.pathname;
    if (p === '/fold31-search/doc-search') {
      if (body.facetRequests) return ok({ total: 9, hits: [], facets: [{ type: 'general.title.id', facets: [{ v: '20', c: 9, l: 'US, Census - Federal, 1930' }] }] });
      return ok({ total: 41, hits: [{ doc: HIT }, { doc: { id: { ct: 'INDEX_RECORD', id: '6001' }, t: 'Pietro Rossi', md: [], pid: 830 } }] });
    }
    if (p.startsWith('/fold31/api/obj-ref/content/')) return ok(CONTENT);
    let m = /^\/fold31-search\/filmstrip\/(\d+)$/.exec(p);
    if (m) {
      const i = Number(m[1]) - 4000, n = Number(u.searchParams.get('count')), b = Number(u.searchParams.get('prev-count'));
      return ok({ n: range(i - b, i + n), c: [{ i: GROUP, t: 'District 1', z: 130 }, { i: 'g.other', t: 'Other', z: 9 }], a: 4000 + i });
    }
    m = /^\/fold31-search\/filmstrip\/(next|previous)\/(\d+)$/.exec(p);
    if (m) {
      const i = Number(m[2]) - 4000, n = Number(u.searchParams.get('count'));
      return ok({ n: m[1] === 'next' ? range(i + 1, i + n) : range(i - n, i - 1) });
    }
    m = /^\/fold31-image-data\/image\/document\/IMAGE\/(\d+)$/.exec(p);
    if (m) return ok({ d: { w: 3300, h: 2000 }, r: { o: noToken ? { file: false } : { token: 'tok' + m[1] } } });
    if (u.host === 'img.fold3.com') {
      if (pieceStatus) return { ok: false, status: pieceStatus, headers: { get: () => '' }, text: async () => '' };
      return ok('', 'image/jpeg');
    }
    return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '' };
  };
  const saved = [], drawn = [];
  const canvas = () => ({ getContext: () => ({ drawImage: (b, x, y, w, h) => drawn.push([x, y, w, h]) }), toBlob: cb => cb(new Blob(['jpg'])) });
  const document = { body: { appendChild() {} }, createElement: tag => (tag === 'canvas' ? canvas() : { click() { saved.push(this.download); }, remove() {} }) };
  const URL_ = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
  const window = { createImageBitmap: async () => ({}) };
  const timer = (fn, ms) => { const t = setTimeout(fn, ms >= 60000 ? ms : 0); if (ms >= 60000) t.unref(); return t; };
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', 'URL',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, timer, URL_);
  return { window, run, calls, saved, drawn };
}

function loaded(o) {
  const s = site(o);
  s.run('page.js');
  s.run('fold3.js');
  return { ...s, f3: s.window.agentree.f3, A: s.window.agentree };
}

test('fold3.js needs page.js first', () => {
  const s = site();
  assert.throws(() => s.run('fold3.js'), /paste browser\/page.js first/);
  s.run('page.js');
  assert.equal(s.run('fold3.js'), 'agentree fold3 helpers ready');
});

test('search: one name word each, dates, collection, paging, hits', async () => {
  const { f3, calls } = loaded();
  const r = await f3.search({ name: 'Pietro  Rossi', keywords: 'Town X', born: 1880, bornRange: 2, died: 1950, collection: [20, 959], page: 3 });
  assert.equal(calls[0].url, 'https://www.fold3.com/fold31-search/doc-search');
  assert.equal(calls[0].credentials, 'include');
  assert.deepEqual(calls[0].body, {
    keywords: 'Town X',
    fieldedKeywords: [
      { type: 'full-name', texts: ['pietro'], exclude: false, strict: true },
      { type: 'full-name', texts: ['rossi'], exclude: false, strict: true },
    ],
    filters: [
      { type: 'date.vital.birth', values: ['1878-1882'] },
      { type: 'date.vital.death', values: ['1950'] },
      { type: 'general.title.id', values: ['20', '959'] },
    ],
    offset: 40, maxCount: 20,
  });
  assert.equal(r.total, 41);
  assert.deepEqual(r.hits[0], {
    ref: 'SUB_IMAGE:5001', type: 'SUB_IMAGE', title: 'Rossi, Pietro', collection: 20,
    fields: { 'Estimated Birth Year': '1880' }, image: '4010',
    link: 'https://www.fold3.com/sub-image/5001/rossi-pietro-census',
  });
  assert.equal(r.hits[1].image, null);
  assert.equal(r.hits[1].link, 'https://www.fold3.com/record/6001');
  await assert.rejects(f3.search({ born: 1880 }), /give a name or keywords/);
  await assert.rejects(f3.search({ name: 'Rossi', year: '18x0' }), /year takes a year/);
});

test('facets: collections with counts', async () => {
  const { f3, calls } = loaded();
  assert.deepEqual(await f3.facets({ name: 'Rossi' }), { collections: [{ id: 20, title: 'US, Census - Federal, 1930', count: 9 }] });
  assert.equal(calls[0].body.maxCount, 0);
});

test('record: by ref or link', async () => {
  const { f3, calls } = loaded();
  const want = {
    ref: 'FILE:7001', type: 'FILE', title: 'Rossi, Pietro', fields: { State: 'State X', 'Birth Date': '1 Jan 1890' },
    collection: { id: 959, title: 'US, WWI, Draft Registration Cards, 1917-1918' }, provider: 'The National Archives',
    image: '7001', images: 2, link: 'https://www.fold3.com/file/7001/rossi-pietro-page-1-draft-cards',
  };
  assert.deepEqual(await f3.record('FILE:7001'), want);
  assert.deepEqual(await f3.record('https://www.fold3.com/file/7001/some-slug'), want);
  assert.equal(calls[1].url, 'https://www.fold3.com/fold31/api/obj-ref/content/FILE/7001');
  await assert.rejects(f3.record('7001'), /not a fold3 ref or link/);
});

test('images: only the same group, numbered as in the viewer, steps past 60', async () => {
  const { f3, calls } = loaded();
  const l = await f3.images('4005', { before: 10, after: 3 });
  assert.deepEqual(l.group, { id: GROUP, title: 'District 1', size: 130 });
  assert.deepEqual(l.images.map(x => x.n), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(l.images[4], { n: 5, id: '4005', title: 'Sheet 5' });
  assert.equal(calls.length, 1);
  // 100 after: one call for 60, then a next call from the end.
  const s = loaded();
  const r = await s.f3.images('https://www.fold3.com/image/4002/x', { before: 0, after: 100 });
  assert.equal(r.images.length, 101);
  assert.deepEqual([r.images[0].n, r.images.at(-1).n], [2, 102]);
  assert.equal(new URL(s.calls[1].url).pathname, '/fold31-search/filmstrip/next/4062');
  assert.equal(new URL(s.calls[1].url).searchParams.get('count'), '40');
  // 100 before: previous comes back in page order.
  const b = await loaded().f3.images('4125', { before: 100, after: 0 });
  assert.deepEqual([b.images[0].n, b.images.at(-1).n, b.images.length], [25, 125, 101]);
  assert.deepEqual(b.images.map(x => x.n), Array.from({ length: 101 }, (_, k) => 25 + k));
  await assert.rejects(loaded().f3.images('SUB_IMAGE:5001'), /use record\(ref\)\.image/);
});

test('downloads: full size from pieces up to 1600 px, or one picture', async () => {
  const { f3, A, saved, calls, drawn } = loaded();
  assert.equal(A.start(f3.tasks('census', [{ id: '4005', n: 5 }])), 'started 1');
  assert.equal(await A.wait(5000), '1 done DONE');
  assert.deepEqual(saved, ['census-5.jpg']);
  assert.equal(calls[0].url, 'https://www.fold3.com/fold31-image-data/image/document/IMAGE/4005?flag=TOKEN');
  // 3300 x 2000: 3 columns of 1100, 2 rows of 1000.
  const crops = calls.slice(1).map(c => new URL(c.url).searchParams);
  assert.deepEqual(crops.map(p => p.get('crop')), ['0,0,1100,1000', '1100,0,1100,1000', '2200,0,1100,1000', '0,1000,1100,1000', '1100,1000,1100,1000', '2200,1000,1100,1000']);
  assert.deepEqual(Object.fromEntries(crops[0]), { id: '4005', token: 'tok4005', a: 'download', crop: '0,0,1100,1000' });
  assert.deepEqual(drawn[5], [2200, 1000, 1100, 1000]);
  const s = loaded();
  s.A.start(s.f3.tasks('census', [{ id: '4006', n: 6 }], { full: false }));
  assert.equal(await s.A.wait(5000), '1 done DONE');
  assert.equal(s.calls.length, 2);
  assert.equal(new URL(s.calls[1].url).searchParams.get('crop'), null);
});

test('no token: not in the subscription; a failed piece fails the image', async () => {
  const s = loaded({ noToken: true });
  s.A.start(s.f3.tasks('census', [{ id: '4005', n: 5 }]));
  assert.match(await s.A.wait(5000), /census-5\.jpg:not in the subscription .*do not buy/);
  assert.equal(s.calls.length, 1);
  const t = loaded({ pieceStatus: 403 });
  t.A.start(t.f3.tasks('census', [{ id: '4005', n: 5 }]));
  assert.equal(await t.A.wait(5000), '1 done DONE | problems: census-5.jpg:403');
  assert.deepEqual(t.saved, []);
});

test('a 429, a sign-out and a web page come back as strings; a 429 stops a batch', async () => {
  assert.match(await loaded({ status: 429 }).f3.search({ name: 'Rossi' }), /^HTTP 429 .*stop and wait 30 minutes/);
  assert.match(await loaded({ status: 401 }).f3.record('FILE:7001'), /signed out/);
  assert.match(await loaded({ html: true }).f3.images('4005'), /web page, not data/);
  const { A, f3 } = loaded({ status: 429 });
  A.start(f3.tasks('census', [{ id: '4001', n: 1 }, { id: '4002', n: 2 }]));
  assert.match(await A.wait(5000), /census-1\.jpg:429.*STOPPED/);
});
