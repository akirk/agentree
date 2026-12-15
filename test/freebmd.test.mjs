import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { form, results, searchUrl, when } from '../lib/freebmd.mjs';

// A trimmed copy of the site's search form and results page, with made-up entries.
const FORM = `<form method=POST action="/cgi/search.pl" name=search>
<select name="districtid" id="districtlist" size="14" multiple="multiple">
<option value="all">All Districts</option>
<option value="10">Town X (to Jun1936)</option>
<option value="11">Town X (from Sep1936)</option>
<option value="12">Town Y</option>
</select>
<select name="countyid" id="countylist" size="6" multiple="multiple">
<option value="all">All Counties</option>
<option value="SHX,10,11">Shire X</option>
</select>
<input type="hidden" name="db" value="bmd_123"  />
<input type="hidden" name="v" value="TOKEN"  />
</form>`;

const head = third => `"<TABLE class='' BORDER=0 CELLSPACING=0> <tr><th>Surname&nbsp;<\\/th><th>First name(s)&nbsp;<\\/th><th>${third}&nbsp;<\\/th><th>District&nbsp;<\\/th><th>Vol&nbsp;<\\/th><th>Page&nbsp;<\\/th><\\/tr>"`;
const page = rows => `<script type='text/javascript'>
tableHeaders = [
${head('Age')},
${head('Mother')}
];
var headerSplits =
[
299,
99999
];
var yearAtATimeYear = 1984;
var districtSuspect = 62;
var dbId = "bmd_123";
var searchData = new Array (${rows.map(r => `\n"${r}"`).join(',')})
//-->
</script>`;

const RESULTS = page([
  ' ;1;2;1900',
  '41;Rossi;Carlo;40;1;Town%20X;2b;399;100:0001',
  '0;;Maria;;0;;;412;101:0002',
  ' ;0;1;1915',
  '41;ROSSI;Anna;Verdi;2;Town%20Y;8a;764;102:0003',
  '48;;Gone;;;;;1;103:0004',
  ' ;2;1;1990',
  '0;Rossi;Pietro; ;0;Town%20Y;12;34;104:0005',
]);
const TOO_MANY = '<b>Sorry, that search found more than 50000 matches and the maximum number that can be displayed is 3000.</b><p />';

test('form: token, database and the district and county lists', () => {
  const f = form(FORM);
  assert.equal(f.v, 'TOKEN');
  assert.equal(f.db, 'bmd_123');
  assert.deepEqual(f.districts.map(d => d.id), ['10', '11', '12']);
  assert.deepEqual(f.counties, [{ id: 'SHX,10,11', name: 'Shire X' }]);
  assert.throws(() => form('<h1>Access check</h1><altcha-widget>'), /bot check answered/);
});

test('searchUrl: types, years, quarter, spouse, districts and token', () => {
  const f = form(FORM);
  const u = new URL(searchUrl({ surname: 'Rossi', given: 'Carlo', type: 'deaths,m', years: '1900-1905', quarter: 'Jun', spouseSurname: 'Verdi', district: 'Town X', county: 'Shire X', age: '40', exact: true }, f));
  assert.equal(u.origin + u.pathname, 'https://www.freebmd.org.uk/cgi/search.pl');
  const p = u.searchParams;
  assert.deepEqual(p.getAll('type'), ['Deaths', 'Marriages']);
  assert.deepEqual(p.getAll('districtid'), ['10', '11']);
  assert.deepEqual(p.getAll('countyid'), ['SHX,10,11']);
  assert.deepEqual([p.get('surname'), p.get('given'), p.get('s_surname'), p.get('aad')], ['Rossi', 'Carlo', 'Verdi', '40']);
  assert.deepEqual([p.get('start'), p.get('end'), p.get('sq'), p.get('eq')], ['1900', '1905', '2', '2']);
  assert.deepEqual([p.get('db'), p.get('v'), p.get('action'), p.get('exactgiven')], ['bmd_123', 'TOKEN', 'Find', 'on']);
  assert.deepEqual(new URL(searchUrl({ surname: 'Rossi' }, f)).searchParams.getAll('type'), ['Births', 'Deaths', 'Marriages']);
  assert.equal(new URL(searchUrl({ surname: 'Rossi', years: '1901' }, f)).searchParams.get('end'), '1901');
  assert.throws(() => searchUrl({}, f), /Give a surname/);
  assert.throws(() => searchUrl({ surname: 'Rossi', type: 'baptisms' }, f), /--type/);
  assert.throws(() => searchUrl({ surname: 'Rossi', years: '19th century' }, f), /--years/);
  assert.throws(() => searchUrl({ surname: 'Rossi', quarter: '5' }, f), /--quarter/);
  assert.throws(() => searchUrl({ surname: 'Rossi', district: 'Town' }, f), /No district named "Town". Close: Town X \(to Jun1936\)/);
});

