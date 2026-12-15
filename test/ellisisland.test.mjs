import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOMParser } from './fixtures/minidom.mjs';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { imageId, isoDate, pageList, passengerId, searchForm, volumeOf } from '../lib/ellisisland.mjs';

// ---- fake answers, shaped like the site's own (made-up people) ----
const HIT = {
  id: 'AB12-C34', passenger_id: 'AB12-C34', name: 'Pietro Rossi', arrival_location: 'Ellis Island, New York City, New York, United States',
  residence_place: 'Town X', arrival_collection: 'New York, Passenger Arrival Lists (Ellis Island), 1892-1925',
  arrival_date: '3 May 1905', formatted_arrival_date: '3 May 1905',
};
const SEARCH = { success: true, data: { results: [HIT, { ...HIT, id: 'AB12-C35', name: 'Maria Rossi', formatted_arrival_date: '', arrival_date: '1906' }], total: 41, facets: [] } };
const DETAILS = { success: true, data: { passenger_id: 'AB12-C34', data: {
  id: 'p_1', passenger_id: 'p_1', sex: 'Male', full_name: 'Pietro Rossi', given_name: 'Pietro', surname: 'Rossi', arrival_date: '3 May 1905',
  arrival_location: 'Ellis Island, New York City, New York, United States', birth_year: '1880', residence_place: 'Town X',
  nationality: 'Italy', marital_status: 'Married', age: '25', line_number: '0012', ship_name: 'Ship Y', film_number: '7',
  departure_port: 'Napoli', frame: '41', arrival_collection: 'New York, Passenger Arrival Lists (Ellis Island), 1892-1925',
  image_ark_url: 'https://www.familysearch.org/ark:/61903/3:1:AAAA-BBBB-0041', image_reference: '7-41', race: 'Italian (south)',
  formatted_arrival_date: '3 May 1905', certificate_arrival_date: 'May 3, 1905', occupation: '',
} } };
const row = (id, name, date, res) => `<tr role="row"><td data-label="Name"><a href="https://www.statueofliberty.org/arrival-details/?id=${id}" class="link-passenger">
<span class="result-text-black passenger-name">${name}</span></a></td><td><span class="arrival-year">${date}</span></td>
<td><span class="residence-place">${res}</span></td><td><span class="arrival-collection">X</span></td></tr>`;
const PAGE = `<!-- text version --><div><table class="result-table"><thead><tr><th>Name</th></tr></thead><tbody>
${row('AB12-C34', 'Pietro Rossi', '3 May 1905', 'Town X')}${row('AB12-C36', 'Anna Bianchi', '3 May 1905', 'Town Z')}</tbody></table></div>`;
// The site answers 7 images centred on offset + 1, numbered 1 to TOTAL.
const TOTAL = 20;
const img = n => {
  const id = `3:1:AAAA-BBBB-${String(n).padStart(4, '0')}`;
  return {
    arkUrl: `https://www.familysearch.org/ark:/61903/${id}?cc=1&wc=x`, image_number: n, offset: n - 1,
    thumbnailUrl: `https://sg30p0.familysearch.org/service/records/storage/dascloud/das/v2/${id}/thumb_p200.jpg?access_token=k1`,
  };
};
const window7 = c => { const lo = Math.max(1, Math.min(c - 3, TOTAL - 6)); return Array.from({ length: 7 }, (_, i) => img(lo + i)); };

