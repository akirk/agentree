import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// page.js + findmypast.js, run as function bodies against a fake site.
const HIT = {
  id: 'GBC/1891/0000000001',
  fields: [
    { fieldId: 'RecordMetadataId', value: '1891gbc' }, { fieldId: 'DatasetName', value: '1891 Census' },
    { fieldId: 'SourceCategory', value: 'Census' }, { fieldId: 'EventYear', value: '1891' },
    { fieldId: 'FirstName', value: 'Pietro' }, { fieldId: 'LastName', value: 'Rossi' }, { fieldId: 'DisplayAddress', value: 'Town X, England' },
  ],
  image: { id: 'GBC/1891/0001/0304', recordMetadataId: '1891gbc_ImageUppId' },
};
const TRANSCRIPT = {
  id: 'GBC/1891/0000000001',
  fields: [
    { fieldId: 'LastName', value: 'Rossi' }, { fieldId: 'FirstName', value: 'Pietro' }, { fieldId: 'Age', value: '30' },
    { fieldId: 'Occupation', value: '-' }, { fieldId: 'LineNo', value: '14' },
    { fieldId: 'RecordMetadataId', value: '1891gbc' }, { fieldId: 'DatasetName', value: '1891 Census' },
  ],
  recordSet: {
    fields: [
      { fieldId: 'Age', displayLabel: 'Age', displayOnSite: true, transcriptionDisplayOrder: 7 },
      { fieldId: 'FirstName', displayLabel: 'First name(s)', displayOnSite: true, transcriptionDisplayOrder: 2 },
      { fieldId: 'LastName', displayLabel: 'Last name', displayOnSite: true, transcriptionDisplayOrder: 3 },
      { fieldId: 'Occupation', displayLabel: 'Occupation', displayOnSite: true, transcriptionDisplayOrder: 8 },
      { fieldId: 'LineNo', displayLabel: 'LineNo', displayOnSite: false, transcriptionDisplayOrder: null },
    ],
  },
  imageFulfillableItem: { id: 'GBC/1891/0001/0304', recordMetadataId: '1891gbc_ImageUppId' },
  otherPeopleRelatedRecords: {
    title: 'Household Members',
    records: [{ id: 'GBC/1891/0000000002', fields: [{ fieldId: 'Id', value: 'GBC/1891/0000000002' }, { fieldId: 'FirstName', value: 'Maria' }, { fieldId: 'Relationship', value: 'Wife' }, { fieldId: 'Age', value: '-' }] }],
  },
};
const img = n => 'GBC/1891/0001/' + String(n).padStart(4, '0');
const strip = (from, dir, count) => Array.from({ length: count }, (_, k) => ({ ImageUppId: img(from + dir * (k + 1)) })).filter(x => Number(x.ImageUppId.slice(-4)) >= 1 && Number(x.ImageUppId.slice(-4)) <= 400);

function site({ status, html, reason = 'Subscriber', action = 'SUCCESS_USING_SUBSCRIPTION', errors } = {}) {
  const calls = [];
  const ok = (body, type = 'application/json') => ({ ok: true, status: 200, headers: { get: () => type }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), blob: async () => new Blob(['x']) });
  const fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ url, body, credentials: opts.credentials });
    if (status) return { ok: false, status, headers: { get: () => '' }, text: async () => '' };
    if (html) return ok('<!doctype html><html></html>', 'text/html');
    const u = new URL(url, 'https://www.findmypast.com');
    if (u.pathname === '/titan/marshal/graphql') {
      if (errors) return ok({ errors: [{ message: errors }], data: null });
      const q = body.query;
      if (q.includes('recordSearchResults')) return ok({ data: { recordSearchResults: { numberOfRecords: '72', numberOfNextPages: 3, records: [HIT, { id: 'X/1', fields: [{ fieldId: 'LastName', value: 'Rossi' }], image: null }] } } });
      if (q.includes('recordSearchCategoryFacets')) return ok({ data: { recordSearchCategoryFacets: [{ field: 'SourceCategory', counts: [{ value: 'census', numberOfRecords: '9' }] }, { field: 'SourceCollection', counts: [{ value: 'life events', numberOfRecords: '4' }] }] } });
      if (q.includes('getTranscriptEntitlement')) return ok({ data: { result: { decision: reason === 'Subscriber', reason } } });
      if (q.includes('fulfillTranscript')) return ok({ data: { fulfillTranscript: { action, transcript: action.startsWith('SUCCESS') ? TRANSCRIPT : null } } });
    }
    if (u.pathname === '/record/GetImageNavigation') {
      const from = Number(u.searchParams.get('ImageId').slice(-4));
      return ok({ Filmstrip: { Previous: strip(from, -1, Number(u.searchParams.get('PreviousNumber'))), Next: strip(from, 1, Number(u.searchParams.get('NextNumber'))) } });
    }
    if (u.pathname.startsWith('/titan/marshal/record-gateway/image/')) {
      if (u.pathname.includes('0399')) return { ok: false, status: 403, headers: { get: () => 'text/html' }, text: async () => '' };
      if (u.pathname.endsWith('/info.json')) return ok({ width: 10, height: 10 });
      return ok('', 'image/jpeg');
    }
    return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '' };
  };
  const saved = [];
  const document = { body: { appendChild() {} }, createElement: () => ({ click() { saved.push(this.download); }, remove() {} }) };
  const URL_ = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
  const window = {};
  const timer = (fn, ms) => { const t = setTimeout(fn, ms >= 60000 ? ms : 0); if (ms >= 60000) t.unref(); return t; };
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', 'URL',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, timer, URL_);
  return { window, run, calls, saved };
}