test('results: carries blank fields down, names the extra column, skips deleted entries', () => {
  const r = results(RESULTS);
  assert.equal(r.db, 'bmd_123');
  assert.equal(r.hits.length, 4);
  assert.deepEqual(r.hits[0], { type: 'Deaths', year: 1900, quarter: 2, surname: 'Rossi', given: 'Carlo', extra: '40', extraLabel: 'Age', district: 'Town X', districtDoubt: false, vol: '2b', page: '399', rec: '100:0001', scan: true });
  assert.deepEqual([r.hits[1].surname, r.hits[1].given, r.hits[1].extra, r.hits[1].district, r.hits[1].vol, r.hits[1].page, r.hits[1].scan], ['Rossi', 'Maria', '40', 'Town X', '2b', '412', false]);
  assert.deepEqual([r.hits[2].type, r.hits[2].extraLabel, r.hits[2].extra, r.hits[2].districtDoubt], ['Births', 'Mother', 'Verdi', true]);
  assert.equal(when(r.hits[2]), 'Mar 1915');
  assert.equal(when(r.hits[3]), '1990');
  assert.deepEqual(results(page([])).hits, []);
  assert.match(results(TOO_MANY).message, /more than 50000 matches/);
});

let site;
before(async () => {
  site = await serve((u, { method }) => {
    if (method !== 'GET') return;
    if (u.includes('surname=Busy')) return { status: 429 };
    if (u.includes('surname=Smith')) return { body: TOO_MANY };
    if (u.includes('action=Find')) return { body: u.includes('surname=Nobody') ? page([]) : RESULTS };
    if (u.startsWith('/cgi/search.pl')) return { body: FORM };
  });
});
after(() => site.close());

test('CLI search: form first, then one search; lines, links and paging', async () => {
  const env = { dir: project(), base: site.base, state: stateDir() };
  const s = await cli('freebmd', env, 'search', 'Rossi', '--type', 'deaths', '--count', '1', '--links');
  assert.equal(s.stderr, '');
  assert.equal(s.stdout, [
    'D | Jun 1900 | Rossi Carlo | Age 40 | Town X | 2b 399 | scan',
    '  https://www.freebmd.org.uk/cgi/information.pl?r=100:0001&d=bmd_123',
    '4 found, showing 1-1 (--page 2 for more). Index entries via FreeBMD (freebmd.org.uk), not records.',
    '',
  ].join('\n'));
  const asks = site.seen.slice(-2).map(x => x.url);
  assert.match(asks[0], /^\/cgi\/search\.pl$/);
  assert.match(asks[1], /v=TOKEN/);
  assert.match(site.seen.at(-1).ua, /^agentree\//);
  const p2 = await cli('freebmd', env, 'search', 'Rossi', '--count', '2', '--page', '2');
  assert.match(p2.stdout, /^B \| Mar 1915 \| ROSSI Anna \| Mother Verdi \| Town Y \(district in doubt\) \| 8a 764 \| scan\nM \| 1990 \| Rossi Pietro \| Town Y \| 12 34\n4 found, showing 3-4\./);
  assert.match((await cli('freebmd', env, 'search', 'Nobody')).stdout, /0 found, showing none/);
  const many = await cli('freebmd', env, 'search', 'Smith');
  assert.equal(many.status, 1);
  assert.match(many.stderr, /^FreeBMD: Sorry, that search found more than 50000/);
  assert.match((await cli('freebmd', env, 'search', 'Carlo', 'Rossi')).stderr, /given names go in --given/);
  assert.match((await cli('freebmd', env)).stderr, /^Usage/);
});

test('CLI page: everyone on one index page', async () => {
  const env = { dir: project(), base: site.base, state: stateDir() };
  const r = await cli('freebmd', env, 'page', 'marriages', '1900', 'Jun', '2b', '399');
  assert.equal(r.stderr, '');
  const q = new URL(site.base + site.seen.at(-1).url).searchParams;
  assert.deepEqual([q.get('type'), q.get('surname'), q.get('start'), q.get('end'), q.get('sq'), q.get('vol'), q.get('pgno')], ['Marriages', '*', '1900', '1900', '2', '2b', '399']);
  assert.match((await cli('freebmd', env, 'page', 'marriages', '05', 'Jun', '2b', '399')).stderr, /YEAR must be four digits/);
});

test('CLI stops on a 429 and refuses until the block ends', async () => {
  const env = { dir: project(), base: site.base, state: stateDir() };
  const r = await cli('freebmd', env, 'search', 'Busy');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /FreeBMD answered 429/);
  const again = await cli('freebmd', env, 'search', 'Rossi');
  assert.equal(again.status, 3);
  assert.match(again.stderr, /Blocked: FreeBMD answered 429 recently/);
});