function browser({ status, nonceStale = false, answers = {}, das = 200 } = {}) {
  const calls = [];
  const saved = [];
  const dasCalls = [];
  const bodies = [];
  let stale = nonceStale;
  const fetch = async (u, opts) => {
    if (String(u).startsWith('data:')) return { ok: true, status: 200, blob: async () => ({ type: 'image/jpeg', data: u }) };
    if (String(u).startsWith('https://sg30p0.familysearch.org/')) {
      dasCalls.push(u);
      return { ok: das === 200, status: das, headers: { get: () => 'image/jpeg' }, blob: async () => ({ type: 'image/jpeg' }) };
    }
    const body = Object.fromEntries(opts.body);
    calls.push(body);
    bodies.push(opts.body);
    if (status) return { ok: false, status };
    const json = o => ({ ok: true, status: 200, text: async () => (typeof o === 'string' ? o : JSON.stringify(o)) });
    if (body.action === 'passenger_refresh_nonce') return json({ success: true, data: { nonce: 'n1' } });
    if (stale) { stale = false; return json({ success: false, data: 'Invalid security token' }); }
    if (body.action in answers) return json(answers[body.action]);
    if (body.action === 'passenger_search_api') return json(SEARCH);
    if (body.action === 'passenger_details_page') return json(DETAILS);
    if (body.action === 'get_arrival_records_text_version') return json(PAGE);
    if (body.action === 'get_passenger_images') {
      const c = body.offset == null ? 41 % TOTAL : Number(body.offset) + 1;
      return json({ success: true, data: { images: window7(c), total_results: TOTAL } });
    }
    if (body.action === 'get_full_image_url') return json({ success: true, data: { full_image_url: 'data:image/jpeg;base64,AAAA', total_results: TOTAL } });
    return { ok: false, status: 400 };
  };
  const document = {
    body: { appendChild() {} },
    createElement: () => ({ click() { saved.push(this.download); }, remove() {} }),
  };
  const URL_ = Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x', revokeObjectURL() {} });
  // page.js save() frees each download after 60 s; don't hold the test run open for that one.
  const timer = (f, ms) => { const t = setTimeout(f, ms); if (ms >= 60000) t.unref?.(); return t; };
  const window = {};
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', 'DOMParser', 'URL',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, timer, DOMParser, URL_);
  run('page.js');
  run('ellisisland.js');
  return { ei: window.agentree.ei, A: window.agentree, calls, saved, dasCalls, bodies };
}

test('ellisisland.js needs page.js first', () => {
  assert.throws(() => new Function('window', readFileSync(new URL('../browser/ellisisland.js', import.meta.url), 'utf8'))({}), /paste browser\/page.js first/);
});

test('search: the site\'s fields, a token first, hits', async () => {
  const b = browser();
  const r = await b.ei.search({ first: 'Pietro', last: 'Rossi', exactLast: true, sex: 'Male', bornFrom: 1878, arrivedTo: 1910, state: 'New York', ship: 'Ship Y', page: 2, count: 500 });
  assert.equal(b.calls[0].action, 'passenger_refresh_nonce');
  assert.deepEqual(b.calls[1], {
    action: 'passenger_search_api', search_type: 'passenger', page: '2', page_size: '100', last_name: 'Rossi', first_name: 'Pietro',
    exact_match_last: 'on', sex: 'Male', birth_year_from: '1878', birth_year_to: '1974', arrival_year_from: '1790', arrival_year_to: '1910',
    arrival_location_us: 'New York', ship_name: 'Ship Y', nonce: 'n1',
  });
  assert.deepEqual(r, { total: 41, page: 2, hits: [
    { id: 'AB12-C34', name: 'Pietro Rossi', arrived: '3 May 1905', residence: 'Town X', collection: HIT.arrival_collection, location: HIT.arrival_location, link: 'https://www.statueofliberty.org/arrival-details/?id=AB12-C34' },
    { id: 'AB12-C35', name: 'Maria Rossi', arrived: '1906', residence: 'Town X', collection: HIT.arrival_collection, location: HIT.arrival_location, link: 'https://www.statueofliberty.org/arrival-details/?id=AB12-C35' },
  ] });
  await b.ei.search({ last: 'Rossi' });
  assert.equal(b.calls.filter(c => c.action === 'passenger_refresh_nonce').length, 1);
  assert.equal(b.calls.at(-1).page_size, '20');
  await assert.rejects(b.ei.search({ first: 'Pietro' }), /give a last name/);
  await assert.rejects(b.ei.search({ last: 'Rossi', sex: 'M' }), /sex takes/);
  await assert.rejects(b.ei.search({ last: 'Rossi', bornFrom: 'c1880' }), /bornFrom takes a year/);
});

