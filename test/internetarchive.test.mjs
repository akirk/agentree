import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { around, hits, insideHits, insideUrl, item, itemId, searchUrl } from '../lib/internetarchive.mjs';

const search = { response: { numFound: 3, docs: [
  { identifier: 'townxdirectory1901', title: 'Town X city directory', volume: 'v.4', year: 1901, imagecount: 300 },
  { identifier: 'townxhistory', title: 'History of Town X County', date: '1885-01-01T00:00:00Z' },
] } };
const meta = { server: 'ia800000.us.archive.org', dir: '/1/items/townxdirectory1901', metadata: { identifier: 'townxdirectory1901', title: 'Town X city directory', volume: 'v.4', year: '1901', imagecount: '300' } };
const inside = { ia: 'townxdirectory1901', indexed: true, matches: [
  { text: 'Riley Ann wid h 12 Main <IA_FTS_MATCH>Rossi</IA_FTS_MATCH> Pietro lab h 14 Main', par: [{ page: 77, l: 200, t: 1000, r: 400, b: 1040, page_width: 2000, page_height: 4000 }] },
  { text: '<IA_FTS_MATCH>Rossi</IA_FTS_MATCH> Maria dressmkr', par: [{ page: 78, l: 0, t: 0, r: 100, b: 40, page_width: 2000, page_height: 4000 }] },
] };

let site, state;
before(async () => {
  site = await serve(u => {
    if (u.startsWith('/advancedsearch.php')) return { body: search };
    if (u === '/metadata/townxdirectory1901') return { body: meta };
    if (u === '/metadata/nothing') return { body: {} };
    if (u.startsWith('/fulltext/inside.php')) return { body: inside };
  });
  state = stateDir();
});
after(() => site.close());

test('ids and URLs', () => {
  assert.equal(itemId('https://archive.org/details/townxdirectory1901/page/n5'), 'townxdirectory1901');
  assert.equal(itemId('townxdirectory1901'), 'townxdirectory1901');
  assert.throws(() => itemId('a b'), /Not an Internet Archive item/);
  const q = new URL(searchUrl({ words: 'Town X directory', from: '1890', to: '1910', collection: 'americana', count: '5', page: '2' })).searchParams;
  assert.equal(q.get('q'), '(Town X directory) AND mediatype:texts AND year:[1890 TO 1910] AND collection:(americana)');
  assert.deepEqual([q.get('rows'), q.get('page'), q.get('output')], ['5', '2', 'json']);
  assert.ok(q.getAll('fl[]').includes('imagecount'));
  assert.match(new URL(searchUrl({ words: 'x', to: '1900' })).searchParams.get('q'), /year:\[0000 TO 1900\]/);
  assert.throws(() => searchUrl({ words: 'x', from: '19th c' }), /--from takes a year/);
  const it = item(meta);
  assert.equal(insideUrl(it, 'Rossi'), 'https://ia800000.us.archive.org/fulltext/inside.php?item_id=townxdirectory1901&doc=townxdirectory1901&path=%2F1%2Fitems%2Ftownxdirectory1901&q=Rossi');
  assert.throws(() => item({}), /no such item/);
});

test('parsers', () => {
  assert.deepEqual(hits(search).hits.map(h => [h.id, h.year, h.title, h.images]), [['townxdirectory1901', '1901', 'Town X city directory, v.4', 300], ['townxhistory', '1885', 'History of Town X County', '']]);
  const h = insideHits(inside);
  assert.deepEqual(h[0], { image: 77, text: 'Riley Ann wid h 12 Main [[Rossi]] Pietro lab h 14 Main', box: [0.1, 0.25, 0.2, 0.26] });
  assert.equal(h[1].image, 78);
  assert.throws(() => insideHits({ indexed: false }), /no searchable text/);
  assert.throws(() => insideHits({ error: 'bad item' }), /bad item/);
  const long = `${'a '.repeat(200)}[[Rossi]]${' b'.repeat(200)}`;
  const cut = around(long, 20);
  assert.ok(cut.startsWith('…') && cut.endsWith('…') && cut.includes('[[Rossi]]') && cut.length < 70);
});

test('CLI search and inside', async () => {
  const env = { dir: project(), base: site.base, state };
  const s = await cli('internetarchive', env, 'search', 'Town', 'X', 'directory', '--count', '2');
  assert.equal(s.stderr, '');
  assert.match(s.stdout, /^townxdirectory1901 \| 1901 \| Town X city directory, v\.4 \| 300 images\ntownxhistory \| 1885 \| History of Town X County\n3 found, showing 2/);
  const i = await cli('internetarchive', env, 'inside', 'https://archive.org/details/townxdirectory1901', 'Rossi');
  assert.equal(i.stderr, '');
  assert.match(i.stdout, /^Town X city directory, v\.4 \(1901\), 300 images\nimage 77  box 0\.1,0\.25,0\.2,0\.26  Riley Ann .*\[\[Rossi\]\] Pietro/);
  assert.match(i.stdout, /2 matches on 2 images\./);
  assert.match(i.stdout, /iiif\.mjs list https:\/\/archive\.org\/details\/townxdirectory1901, then get internetarchive\/townxdirectory1901 N N/);
  assert.match((await cli('internetarchive', env, 'inside', 'nothing', 'Rossi')).stderr, /no such item/);
  assert.match((await cli('internetarchive', env, 'inside', 'townxdirectory1901')).stderr, /^Usage/);
});
