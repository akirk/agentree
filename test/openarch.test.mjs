import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { hits, recordId, searchUrl, showUrl } from '../lib/openarch.mjs';

const ID = '0a1b2c3d-0000-4000-8000-000000000001';
const answer = {
  query: { name: 'Rossi 1820-1830' },
  response: {
    number_found: 42,
    docs: [
      { identifier: ID, archive_code: 'tx', archive: 'Town X Archives', personname: 'Maria Rossi', relationtype: 'Bride', eventtype: 'Marriage', eventdate: { day: 3, month: 5, year: 1825 }, eventplace: ['Town X'], sourcetype: 'Civil registration marriages', url: `https://www.openarchieven.nl/tx:${ID}/en` },
      { identifier: ID.replace(/1$/, '2'), archive_code: 'tx', personname: 'Pietro Rossi', relationtype: 'Child', eventtype: 'Baptism', eventdate: { year: 1821 }, eventplace: 'Town Y', sourcetype: 'Church records' },
    ],
  },
};
const md = `# Marriage Maria Rossi, 1825-05-03, Town X\n\n- **Scan:** <https://archives.example/scan/1>\n\nData via Open Archives.`;

let site, state;
before(async () => {
  site = await serve(u => {
    if (u.startsWith('/1.1/records/search.json')) return u.includes('name=Nobody') ? { body: { response: { number_found: 0 } } } : { body: answer };
    if (u.startsWith('/1.1/records/show.md')) return { body: md, type: 'text/markdown' };
    if (u.startsWith('/1.1/records/busy')) return { status: 429 };
  });
  state = stateDir();
});
after(() => site.close());

test('searchUrl: name with years, filters, paging, sort', () => {
  const u = new URL(searchUrl({ name: 'Maria Rossi', years: '1820-1830', place: 'Town X', role: 'Bride', source: 'Civil registration marriages', archive: 'tx', country: 'nl', sort: '-date', count: '5', page: '3' }));
  assert.equal(u.origin + u.pathname, 'https://api.openarchieven.nl/1.1/records/search.json');
  const q = Object.fromEntries(u.searchParams);
  assert.deepEqual(q, { name: 'Maria Rossi 1820-1830', lang: 'en', number_show: '5', start: '10', sort: '-4', eventplace: 'Town X', relationtype: 'Bride', sourcetype: 'Civil registration marriages', archive_code: 'tx', country_code: 'nl' });
  assert.equal(new URL(searchUrl({ name: 'Rossi', count: 500 })).searchParams.get('number_show'), '100');
  assert.throws(() => searchUrl({}), /Give a name/);
  assert.throws(() => searchUrl({ name: 'Rossi', years: 'last year' }), /--years/);
  assert.throws(() => searchUrl({ name: 'Rossi', sort: 'height' }), /--sort/);
});

test('hits and record ids', () => {
  const r = hits(answer);
  assert.equal(r.total, 42);
  assert.deepEqual(r.hits[0], { id: `tx:${ID}`, date: '1825-05-03', event: 'Marriage', role: 'Bride', name: 'Maria Rossi', place: 'Town X', source: 'Civil registration marriages', archive: 'Town X Archives', url: `https://www.openarchieven.nl/tx:${ID}` });
  assert.equal(r.hits[1].date, '1821');
  assert.equal(r.hits[1].place, 'Town Y');
  assert.deepEqual(recordId(`https://www.openarchieven.nl/tx:${ID}/en`), { archive: 'tx', identifier: ID });
  assert.deepEqual(recordId(`tx:${ID}`), { archive: 'tx', identifier: ID });
  assert.throws(() => recordId('tx:42'), /Not a record id/);
  assert.match(showUrl(`tx:${ID}`), /records\/show\.md\?archive=tx&identifier=0a1b/);
  assert.deepEqual(hits({ response: { number_found: 0 } }), { total: 0, hits: [] });
});

test('CLI search and show', async () => {
  const env = { dir: project(), base: site.base, state };
  const s = await cli('openarch', env, 'search', 'Maria', 'Rossi', '--years', '1820-1830', '--count', '2');
  assert.equal(s.stderr, '');
  assert.match(s.stdout, new RegExp(`^tx:${ID} \\| 1825-05-03 \\| Marriage \\| Bride \\| Maria Rossi \\| Town X \\| Civil registration marriages\\n`));
  assert.match(s.stdout, /42 found, showing 1-2\. Data via Open Archives/);
  assert.match(site.seen.at(-1).url, /name=Maria\+Rossi\+1820-1830/);
  assert.match(site.seen.at(-1).ua, /^agentree\//);
  assert.match((await cli('openarch', env, 'search', 'Nobody')).stdout, /0 found, showing none/);
  const sh = await cli('openarch', env, 'show', `https://www.openarchieven.nl/tx:${ID}/en`);
  assert.match(sh.stdout, /^# Marriage Maria Rossi/);
  assert.match((await cli('openarch', env, 'show', 'nonsense')).stderr, /Not a record id/);
  assert.match((await cli('openarch', env)).stderr, /^Usage/);
  assert.match((await cli('openarch', env, 'search', 'Rossi', '--years')).stderr, /--years needs a value/);
});

test('CLI stops on a 429 and refuses until the block ends', async () => {
  const s = stateDir();
  const env = { dir: project(), base: `${site.base}/1.1/records/busy?`, state: s };
  const r = await cli('openarch', env, 'search', 'Rossi');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /Open Archives answered 429/);
  const again = await cli('openarch', { ...env, base: site.base }, 'search', 'Rossi');
  assert.equal(again.status, 3);
  assert.match(again.stderr, /Blocked: Open Archives answered 429 recently/);
});