test('facets and filters: what to narrow by, sent as the site sends them', async () => {
  const facets = [
    { name: 'Birthplace', field: 'birthplace', type: 'checkbox', values: [{ label: 'Continental Europe', value: 'c.bp1=on&f.bp0=5', count: 790, query: 'c.bp1=on&f.bp0=5' }] },
    { name: 'Collection', field: 'collection', type: 'checkbox', values: [
      { displayName: 'Migration', params: 'f.type=4', count: 12, facets: [
        { displayName: 'Ellis Island', params: 'f.col=1', count: 12, facets: [] },
        { displayName: 'Port Z', params: 'f.col=2', count: 0, facets: [] },
      ] },
    ] },
  ];
  const b = browser({ answers: { passenger_search_api: { success: true, data: { results: [], total: 802, facets } } } });
  assert.deepEqual(await b.ei.facets({ last: 'Rossi' }), [
    { field: 'birthplace', name: 'Birthplace', values: [{ label: 'Continental Europe', value: 'c.bp1=on&f.bp0=5', count: 790 }] },
    { field: 'collection', name: 'Collection', values: [
      { label: 'Migration', value: 'f.type=4', count: 12 },
      { label: 'Ellis Island', value: 'f.col=1', count: 12, group: 'Migration' },
    ] },
  ]);
  assert.equal(b.calls.at(-1).page_size, '1');
  const c = browser();
  await c.ei.search({ last: 'Rossi', filters: { birthplace: ['c.bp1=on&f.bp0=5', 'c.bp1=on&f.bp0=9'], collection: 'f.col=1' } });
  const sent = c.bodies.at(-1);
  assert.deepEqual(sent.getAll('facets[birthplace][]'), ['c.bp1=on&f.bp0=5', 'c.bp1=on&f.bp0=9']);
  assert.deepEqual(sent.getAll('facets[collection][]'), ['f.col=1']);
  await assert.rejects(c.ei.search({ last: 'Rossi', filters: { 'bad field': 'x' } }), /filters take facet fields/);
});

test('a stale token is fetched again once', async () => {
  const b = browser({ nonceStale: true });
  const r = await b.ei.search({ last: 'Rossi' });
  assert.equal(r.total, 41);
  assert.deepEqual(b.calls.map(c => c.action), ['passenger_refresh_nonce', 'passenger_search_api', 'passenger_refresh_nonce', 'passenger_search_api']);
});

test('passenger: the fields, the manifest image, the FamilySearch record', async () => {
  const b = browser();
  const p = await b.ei.passenger('https://www.statueofliberty.org/arrival-details/?id=ab12-c34');
  assert.equal(b.calls.at(-1).passenger_id, 'AB12-C34');
  assert.deepEqual(p, {
    id: 'AB12-C34', name: 'Pietro Rossi', given: 'Pietro', surname: 'Rossi', sex: 'Male', age: '25', born: '1880', arrived: '3 May 1905',
    location: 'Ellis Island, New York City, New York, United States', residence: 'Town X', nationality: 'Italy', marital: 'Married',
    ship: 'Ship Y', departure: 'Napoli', line: '0012', frame: '41', imageRef: '7-41',
    collection: 'New York, Passenger Arrival Lists (Ellis Island), 1892-1925', image: '3:1:AAAA-BBBB-0041',
    record: 'https://www.familysearch.org/ark:/61903/1:1:AB12-C34', link: 'https://www.statueofliberty.org/arrival-details/?id=AB12-C34',
    other: { race: 'Italian (south)' },
  });
  const none = browser({ answers: { passenger_details_page: { success: false, data: { message: 'trouble', response_code: 404 } } } });
  assert.equal(await none.ei.passenger('ZZZZ-ZZZ'), 'passenger ZZZZ-ZZZ not found');
  await assert.rejects(b.ei.passenger('Pietro'), /not a passenger id/);
});

test('page: everyone indexed on one manifest page', async () => {
  const b = browser();
  assert.deepEqual(await b.ei.page('https://www.familysearch.org/ark:/61903/3:1:AAAA-BBBB-0041?cc=1'), [
    { id: 'AB12-C34', name: 'Pietro Rossi', arrived: '3 May 1905', residence: 'Town X' },
    { id: 'AB12-C36', name: 'Anna Bianchi', arrived: '3 May 1905', residence: 'Town Z' },
  ]);
  assert.equal(b.calls.at(-1).records_ark_url, 'https://www.familysearch.org/platform/records/images/3:1:AAAA-BBBB-0041/records');
  await assert.rejects(b.ei.page('1:1:AB12-C34'), /not a manifest image id/);
});

