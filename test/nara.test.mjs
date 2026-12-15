import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// page.js + nara.js, run as function bodies against a fake catalog.
const ANCESTORS = [
  { distance: 1, levelOfDescription: 'series', title: 'Papers Relating to Citizens', naId: 200 },
  { distance: 2, levelOfDescription: 'recordGroup', recordGroupNumber: 109, title: 'Example Records', naId: 100 },
];
const HIT = {
  _source: { record: { naId: 300, levelOfDescription: 'fileUnit', title: 'Rossi, Pietro - State: Town X - Year: 1866', ancestors: ANCESTORS, microformPublications: [{ identifier: 'M345', title: 'M345 - Example Papers' }] } },
  fields: { totalDigitalObjects: [3] },
};
const RECORD = {
  naId: '300', levelOfDescription: 'fileUnit', title: 'Rossi, Pietro - State: Town X - Year: 1866',
  coverageStartDate: { year: 1866, logicalDate: '1866-01-01' }, coverageEndDate: { year: 1866, logicalDate: '1866-12-31' },
  scopeAndContentNote: ' Letters about Pietro Rossi. ',
  ancestors: ANCESTORS,
  microformPublications: [{ identifier: 'M345', title: 'M345 - Example Papers', note: 'The start of this file can be found on Roll 2.' }],
  accessRestriction: { status: 'Unrestricted' }, useRestriction: { status: 'Unrestricted' },
  physicalOccurrences: [{ referenceUnits: [{ name: 'National Archives at Town Y' }] }],
  onlineResources: [{ description: 'Partner', url: 'https://partner.example/1' }],
  digitalObjects: [
    { objectUrl: 'https://catalog.archives.gov/medialz/x/0001.jpg', objectType: 'Image (JPG)' },
    { objectUrl: 'https://catalog.archives.gov/medialz/x/0002.JPG', objectType: 'Image (JPG)' },
    { objectUrl: 'https://catalog.archives.gov/medialz/x/notes.pdf', objectType: 'Portable Document File (PDF)' },
  ],
};
const SPA = '<!doctype html><html><head></head><body><div id="root"></div></body></html>';

function site({ status, html } = {}) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers });
    if (status) return { ok: false, status };
    const text = body => ({ ok: true, status: 200, text: async () => body, blob: async () => new Blob(['x']) });
    if (html) return text(SPA);
    if (url.startsWith('/proxy/records/search?')) return text(JSON.stringify({ body: { hits: { total: { value: 91 }, hits: [HIT] } }, statusCode: 200 }));
    if (url === '/proxy/v3/records/search?naId_is=300&allowLegacyOrgNames=true') return text(JSON.stringify({ body: { hits: { hits: [{ _source: { record: RECORD } }] } }, statusCode: 200 }));
    if (url.startsWith('/proxy/v3/records/search?')) return text(JSON.stringify({ body: { hits: { hits: [] } }, statusCode: 200 }));
    if (url.endsWith('/0002.JPG')) return { ok: false, status: 404 };
    if (url.startsWith('https://catalog.archives.gov/medialz/')) return text('img');
    return { ok: false, status: 404 };
  };
  const saved = [];
  const document = { body: { appendChild() {} }, createElement: () => ({ click() { saved.push(this.download); }, remove() {} }) };
  const URL = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
  const window = {};
  const timer = (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 60000) t.unref(); return t; };
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', 'URL',
    readFileSync(new globalThis.URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, timer, URL);
  return { window, run, calls, saved };
}

function loaded(o) {
  const s = site(o);
  s.run('page.js');
  s.run('nara.js');
  return { ...s, nara: s.window.agentree.nara, A: s.window.agentree };
}

test('nara.js needs page.js first', () => {
  const s = site();
  assert.throws(() => s.run('nara.js'), /paste browser\/page.js first/);
  s.run('page.js');
  assert.equal(s.run('nara.js'), 'agentree nara helpers ready');
});