function loaded(o) {
  const s = site(o);
  s.run('page.js');
  s.run('findmypast.js');
  return { ...s, fmp: s.window.agentree.fmp, A: s.window.agentree };
}

test('findmypast.js needs page.js first', () => {
  const s = site();
  assert.throws(() => s.run('findmypast.js'), /paste browser\/page.js first/);
  s.run('page.js');
  assert.equal(s.run('findmypast.js'), 'agentree findmypast helpers ready');
});

test('search: filters, paging, hits', async () => {
  const { fmp, calls } = loaded();
  const r = await fmp.search({ last: 'Rossi', first: 'Pietro', variants: true, year: 1891, yearRange: 2, born: 1861, place: 'Town X', category: 'Census', set: '1891gbc', page: 2 });
  assert.equal(calls[0].url, 'https://www.findmypast.com/titan/marshal/graphql');
  assert.equal(calls[0].credentials, 'include');
  assert.deepEqual(calls[0].body.variables, {
    filters: [
      { field: 'LastName', values: ['rossi'], variants: true },
      { field: 'FirstName', values: ['pietro'], variants: true },
      { field: 'EventYear', values: ['1891'], offset: 2 },
      { field: 'YearOfBirth', values: ['1861'] },
      { field: 'KeywordsPlace', values: ['town x'] },
      { field: 'SourceCategory', values: ['census'] },
      { field: 'RecordMetadataId', values: ['1891gbc'] },
    ],
    pageNumber: 2,
  });
  assert.equal(r.total, 72);
  assert.equal(r.pages, 5);
  assert.deepEqual(r.hits[0], {
    id: 'GBC/1891/0000000001', set: '1891gbc', dataset: '1891 Census', category: 'Census', year: '1891', name: 'Pietro Rossi',
    place: 'Town X, England', image: { id: 'GBC/1891/0001/0304', set: '1891gbc_ImageUppId' },
    link: 'https://www.findmypast.com/transcript?id=GBC%2F1891%2F0000000001',
  });
  assert.equal(r.hits[1].image, null);
  await assert.rejects(fmp.search({ year: 1891 }), /give a name/);
  await assert.rejects(fmp.search({ last: 'Rossi', born: '18x1' }), /born takes a year/);
});

test('facets', async () => {
  const { fmp } = loaded();
  assert.deepEqual(await fmp.facets({ last: 'Rossi' }), {
    categories: [{ value: 'census', count: 9 }],
    collections: [{ value: 'life events', count: 4 }],
  });
});