test('images: the 7 around one, or a range in 7s', async () => {
  const b = browser();
  const a = await b.ei.images('3:1:AAAA-BBBB-0001');
  assert.equal(b.calls.at(-1).initial_load, 'true');
  assert.deepEqual(a.images.map(x => x.n), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(a.images[0].image, '3:1:AAAA-BBBB-0001');
  const r = await b.ei.images('3:1:AAAA-BBBB-0001', { from: 3, to: 18 });
  assert.equal(r.total, 20);
  assert.deepEqual(r.images.map(x => x.n), Array.from({ length: 16 }, (_, i) => i + 3));
  const tail = await b.ei.images('3:1:AAAA-BBBB-0001', { from: 17, to: 40 });
  assert.deepEqual(tail.images.map(x => x.n), [17, 18, 19, 20]);
  await assert.rejects(b.ei.images('3:1:AAAA-BBBB-0001', { from: 9, to: 2 }), /to must be at least from/);
});

const runAll = async tasks => { const out = []; for (const t of tasks) out.push(await t()); return out; };

test('tasks: full size from FamilySearch with the key from the site\'s thumbnails; the key is never returned', async () => {
  const b = browser();
  const list = await b.ei.images('3:1:AAAA-BBBB-0001');
  assert.doesNotMatch(JSON.stringify(list), /k1|access_token/);
  assert.deepEqual(await runAll(b.ei.tasks('ei7', list.images.slice(0, 2))), ['ei7-1.jpg:ok', 'ei7-2.jpg:ok']);
  assert.deepEqual(b.dasCalls, [1, 2].map(n => `https://sg30p0.familysearch.org/service/records/storage/dascloud/das/v2/3:1:AAAA-BBBB-000${n}/dist.jpg?access_token=k1`));
  assert.deepEqual(b.saved, ['ei7-1.jpg', 'ei7-2.jpg']);
  assert.equal(b.calls.some(c => c.action === 'get_full_image_url'), false);
  // No key yet: one image-list call gets it first.
  const c = browser();
  assert.deepEqual(await runAll(c.ei.tasks('ei7', [{ n: 41, image: '3:1:AAAA-BBBB-0041' }])), ['ei7-41.jpg:ok']);
  assert.deepEqual(c.calls.map(x => x.action), ['passenger_refresh_nonce', 'get_passenger_images']);
  assert.equal(c.dasCalls.length, 1);
});

test('tasks: the site\'s own image when full is off or FamilySearch refuses the key', async () => {
  const b = browser();
  assert.deepEqual(await runAll(b.ei.tasks('ei7', [{ n: 41, image: '3:1:AAAA-BBBB-0041' }], { full: false })), ['ei7-41.jpg:ok']);
  assert.equal(b.dasCalls.length, 0);
  assert.equal(b.calls.at(-1).ark_url, 'https://www.familysearch.org/ark:/61903/3:1:AAAA-BBBB-0041');
  const refused = browser({ das: 401 });
  assert.deepEqual(await runAll(refused.ei.tasks('ei7', [{ n: 41, image: '3:1:AAAA-BBBB-0041' }])), ['ei7-41.jpg:ok']);
  assert.equal(refused.calls.at(-1).action, 'get_full_image_url');
  assert.deepEqual(await runAll(browser({ das: 429 }).ei.tasks('ei7', [{ n: 1, image: '3:1:X' }])), ['ei7-1.jpg:429']);
  const none = browser({ answers: { get_full_image_url: { success: false, data: {} } } });
  assert.deepEqual(await runAll(none.ei.tasks('ei7', [{ n: 1, image: '3:1:X' }], { full: false })), ['ei7-1.jpg:no image']);
  assert.deepEqual(await runAll(browser({ status: 429 }).ei.tasks('ei7', [{ n: 1, image: '3:1:X' }])), ['ei7-1.jpg:429']);
});

test('a 429, other errors and a web page come back as strings', async () => {
  assert.match(await browser({ status: 429 }).ei.search({ last: 'Rossi' }), /^HTTP 429 .*stop and wait 30 minutes/);
  assert.equal(await browser({ status: 500 }).ei.passenger('AB12-C34'), 'HTTP 500');
  assert.match(await browser({ answers: { passenger_search_api: '<html>busy</html>' } }).ei.search({ last: 'Rossi' }), /web page, not data/);
  assert.equal(await browser({ answers: { passenger_search_api: { success: false, data: { message: 'Try again later' } } } }).ei.search({ last: 'Rossi' }), 'Try again later');
});

// ---- lib/ellisisland.mjs and bin/ellisisland.mjs, against a fake site ----
test('lib: ids, the search form, page list, volumes', () => {
  assert.equal(passengerId('https://www.statueofliberty.org/arrival-details/?id=ab12-c34'), 'AB12-C34');
  assert.equal(passengerId('https://www.familysearch.org/ark:/61903/1:1:AB12-C34'), 'AB12-C34');
  assert.throws(() => passengerId('Pietro'), /Not a passenger id/);
  assert.equal(imageId('https://www.familysearch.org/ark:/61903/3:1:aaaa-bbbb-0041?cc=1&amp;wc=x'), '3:1:AAAA-BBBB-0041');
  assert.deepEqual(searchForm({ last: 'Rossi', first: 'Pietro', sex: 'male', from: 1900, filter: ['collection=c.collectionId=on&f.collectionId=1'], page: 2 }), [
    ['action', 'passenger_search_api'], ['search_type', 'passenger'], ['page', '2'], ['page_size', '20'], ['last_name', 'Rossi'], ['first_name', 'Pietro'],
    ['sex', 'Male'], ['arrival_year_from', '1900'], ['arrival_year_to', '1974'], ['facets[collection][]', 'c.collectionId=on&f.collectionId=1'],
  ]);
  assert.throws(() => searchForm({ last: 'R' }), /Give a last name/);
  assert.throws(() => searchForm({ last: 'Rossi', sex: 'm' }), /--sex takes/);
  assert.throws(() => searchForm({ last: 'Rossi', from: 'c1900' }), /--from takes a year/);
  assert.throws(() => searchForm({ last: 'Rossi', filter: ['collection'] }), /--filter takes FIELD=VALUE/);
  assert.deepEqual(pageList(PAGE.replace('Anna Bianchi', 'Anna D&#039;Amico')), [
    { id: 'AB12-C34', name: 'Pietro Rossi', arrived: '3 May 1905', residence: 'Town X' },
    { id: 'AB12-C36', name: "Anna D'Amico", arrived: '3 May 1905', residence: 'Town Z' },
  ]);
  assert.equal(isoDate('3 May 1905'), '1905-05-03');
  assert.equal(isoDate('1905'), '1905');
  assert.equal(volumeOf({ ship: 'Ship Y', arrived: '3 May 1905' }), 'Ship-Y-1905-05-03');
  assert.equal(volumeOf({ ship: "S. Maria d'Oro", arrived: '' }), 'S.-Maria-d-Oro');
});

// The site: the image list needs the session cookie (as the real one does); FamilySearch wants the key k1.
const FILM = 60;
const film7 = c => { const lo = Math.max(1, Math.min(c - 3, FILM - 6)); return Array.from({ length: 7 }, (_, i) => img(lo + i)); };
let site, state;
before(async () => {
  site = await serve((url, { body, cookie }) => {
    if (url.startsWith('/busy')) return { status: 429 };
    const u = new URL('http://x' + url);
    if (u.pathname.startsWith('/service/records/storage/dascloud/das/v2/')) {
      if (u.searchParams.get('access_token') !== 'k1') return { status: 401 };
      if (u.pathname.includes('0043')) return { status: 404 };
      return { body: 'FULL:' + u.pathname.split('/').at(-2), type: 'image/jpeg' };
    }
    if (u.pathname !== '/wp-admin/admin-ajax.php') return undefined;
    const f = new URLSearchParams(body);
    const a = f.get('action');
    if (a === 'passenger_refresh_nonce') return { body: { success: true, data: { nonce: 'n1' } }, headers: { 'Set-Cookie': 'SSESSabc=s1; path=/' } };
    if (f.get('nonce') !== 'n1') return { body: { success: false, data: 'Invalid security token' } };
    if (a === 'passenger_search_api') return { body: f.get('last_name') === 'Nobody' ? { success: true, data: { results: [], total: 0, facets: [] } } : SEARCH };
    if (a === 'passenger_details_page') return { body: f.get('passenger_id') === 'ZZZZ-ZZZ' ? { success: false, data: { response_code: 404 } } : DETAILS };
    if (a === 'get_arrival_records_text_version') return { body: PAGE };
    if (a === 'get_passenger_images') {
      if (!cookie.includes('SSESSabc=s1')) return { body: { success: false, data: 'Waypoint URL Empty' } };
      const c = f.get('offset') == null ? 41 : Number(f.get('offset')) + 1;
      return { body: { success: true, data: { images: film7(c), total_results: FILM } } };
    }
    if (a === 'get_full_image_url') return { body: { success: true, data: { full_image_url: 'data:image/jpeg;base64,' + Buffer.from('SMALL').toString('base64') } } };
    return undefined;
  });
  state = stateDir();
});
after(() => site.close());

test('CLI search, facets, show, page', async () => {
  const env = { dir: project(), base: site.base, state };
  const s = await cli('ellisisland', env, 'search', 'Rossi', '--first', 'Pietro', '--count', '2');
  assert.equal(s.stderr, '');
  assert.equal(s.stdout, [
    'AB12-C34 | 3 May 1905 | Pietro Rossi | Town X | New York, Passenger Arrival Lists (Ellis Island), 1892-1925',
    'AB12-C35 | 1906 | Maria Rossi | Town X | New York, Passenger Arrival Lists (Ellis Island), 1892-1925',
    '41 found. More: --page 2. Index lines: leads, not proof.', '',
  ].join('\n'));
  const posts = site.seen.filter(x => x.method === 'POST').slice(-2);
  assert.match(posts[0].body, /action=passenger_refresh_nonce/);
  assert.match(posts[1].ua, /^agentree\//);
  const sh = await cli('ellisisland', env, 'show', 'AB12-C34');
  assert.match(sh.stdout, /^id: AB12-C34\nname: Pietro Rossi\nsex: Male\n/);
  assert.match(sh.stdout, /\nship: Ship Y\n/);
  assert.match(sh.stdout, /\nrace: Italian \(south\)\n/);
  assert.match(sh.stdout, /\nimage: 3:1:AAAA-BBBB-0041\nrecord: https:\/\/www\.familysearch\.org\/ark:\/61903\/1:1:AB12-C34\n/);
  const pg = await cli('ellisisland', env, 'page', 'AB12-C34');
  assert.equal(pg.stdout, 'Ship Y 3 May 1905, image 41 (3:1:AAAA-BBBB-0041)\nAB12-C34 | Pietro Rossi | Town X\nAB12-C36 | Anna Bianchi | Town Z\n2 on this page (as indexed; read the image for the rest).\n');
  assert.match((await cli('ellisisland', env, 'show', 'ZZZZ-ZZZ')).stderr, /passenger ZZZZ-ZZZ not found/);
  assert.match((await cli('ellisisland', env, 'search', 'Rossi', '--sex', 'x')).stderr, /--sex takes/);
  assert.match((await cli('ellisisland', env)).stderr, /^Usage/);
});

test('CLI get: full size with the session\'s key, the site\'s image when that fails, never twice', async () => {
  const dir = project({ ellisisland: { pauseSeconds: 0.01 } });
  const env = { dir, base: site.base, state };
  const g = await cli('ellisisland', env, 'get', 'AB12-C34', '41', '43');
  assert.equal(g.stderr, '');
  assert.match(g.stdout, /^3 to fetch \(41-43\) from Ship Y 3 May 1905/);
  assert.match(g.stdout, /saved 3 \(41-43\) to .*ellisisland\/Ship-Y-1905-05-03\nsmall \(the site's size; full size failed\): 43\n/);
  const vol = join(dir, 'research/archive/ellisisland/Ship-Y-1905-05-03');
  assert.equal(readFileSync(join(vol, 'Ship-Y-1905-05-03-41.jpg'), 'utf8'), 'FULL:3:1:AAAA-BBBB-0041');
  assert.equal(readFileSync(join(vol, 'Ship-Y-1905-05-03-43.jpg'), 'utf8'), 'SMALL');
  assert.doesNotMatch(g.stdout, /k1/);
  const again = await cli('ellisisland', env, 'get', 'AB12-C34', '41', '42');
  assert.match(again.stdout, /^all of 41-42 already archived/);
  // Default: the passenger's page and the next; images beyond the first 7 come from another list call.
  const d = await cli('ellisisland', env, 'get', 'AB12-C34');
  assert.match(d.stdout, /^all of 41-42 already archived/);
  const far = await cli('ellisisland', env, 'get', 'AB12-C34', '50');
  assert.match(far.stdout, /saved 1 \(50\)/);
  assert.match((await cli('ellisisland', env, 'get', 'AB12-C34', '61')).stderr, /the film has 60 images/);
});

test('CLI stops on a 429 and refuses until the block ends', async () => {
  const s = stateDir();
  const r = await cli('ellisisland', { dir: project(), base: `${site.base}/busy?`, state: s }, 'search', 'Rossi');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /the Ellis Island site answered 429/);
  const again = await cli('ellisisland', { dir: project(), base: site.base, state: s }, 'search', 'Rossi');
  assert.equal(again.status, 3);
  assert.match(again.stderr, /Blocked: the Ellis Island site answered 429 recently/);
});
