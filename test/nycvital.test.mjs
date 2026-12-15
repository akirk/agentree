import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { borough, certId, checkLink, hits, pdfPath, searchUrl, soundex } from '../lib/nycvital.mjs';

const BIRTHS = [
  { first_name: 'Maria', last_name: 'Rossi', soundex: 'R200', county: 'KINGS', number: '1234', year: '1901', month: 'MAR', day: '7' },
  { first_name: 'PIETRO', last_name: 'ROSSI', soundex: 'R200', county: 'RICHMOND', number: '56', year: '1902', month: '', day: '' },
];
const DEATHS = [{ first_name: 'Anna', last_name: 'Rossi', soundex: 'R200', county: 'bronx', number: '275', age: '3 m', year: '1903', month: 'jan', day: '12' }];
// A couple: both rows carry the groom's code, as in the real marriage index.
const MARRIAGES = [
  { first_name: 'Pietro', last_name: 'Rosi', soundex: 'R200', county: 'KINGS', number: '77', year: '1904', month: 'MAY', day: '1' },
  { first_name: 'Anna', last_name: 'Bianchi', soundex: 'R200', county: 'KINGS', number: '77', year: '1904', month: 'MAY', day: '1' },
];
const LINK ='https://dorisarchive.blob.core.windows.net/reference/REC0051_VitalRecords/Births/Kings/1901/B-K-1901-0001234.pdf?se=x&sig=y';
const PDF = '%PDF-1.4 fake';

const where = u => new URL(u).searchParams.get('$where');

let site, state;
before(async () => {
  site = await serve(u => {
    if (u.startsWith('/resource/5gq7-rgmv.json')) return { body: BIRTHS };
    if (u.startsWith('/resource/797j-9xvg.json')) return { body: DEATHS };
    if (u.startsWith('/resource/j62e-7maa.json')) return { body: u.includes('soundex') ? MARRIAGES : [] };
    if (u.startsWith('/reference/') && u.includes('expired')) return { status: 403 };
    if (u.startsWith('/reference/')) return { body: PDF, type: 'application/pdf' };
    if (u.startsWith('/busy')) return { status: 429 };
  });
  state = stateDir();
});
after(() => site.close());

test('soundex and boroughs', () => {
  assert.equal(soundex('Rossi'), 'R200');
  assert.equal(soundex('Ashcraft'), 'A261');
  assert.equal(soundex('Tymczak'), 'T522');
  assert.equal(soundex("O'Brien"), 'O165');
  assert.deepEqual(borough('Brooklyn'), { code: 'KINGS', letter: 'K' });
  assert.deepEqual(borough('staten-island'), { code: 'RICHMOND', letter: 'R' });
  assert.deepEqual(borough('Staten Island'), { code: 'RICHMOND', letter: 'R' });
  assert.deepEqual(borough('bronx'), { code: 'BRONX', letter: 'B' });
  assert.throws(() => borough('Town X'), /--borough takes manhattan, brooklyn/);
});

test('searchUrl: filters, quoting, paging', () => {
  const u = searchUrl('birth', { surname: 'Rossi', first: 'Mar', borough: 'brooklyn', years: '1900-1905', count: '10', page: '3' });
  assert.match(u, /^https:\/\/data\.cityofnewyork\.us\/resource\/5gq7-rgmv\.json\?/);
  assert.equal(where(u), "upper(last_name)='ROSSI' AND upper(first_name) like 'MAR%' AND upper(county)='KINGS' AND year between '1900' and '1905'");
  const q = new URL(u).searchParams;
  assert.equal(q.get('$limit'), '10');
  assert.equal(q.get('$offset'), '20');
  assert.equal(q.get('$order'), 'year,last_name,first_name,number');
  assert.equal(where(searchUrl('death', { surname: "O'Brien", years: '1890' })), "upper(last_name)='O''BRIEN' AND year between '1890' and '1890'");
  assert.equal(where(searchUrl('marriage', { surname: 'Rosi', soundex: true })), "soundex='R200'");
  assert.throws(() => searchUrl('census', { surname: 'Rossi' }), /--type takes/);
  assert.throws(() => searchUrl('birth', {}), /Give a surname/);
  assert.throws(() => searchUrl('birth', { surname: 'Rossi', years: 'soon' }), /--years/);
  assert.throws(() => searchUrl('birth', { surname: 'Rossi', page: 0 }), /--page/);
});

