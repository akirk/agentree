import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { fullImage, hits, page, pageRef, refText, searchUrl, snippet, volumeOf } from '../lib/chroniclingamerica.mjs';

const svc = n => `https://tile.loc.gov/image-services/iiif/service:ndnp:tx:batch_tx_a_ver01:data:sn99999999:0000:1890010201:000${n}`;
const result = {
  id: 'http://www.loc.gov/resource/sn99999999/1890-01-02/ed-1/?sp=3',
  date: '1890-01-02',
  title: 'Image 3 of Town X gazette (Town X, Tex.), January 2, 1890',
  partof_title: ['town x gazette (town x, tex.) 1880-1899'],
  image_url: [`${svc(3)}/full/pct:6.25/0/default.jpg#h=582&w=396`],
  word_coordinates_url: 'https://tile.loc.gov/text-services/word-coordinates-service?segment=%2Fp3.xml&q=rossi&relevant_snippet=1',
};
const search = { results: [result, { id: 'http://www.loc.gov/item/not-a-page/' }], pagination: { of: 57, total: 3 } };
const words = { '/p3.xml': { width: '1000', height: '2000', relevant_snippet: '... married [[tag]]Rossi[[/tag]] and Verdi ...', searchTerms: { rossi: [[100.0, 200.0, 50.0, 20.0]] } } };
const pageJson = n => ({
  segment_id: `/p${n}.xml`,
  item: { title: 'Town X gazette (Town X, Tex.), January 2, 1890' },
  resource: { segment_count: 4 },
  page: [{ mimetype: 'image/jp2', info: `${svc(n)}/info.json`, url: 'https://tile.loc.gov/storage-services/x.jp2' }, { mimetype: 'application/pdf' }],
});

let site, state;
before(async () => {
  site = await serve(u => {
    if (u.startsWith('/collections/chronicling-america/')) return { body: search };
    if (u.startsWith('/text-services/word-coordinates-service')) return { body: words };
    const pj = /^\/resource\/sn99999999\/1890-01-02\/ed-1\/\?fo=json&sp=(\d+)$/.exec(u);
    if (pj) return { body: pageJson(Number(pj[1])) };
    const im = /^\/image-services\/iiif\/service:ndnp:tx:batch_tx_a_ver01:data:sn99999999:0000:1890010201:000(\d)\/full\/full\/0\/default\.jpg$/.exec(u);
    if (im) return im[1] === '4' ? { status: 429 } : { body: `page ${im[1]}`, type: 'image/jpeg' };
  });
  state = stateDir();
});
after(() => site.close());

test('page refs, URLs, image addresses', () => {
  const r = { lccn: 'sn99999999', date: '1890-01-02', ed: 1, image: 3 };
  assert.deepEqual(pageRef('sn99999999/1890-01-02/ed-1/3'), r);
  assert.deepEqual(pageRef('https://www.loc.gov/resource/sn99999999/1890-01-02/ed-1/?sp=3&q=rossi'), r);
  assert.deepEqual(pageRef('https://chroniclingamerica.loc.gov/lccn/sn99999999/1890-01-02/ed-1/seq-3/'), r);
  assert.equal(pageRef('sn99999999/1890-01-02/ed-1').image, null);
  assert.throws(() => pageRef('page 3'), /Not a newspaper page/);
  assert.equal(refText(r), 'sn99999999/1890-01-02/ed-1/3');
  assert.equal(volumeOf(r), 'sn99999999_1890-01-02_ed-1');
  assert.equal(fullImage(result.image_url[0]), `${svc(3)}/full/full/0/default.jpg`);
  assert.equal(fullImage(`${svc(3)}/info.json`), `${svc(3)}/full/full/0/default.jpg`);
  assert.equal(fullImage('https://example.org/x.jpg'), null);
  const q = new URL(searchUrl({ words: 'Rossi', state: 'Texas', from: '1885', to: '1890', paper: 'sn99999999', count: '5', page: '2' })).searchParams;
  assert.deepEqual([q.get('q'), q.get('dates'), q.get('fa'), q.get('c'), q.get('sp'), q.get('fo')], ['Rossi', '1885/1890', 'location_state:texas|number_lccn:sn99999999', '5', '2', 'json']);
  assert.equal(new URL(searchUrl({ words: 'x', to: '1900-06-30' })).searchParams.get('dates'), '1736/1900-06-30');
  assert.throws(() => searchUrl({ words: 'x', paper: 'Gazette' }), /LCCN/);
});

