import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { citation, fields, itemId, searchUrl, showText, showUrl } from '../lib/lastseen.mjs';

const el = (name, text) => ({ html: false, text, element: { name } });
const item = {
  id: 7,
  item_type: { id: 1, name: 'Ad' },
  files: { count: 1 },
  tags: [{ name: 'sold south' }, { name: 'Reconstruction' }],
  element_texts: [
    el('Title', 'Maria Rossi searching for her brother Pietro'),
    el('Description', 'Maria Rossi searching for her brother Pietro, last seen in Town X.'),
    el('Source', 'The Weekly Example (Town Y, PA)'),
    el('Coverage', 'Town X, VA'),
    el('Coverage', 'Town Z, NC'),
    el('Relation', 'Town Y, PA'),
    el('Date', 'March 3, 1866'),
    el('Transcription', 'INFORMATION WANTED\r\nOf my brother Pietro Rossi.'),
  ],
};

let site, state;
before(async () => {
  site = await serve(u => {
    if (u.startsWith('/api/items?')) {
      if (u.includes('search=Nobody')) return { body: [], headers: { 'omeka-total-results': '0' } };
      return { body: [item], headers: { 'omeka-total-results': '12' } };
    }
    if (u === '/api/items/7') return { body: item };
    if (u.startsWith('/api/busy')) return { status: 429 };
  });
  state = stateDir();
});
after(() => site.close());

test('searchUrl: words, place, year, tag, type, paging', () => {
  const u = new URL(searchUrl({ terms: 'Rossi', place: 'VA', year: '1866', tag: 'sold south', count: '5', page: '3' }));
  assert.equal(u.origin + u.pathname, 'https://informationwanted.org/api/items');
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    search: 'Rossi', item_type: '1', tags: 'sold south',
    'advanced[0][joiner]': 'and', 'advanced[0][element_id]': '38', 'advanced[0][type]': 'contains', 'advanced[0][terms]': 'VA',
    'advanced[1][joiner]': 'and', 'advanced[1][element_id]': '40', 'advanced[1][type]': 'contains', 'advanced[1][terms]': '1866',
    per_page: '5', page: '3',
  });
  assert.equal(new URL(searchUrl({ terms: 'Rossi', type: 'obituary' })).searchParams.get('item_type'), '24');
  assert.equal(new URL(searchUrl({ terms: 'Rossi', type: 'all' })).searchParams.get('item_type'), null);
  assert.equal(new URL(searchUrl({ terms: 'Rossi', count: 500 })).searchParams.get('per_page'), '50');
  assert.ok(searchUrl({ place: 'VA' }));
  assert.throws(() => searchUrl({}), /Give words/);
  assert.throws(() => searchUrl({ terms: 'Rossi', year: '1860-1870' }), /--year/);
  assert.throws(() => searchUrl({ terms: 'Rossi', type: 'book' }), /--type/);
});

test('item ids, fields and the full text', () => {
  assert.equal(itemId('7'), 7);
  assert.equal(itemId('https://informationwanted.org/items/show/7'), 7);
  assert.equal(itemId('https://informationwanted.org/api/items/7'), 7);
  assert.throws(() => itemId('Rossi'), /Not an item id/);
  assert.equal(showUrl('7'), 'https://informationwanted.org/api/items/7');
  const f = fields(item);
  assert.equal(f.title, 'Maria Rossi searching for her brother Pietro');
  assert.deepEqual(f.placesNamed, ['Town X, VA', 'Town Z, NC']);
  assert.deepEqual(f.searcherPlace, ['Town Y, PA']);
  assert.deepEqual(f.tags, ['sold south', 'Reconstruction']);
  assert.equal(citation(f), '"Maria Rossi searching for her brother Pietro," The Weekly Example (Town Y, PA), March 3, 1866, Last Seen: Finding Family After Slavery, https://informationwanted.org/items/show/7');
  const t = showText(f);
  assert.match(t, /^# Maria Rossi searching/);
  assert.match(t, /\*\*Places searched:\*\* Town X, VA; Town Z, NC/);
  assert.match(t, /\*\*Searcher lived in:\*\* Town Y, PA/);
  assert.match(t, /INFORMATION WANTED\nOf my brother/);
  assert.match(t, /\nCite: "Maria Rossi/);
  assert.equal(fields({ id: 9 }).title, '');
  assert.match(showText(fields({ id: 9 })), /^# Item 9/);
});

test('CLI search and show', async () => {
  const env = { dir: project(), base: site.base, state };
  const s = await cli('lastseen', env, 'search', 'Rossi', '--place', 'VA', '--count', '1');
  assert.equal(s.stderr, '');
  assert.match(s.stdout, /^7 \| March 3, 1866 \| Maria Rossi searching for her brother Pietro \| The Weekly Example \(Town Y, PA\) \| Town X, VA; Town Z, NC\n/);
  assert.match(s.stdout, /12 found, showing 1-1\. Data via Last Seen/);
  assert.match(site.seen.at(-1).url, /search=Rossi/);
  assert.match(site.seen.at(-1).ua, /^agentree\//);
  assert.match((await cli('lastseen', env, 'search', 'Nobody')).stdout, /0 found, showing none/);
  const sh = await cli('lastseen', env, 'show', 'https://informationwanted.org/items/show/7');
  assert.match(sh.stdout, /^# Maria Rossi/);
  assert.match((await cli('lastseen', env, 'show', 'nonsense')).stderr, /Not an item id/);
  assert.match((await cli('lastseen', env, 'search')).stderr, /Give words/);
  assert.match((await cli('lastseen', env)).stderr, /^Usage/);
});

test('CLI stops on a 429 and refuses until the block ends', async () => {
  const s = stateDir();
  const env = { dir: project(), base: `${site.base}/api/busy?`, state: s };
  const r = await cli('lastseen', env, 'search', 'Rossi');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /Last Seen answered 429/);
  const again = await cli('lastseen', { ...env, base: site.base }, 'search', 'Rossi');
  assert.equal(again.status, 3);
  assert.match(again.stderr, /Blocked: Last Seen answered 429 recently/);
});