test('record: labelled fields in the site order, household, image', async () => {
  const { fmp, calls } = loaded();
  const r = await fmp.record('https://www.findmypast.com/transcript?id=GBC%2F1891%2F0000000001&tab=this');
  assert.equal(calls[1].body.variables.confirmedPurchase, false);
  assert.deepEqual(r, {
    id: 'GBC/1891/0000000001', set: '1891gbc', dataset: '1891 Census',
    fields: { 'First name(s)': 'Pietro', 'Last name': 'Rossi', Age: '30' },
    image: { id: 'GBC/1891/0001/0304', set: '1891gbc_ImageUppId' },
    household: [{ id: 'GBC/1891/0000000002', group: 'Household Members', FirstName: 'Maria', Relationship: 'Wife' }],
    link: 'https://www.findmypast.com/transcript?id=GBC%2F1891%2F0000000001',
  });
});

test('record: never buys', async () => {
  const s = loaded({ reason: 'PayAsYouGo' });
  assert.match(await s.fmp.record('GBC/1891/0000000001'), /not in the subscription \(PayAsYouGo\).*do not buy/);
  assert.equal(s.calls.length, 1);
  assert.equal(await loaded({ action: 'NEEDS_PURCHASE' }).fmp.record('GBC/1891/0000000001'), 'not shown: NEEDS_PURCHASE');
});

test('images: steps past 20 each way, numbered by the image id', async () => {
  const { fmp, calls } = loaded();
  const l = await fmp.images('GBC/1891/0001/0304', { before: 25, after: 2 });
  assert.equal(l.length, 28);
  assert.deepEqual(l[0], { n: 279, id: img(279) });
  assert.deepEqual(l[25], { n: 304, id: img(304) });
  assert.deepEqual(l.at(-1), { n: 306, id: img(306) });
  const navs = calls.map(c => new URL(c.url).searchParams);
  assert.equal(calls[0].url.startsWith('https://search.findmypast.com/record/GetImageNavigation?'), true);
  assert.deepEqual([navs[0].get('PreviousNumber'), navs[0].get('NextNumber')], ['20', '2']);
  assert.deepEqual([navs[1].get('ImageId'), navs[1].get('PreviousNumber'), navs[1].get('NextNumber')], [img(284), '5', '0']);
  // The end of the piece: fewer than asked, no second call.
  const s = loaded();
  assert.equal((await s.fmp.images(img(398), { before: 0, after: 20 })).length, 3);
  assert.equal(s.calls.length, 1);
});

test('downloads: info call opens the image, then full size; problems', async () => {
  const { fmp, A, saved, calls } = loaded();
  assert.throws(() => fmp.tasks('census', [{ id: img(304), n: 304 }]), /needs \{ parent, set \}/);
  const t = fmp.tasks('census', [{ id: img(304), n: 304 }, { id: img(399), n: 399 }], { parent: 'GBC/1891/0000000001', set: '1891gbc_ImageUppId' });
  assert.equal(A.start(t), 'started 2');
  assert.equal(await A.wait(5000), '2 done DONE | problems: census-399.jpg:not in the subscription, or parent/set wrong');
  assert.deepEqual(saved, ['census-304.jpg']);
  const info = new URL(calls[0].url, 'https://x');
  assert.equal(info.pathname, '/titan/marshal/record-gateway/image/GBC%2F1891%2F0001%2F0304/info.json');
  assert.deepEqual(Object.fromEntries(info.searchParams), { parentRecordId: 'GBC/1891/0000000001', recordMetadataId: '1891gbc_ImageUppId', untiled: 'true' });
  assert.equal(calls[1].url, '/titan/marshal/record-gateway/image/GBC%2F1891%2F0001%2F0304/full/full/0/default.jpg');
});

test('a 429, a sign-out, a web page and a site error come back as strings', async () => {
  assert.match(await loaded({ status: 429 }).fmp.search({ last: 'Rossi' }), /^HTTP 429 .*stop and wait 30 minutes/);
  assert.match(await loaded({ status: 401 }).fmp.record('X/1'), /signed out/);
  assert.match(await loaded({ html: true }).fmp.images(img(304)), /web page, not data/);
  assert.equal(await loaded({ errors: 'The search has no field named Foo.' }).fmp.facets({ last: 'Rossi' }), 'the site said: The search has no field named Foo.');
  const { A, fmp } = loaded({ status: 429 });
  A.start(fmp.tasks('census', [{ id: img(1), n: 1 }, { id: img(2), n: 2 }], { parent: 'P/1', set: 's' }));
  assert.match(await A.wait(5000), /census-1\.jpg:429.*STOPPED/);
});