test('parsers', () => {
  const h = hits(search);
  assert.equal(h.total, 57);
  assert.equal(h.hits.length, 1);
  assert.deepEqual(h.hits[0], { ref: 'sn99999999/1890-01-02/ed-1/3', date: '1890-01-02', paper: 'Town X gazette (Town X, Tex.)', image: 3, url: 'https://www.loc.gov/resource/sn99999999/1890-01-02/ed-1/?sp=3', snippetUrl: result.word_coordinates_url });
  assert.deepEqual(snippet(words), { snippet: '... married [[Rossi]] and Verdi ...', boxes: [[0.1, 0.1, 0.15, 0.11]] });
  assert.deepEqual(snippet({}), { snippet: '', boxes: [] });
  assert.deepEqual(page(pageJson(2)), { image: `${svc(2)}/full/full/0/default.jpg`, images: 4, title: 'Town X gazette (Town X, Tex.), January 2, 1890', segment: '/p2.xml' });
});

test('CLI search with snippets, text, get', async () => {
  const dir = project({ chroniclingamerica: { batchSize: 1, pauseSeconds: 0.01 } });
  const env = { dir, base: site.base, state };
  const s = await cli('chroniclingamerica', env, 'search', 'Rossi', '--state', 'texas');
  assert.equal(s.stderr, '');
  assert.match(s.stdout, /^sn99999999\/1890-01-02\/ed-1\/3 \| 1890-01-02 \| Town X gazette \(Town X, Tex\.\) \| image 3\n    \.\.\. married \[\[Rossi\]\] and Verdi \.\.\.\n    boxes 0\.1,0\.1,0\.15,0\.11\n57 pages found, showing 1/);
  const quiet = await cli('chroniclingamerica', env, 'search', 'Rossi', '--no-snippets');
  assert.doesNotMatch(quiet.stdout, /\[\[Rossi\]\]/);
  const t = await cli('chroniclingamerica', env, 'text', 'sn99999999/1890-01-02/ed-1/3', 'Rossi');
  assert.match(t.stdout, /^Town X gazette \(Town X, Tex\.\), January 2, 1890, image 3 of 4\n\.\.\. married \[\[Rossi\]\]/);
  const g = await cli('chroniclingamerica', env, 'get', 'sn99999999/1890-01-02/ed-1/2', '3');
  assert.equal(g.stderr, '');
  assert.match(g.stdout, /2 to fetch \(2-3\), 1 at a time/);
  const vdir = join(dir, 'research/archive/chroniclingamerica/sn99999999_1890-01-02_ed-1');
  assert.equal(readFileSync(join(vdir, 'sn99999999_1890-01-02_ed-1-3.jpg'), 'utf8'), 'page 3');
  assert.match((await cli('chroniclingamerica', env, 'get', 'sn99999999/1890-01-02/ed-1/3')).stdout, /already archived/);
  const stop = await cli('chroniclingamerica', env, 'get', 'sn99999999/1890-01-02/ed-1/4', '5');
  assert.equal(stop.status, 3);
  assert.match(stop.stderr, /STOPPED: Library of Congress answered 429.*60 minutes/);
  assert.ok(!existsSync(join(vdir, 'sn99999999_1890-01-02_ed-1-5.jpg')));
  const blocked = await cli('chroniclingamerica', env, 'search', 'Rossi');
  assert.equal(blocked.status, 3);
  assert.match(blocked.stderr, /Blocked: Library of Congress/);
  assert.match((await cli('chroniclingamerica', env, 'get', 'sn99999999/1890-01-02/ed-1')).stderr, /first image/);
});