test('hits, certificate ids, paths, links', () => {
  assert.deepEqual(hits('birth', BIRTHS), [
    { id: 'B-K-1901-0001234', date: '1901-03-07', type: 'birth', name: 'Maria Rossi', borough: 'Kings', age: '' },
    { id: 'B-R-1902-0000056', date: '1902', type: 'birth', name: 'Pietro Rossi', borough: 'Richmond', age: '' },
  ]);
  assert.equal(hits('marriage', [{ county: 'BRONX', number: '15', year: '1910', month: 'DEC', day: "25'09" }])[0].date, "1910-12 (day 25'09)");
  assert.equal(hits('death', DEATHS)[0].id, 'D-B-1903-0000275');
  assert.equal(hits('death', DEATHS)[0].age, '3 m');
  assert.deepEqual(certId('b-k-1901-1234'), { type: 'birth', letter: 'K', year: '1901', number: 1234, id: 'B-K-1901-0001234', volume: 'B-K-1901' });
  assert.throws(() => certId('X-K-1901-1'), /Not a certificate id/);
  assert.equal(pdfPath('/a', 'B-K-1901-0001234'), '/a/nycvital/B-K-1901/B-K-1901-1234.pdf');
  assert.equal(checkLink(LINK), LINK);
  assert.throws(() => checkLink('https://example.com/B-K-1901-0001234.pdf'), /Not a certificate link/);
  assert.throws(() => checkLink('http://dorisarchive.blob.core.windows.net/x.pdf'), /Not a certificate link/);
});

test('CLI search: all three sets, one line per hit', async () => {
  const env = { dir: project(), base: site.base, state };
  const s = await cli('nycvital', env, 'search', 'Rossi', '--borough', 'brooklyn', '--count', '2');
  assert.equal(s.stderr, '');
  const lines = s.stdout.trim().split('\n');
  assert.equal(lines[0], 'B-K-1901-0001234 | 1901-03-07 | birth | Maria Rossi | Kings');
  assert.equal(lines[2], 'D-B-1903-0000275 | 1903-01-12 | death | Anna Rossi | Bronx | age 3 m');
  assert.match(lines[3], /^3 shown\. More birth hits: --page 2\. Index lines from NYC Open Data: leads, not proof/);
  const urls = site.seen.slice(-3).map(x => x.url);
  assert.deepEqual(urls.map(u => u.split('?')[0]), ['/resource/5gq7-rgmv.json', '/resource/797j-9xvg.json', '/resource/j62e-7maa.json']);
  assert.match(site.seen.at(-1).ua, /^agentree\//);
  const one = await cli('nycvital', env, 'search', 'Rossi', '--type', 'death');
  assert.match(one.stdout, /^D-B-1903-0000275/);
  assert.match(one.stdout, /1 shown\. Index lines/);
  const sx = await cli('nycvital', env, 'search', 'Rossi', '--type', 'marriage', '--soundex');
  assert.match(sx.stdout, /^M-K-1904-0000077 \| 1904-05-01 \| marriage \| Pietro Rosi \| Kings\n1 shown\./);
  assert.match((await cli('nycvital', env, 'search', 'Rossi', '--borough', 'Town X')).stderr, /--borough takes/);
  assert.match((await cli('nycvital', env)).stderr, /^Usage/);
});

test('CLI get: saves the PDF once, refuses wrong links, says when a link expired', async () => {
  const dir = project();
  const env = { dir, base: site.base, state };
  const g = await cli('nycvital', env, 'get', 'B-K-1901-0001234', LINK);
  assert.equal(g.stderr, '');
  const out = join(dir, 'research/archive/nycvital/B-K-1901/B-K-1901-1234.pdf');
  assert.match(g.stdout, /^saved .*B-K-1901-1234\.pdf/);
  assert.equal(readFileSync(out, 'utf8'), PDF);
  const n = site.seen.length;
  assert.match((await cli('nycvital', env, 'get', 'b-k-1901-1234', LINK)).stdout, /^already archived/);
  assert.equal(site.seen.length, n);
  assert.match((await cli('nycvital', env, 'get', 'B-K-1901-0009999', LINK)).stderr, /link is for another certificate/);
  assert.match((await cli('nycvital', env, 'get', 'B-K-1901-0001234', 'https://example.com/B-K-1901-0001234.pdf')).stderr, /Not a certificate link/);
  const expired = 'https://dorisarchive.blob.core.windows.net/reference/expired/B-K-1901-0001235.pdf?sig=z';
  const e = await cli('nycvital', env, 'get', 'B-K-1901-0001235', expired);
  assert.equal(e.status, 1);
  assert.match(e.stderr, /link has expired/);
});

test('CLI stops on a 429 and refuses until the block ends', async () => {
  const s = stateDir();
  const env = { dir: project(), base: `${site.base}/busy?`, state: s };
  const r = await cli('nycvital', env, 'search', 'Rossi', '--type', 'birth');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /NYC Open Data answered 429/);
  const again = await cli('nycvital', { ...env, base: site.base }, 'search', 'Rossi');
  assert.equal(again.status, 3);
  assert.match(again.stderr, /Blocked: NYC Open Data answered 429 recently/);
});