test('search: filters, paging, the JSON header, hits', async () => {
  const { nara, calls } = loaded();
  const r = await nara.search('Rossi', { level: 'fileUnit', within: 'https://catalog.archives.gov/id/200', recordGroup: 109, years: [1865, 1867], page: 2, size: 50 });
  const u = new URL('https://x' + calls[0].url);
  assert.equal(u.pathname, '/proxy/records/search');
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    page: '2', limit: '50', q: 'Rossi', abbreviated: 'true', availableOnline: 'true',
    levelOfDescription: 'fileUnit', ancestorNaId: '200', recordGroupNumber: '109', startDate: '1865', endDate: '1867',
  });
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
  assert.equal(r.total, 91);
  assert.deepEqual(r.hits[0], {
    naId: 300, level: 'fileUnit', title: 'Rossi, Pietro - State: Town X - Year: 1866', images: 3,
    series: 'Papers Relating to Citizens', recordGroup: 'RG 109: Example Records', microfilm: 'M345',
    link: 'https://catalog.archives.gov/id/300',
  });
  await nara.search('Rossi', { online: false, years: 1866 });
  const u2 = new URL('https://x' + calls[1].url);
  assert.equal(u2.searchParams.get('availableOnline'), null);
  assert.equal(u2.searchParams.get('limit'), '20');
  assert.equal(u2.searchParams.get('endDate'), '1866');
  await assert.rejects(nara.search('Rossi', { size: 5 }), /size takes 10, 20, 50 or 100/);
  await assert.rejects(nara.search('Rossi', { level: 'box' }), /level takes/);
  await assert.rejects(nara.search('Rossi', { years: ['x'] }), /years takes/);
  await assert.rejects(nara.search(''), /give words/);
  await assert.rejects(nara.search('', { within: 'Rossi' }), /not an naId/);
});

test('record: dates, where it sits, microfilm, citation', async () => {
  const { nara } = loaded();
  const r = await nara.record(300);
  assert.equal(r.naId, 300);
  assert.equal(r.dates, '1866');
  assert.equal(r.scope, 'Letters about Pietro Rossi.');
  assert.deepEqual(r.within, [
    { naId: 100, level: 'recordGroup', title: 'RG 109: Example Records' },
    { naId: 200, level: 'series', title: 'Papers Relating to Citizens' },
  ]);
  assert.deepEqual(r.microfilm, [{ id: 'M345', title: 'M345 - Example Papers', note: 'The start of this file can be found on Roll 2.' }]);
  assert.equal(r.heldAt, 'National Archives at Town Y');
  assert.deepEqual(r.otherCopies, ['Partner: https://partner.example/1']);
  assert.equal(r.images, 3);
  assert.deepEqual(r.imageTypes, ['Image (JPG)', 'Portable Document File (PDF)']);
  assert.equal(r.citation, '"Rossi, Pietro - State: Town X - Year: 1866", 1866; Papers Relating to Citizens; RG 109: Example Records; National Archives Catalog, NAID 300; https://catalog.archives.gov/id/300');
  assert.equal(await nara.record('https://catalog.archives.gov/id/301?objectPage=2'), 'no record 301');
});

test('images and download tasks: viewer order, file type, problems', async () => {
  const { nara, A, saved } = loaded();
  const urls = await nara.images('300');
  assert.equal(urls.length, 3);
  const tasks = nara.tasks('rossi', urls, 1, 4);
  assert.equal(A.start(tasks), 'started 4');
  assert.match(await A.wait(5000), /^4 done DONE \| problems: rossi-2\.jpg:404 rossi-4\.jpg:no such image$/);
  assert.deepEqual(saved, ['rossi-1.jpg', 'rossi-3.pdf']);
});

test('an error page, a 429 and other errors come back as strings', async () => {
  assert.match(await loaded({ html: true }).nara.search('Rossi'), /error page, not data.*wait a minute/);
  assert.match(await loaded({ status: 429 }).nara.record(300), /^HTTP 429 .*stop and wait 30 minutes/);
  assert.equal(await loaded({ status: 500 }).nara.images(300), 'HTTP 500');
});