// ---- browser/nycvital.js, run as a function body against a fake site ----
const VIEW = `<main><section><a href="${LINK.replace(/&/g, '&amp;')}" id="blob-url" hidden>${LINK}</a>
<h1 class="h3">B-K-1901-0001234</h1><small><p><b>Name</b>: Maria Rossi</p><p><b>Soundex</b>: R200</p><p><b>Age</b>: </p>
<p><b>Type</b>: Birth Certificate </p><p><b>Borough</b>: Kings (Brooklyn) </p><p><b>Date</b>: 1901-03-07</p><p><b>Certificate</b>: 1234</p></small></section></main>`;
const RESULTS = '<main><h1>0 Vital Record Results</h1></main>';

// Just enough DOMParser for the view page: #blob-url, main h1, and the <p><b>Label</b>: value</p> fields.
class DOMParser {
  parseFromString(html) {
    const text = s => s.replace(/<[^>]+>/g, '');
    const blob = /<a[^>]*id="blob-url"[^>]*>([^<]*)<\/a>/.exec(html);
    const h1 = /<h1[^>]*>([^<]*)<\/h1>/.exec(html);
    const ps = [...html.matchAll(/<p>(<b>([^<]*)<\/b>[^<]*)<\/p>/g)].map(m => {
      const p = { textContent: text(m[1]) };
      return { textContent: m[2], parentElement: p };
    });
    return {
      querySelector: sel => (sel === '#blob-url' ? (blob ? { textContent: blob[1] } : null) : sel === 'main h1' ? (h1 ? { textContent: h1[1] } : null) : null),
      querySelectorAll: sel => (sel === 'main p b' ? ps : []),
    };
  }
}

function browser({ status, page = VIEW, url = 'https://a860-historicalvitalrecords.nyc.gov/view/42' } = {}) {
  const calls = [];
  const fetch = async u => {
    calls.push(u);
    if (status) return { ok: false, status };
    return { ok: true, status: 200, url, text: async () => page };
  };
  const window = {};
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', 'DOMParser',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, {}, fetch, setTimeout, DOMParser);
  return { window, run, calls };
}

test('nycvital.js needs page.js first', () => {
  const b = browser();
  assert.throws(() => b.run('nycvital.js'), /paste browser\/page.js first/);
  b.run('page.js');
  assert.equal(b.run('nycvital.js'), 'agentree nycvital helpers ready');
});

test('record: the number search, the fields, the signed link', async () => {
  const b = browser();
  b.run('page.js');
  b.run('nycvital.js');
  const r = await b.window.agentree.nyc.record('b-k-1901-1234');
  const u = new URL('https://x' + b.calls[0]);
  assert.equal(u.pathname, '/browse-all');
  assert.deepEqual(Object.fromEntries(u.searchParams), { certificate_type: 'birth', number: '1234', county: 'kings', year: '1901', submit: 'Search' });
  assert.deepEqual(r, {
    id: 'B-K-1901-0001234', name: 'Maria Rossi', soundex: 'R200', age: '', type: 'Birth Certificate', borough: 'Kings (Brooklyn)',
    date: '1901-03-07', number: '1234', view: 'https://a860-historicalvitalrecords.nyc.gov/view/42', pdf: LINK,
  });
  await assert.rejects(b.window.agentree.nyc.record('1234'), /not a certificate id/);
});

test('record: no match, a 429 and other errors come back as strings', async () => {
  const load = o => { const b = browser(o); b.run('page.js'); b.run('nycvital.js'); return b.window.agentree.nyc; };
  assert.match(await load({ page: RESULTS, url: 'https://a860-historicalvitalrecords.nyc.gov/browse-all?x' }).record('D-R-1910-0001008'), /^no certificate D-R-1910-0001008 on the site/);
  assert.match(await load({ status: 429 }).record('M-M-1900-1'), /^HTTP 429 .*stop and wait 30 minutes/);
  assert.equal(await load({ status: 500 }).record('M-Q-1900-1'), 'HTTP 500');
});
