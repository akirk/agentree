import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// page.js + slavevoyages.js, run as function bodies against a fake site.
const PERSON = {
  id: 7, enslaved_id: 7, documented_name: 'Rossi, Maria', modern_name: '', gender: 'Female', age: 16, height: 60.5,
  skin_color: 'black', dataset: 1, notes: '<p>Shipped with a child</p>',
  voyages: { voyage_id: 70, ship_name: 'Example', embarkation: 'Town X', disembarkation: 'Town Y', year: 1835, outcomes: { particular_outcome: 'Voyage completed as intended' } },
  captive_fate: { id: 1, name: 'Fate unknown after arrival in Town Y' },
  captive_status: null, language_group: null,
  post_disembark_location: { name: 'Town Y' },
  enslavers: [{ id: 30, name_and_role: 'Bianchi, Pietro (Captain)' }],
  sources: [{ title: 'Manifest of the Example, 1-2-1835', short_ref: { name: 'MAN' }, bib: '<div class="csl-entry">&quot;Manifest of the Example&quot; &amp; more.</div>', notes: 'FULL REF: x\\DOC TYPE: y', zotero_url: 'https://zotero.example/1' }],
};
const ENSLAVER = {
  id: 30, names: ['Bianchi, Pietro'], birth: '', death: '', principal_location: { name: 'Town X' },
  voyages: ['#70, Town X to Town Y, 1835'],
  named_enslaved_people: Array.from({ length: 150 }, (_, i) => ({ id: 100 + i, documented_name: 'Person ' + (i + 1) })),
  sources: [{ title: 'Manifest of the Example, 1-2-1835', bib: '' }],
};
const VOYAGE = {
  id: 70, voyage_id: 70, dataset: 1, dataset_label: 'Intra-American', comments: '',
  voyage_ship: { ship_name: 'Example', rig_of_vessel: { name: 'Brig' } },
  voyage_dates: { vessel_left_port_sparsedate: { date_str: '9,1,1835', year: 1835 }, first_dis_of_slaves_sparsedate: null, imp_arrival_at_port_of_dis_sparsedate: { date_str: '1835', year: 1835 } },
  voyage_itinerary: { first_place_slave_purchase: { name: 'Town X' }, second_place_slave_purchase: null, first_landing_place: { name: 'Town Y' } },
  voyage_outcome: { particular_outcome: { name: 'Voyage completed as intended' } },
  enslavers: [{ id: 30, name_and_role: 'Bianchi, Pietro (Captain)' }],
  named_enslaved_people: [{ id: 7, enslaved_id: 7, documented_name: 'Rossi, Maria' }],
  sources: [{ title: 'Manifest of the Example, 1-2-1835', bib: 'Records of the Customs Service.' }],
};

function site({ token = 'Token abc', status } = {}) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    const body = JSON.parse(opts.body ?? '{}');
    calls.push({ url, method: opts.method, auth: opts.headers?.Authorization, body });
    if (status) return { ok: false, status };
    const id = body.filter?.find(f => f.varName === 'id' || f.varName === 'voyage_id')?.searchTerm?.[0];
    const answer = results => ({ ok: true, status: 200, json: async () => ({ page: 0, count: results.length ? 12 : 0, results }) });
    if (url === '/api/past/enslaved/') return answer(id && id !== 7 ? [] : [PERSON]);
    if (url === '/api/past/enslaver/') return answer([ENSLAVER]);
    if (url === '/api/voyage/') return answer(id === 70 ? [VOYAGE] : []);
    return { ok: false, status: 404 };
  };
  const document = { body: { appendChild() {} }, createElement: () => ({ click() {}, remove() {} }) };
  const window = token ? { __VOYAGES_RUNTIME_CONFIG__: { apiAuthToken: token } } : {};
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, setTimeout);
  return { window, run, calls };
}

function loaded(o) {
  const s = site(o);
  s.run('page.js');
  s.run('slavevoyages.js');
  return { ...s, sv: s.window.agentree.sv };
}

test('slavevoyages.js needs page.js first', () => {
  const s = site();
  assert.throws(() => s.run('slavevoyages.js'), /paste browser\/page.js first/);
  s.run('page.js');
  assert.equal(s.run('slavevoyages.js'), 'agentree slavevoyages helpers ready');
});

test('people: filters, paging, the token, short results', async () => {
  const { sv, calls } = loaded();
  const r = await sv.people('Rossi', { dataset: 'us', gender: 'female', years: [1830, 1840], page: 2, size: 500 });
  assert.equal(calls[0].url, '/api/past/enslaved/');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].auth, 'Token abc');
  assert.deepEqual(calls[0].body, {
    filter: [
      { varName: 'documented_name', searchTerm: 'Rossi', op: 'icontains' },
      { varName: 'dataset', searchTerm: [1], op: 'in' },
      { varName: 'gender', searchTerm: [2], op: 'in' },
      { varName: 'enslaved_relations__relation__voyage__voyage_dates__imp_arrival_at_port_of_dis_sparsedate__year', searchTerm: [1830, 1840], op: 'btw' },
    ],
    page: 2, page_size: 50,
  });
  assert.equal(r.total, 12);
  assert.equal(r.page, 2);
  assert.deepEqual(r.people[0], {
    id: 7, name: 'Rossi, Maria', modernName: '', gender: 'Female', age: 16, heightInches: 60.5, skinColor: 'black',
    dataset: 'Intra-American (mostly US coastwise manifests)',
    voyage: { id: 70, ship: 'Example', from: 'Town X', to: 'Town Y', year: 1835, outcome: 'Voyage completed as intended' },
    fate: 'Fate unknown after arrival in Town Y', status: '', laterPlace: 'Town Y', languageGroup: '',
    enslavers: [{ id: 30, name: 'Bianchi, Pietro (Captain)' }],
    sources: ['Manifest of the Example, 1-2-1835'],
  });
  await sv.people('', { dataset: 'african', years: 1820 });
  assert.deepEqual(calls[1].body.filter, [
    { varName: 'dataset', searchTerm: [0], op: 'in' },
    { varName: 'enslaved_relations__relation__voyage__voyage_dates__imp_arrival_at_port_of_dis_sparsedate__year', searchTerm: [1820, 1820], op: 'btw' },
  ]);
  assert.equal(calls[1].body.page_size, 20);
  await assert.rejects(sv.people(''), /give a name/);
  await assert.rejects(sv.people('Rossi', { dataset: 'europe' }), /dataset takes/);
  await assert.rejects(sv.people('Rossi', { gender: 'x' }), /gender takes/);
  await assert.rejects(sv.people('Rossi', { years: ['abc'] }), /years takes/);
  await assert.rejects(sv.people('Rossi', { page: 0 }), /page and size/);
});

test('person in full: notes and sources as text', async () => {
  const { sv, calls } = loaded();
  const p = await sv.person('#7');
  assert.deepEqual(calls[0].body, { filter: [{ varName: 'id', searchTerm: [7], op: 'in' }], page: 1, page_size: 1 });
  assert.equal(p.notes, 'Shipped with a child');
  assert.deepEqual(p.sources, [{ title: 'Manifest of the Example, 1-2-1835', ref: 'MAN', bib: '"Manifest of the Example" & more.', notes: 'FULL REF: x DOC TYPE: y', link: 'https://zotero.example/1' }]);
  assert.equal(await sv.person(8), 'no person 8');
  await assert.rejects(sv.person('Rossi'), /not an id/);
});

test('enslavers and one enslaver, people 100 at a time', async () => {
  const { sv, calls } = loaded();
  const r = await sv.enslavers('Bianchi', { size: 1 });
  assert.deepEqual(calls[0].body, { filter: [{ varName: 'principal_alias', searchTerm: 'Bianchi', op: 'icontains' }], page: 1, page_size: 1 });
  assert.equal(r.enslavers[0].peopleCount, 150);
  assert.equal(r.enslavers[0].people.length, 5);
  assert.equal(r.enslavers[0].place, 'Town X');
  const e = await sv.enslaver(30);
  assert.equal(e.peopleShown, '1-100');
  assert.equal(e.people.length, 100);
  const more = await sv.enslaver(30, { from: 101 });
  assert.equal(more.peopleShown, '101-150');
  assert.deepEqual(more.people[0], { id: 200, name: 'Person 101' });
  assert.equal(more.sources[0].title, 'Manifest of the Example, 1-2-1835');
  await assert.rejects(sv.enslavers(''), /give a name/);
});

test('voyage: dates, places, people, link', async () => {
  const { sv, calls } = loaded();
  const v = await sv.voyage(70);
  assert.deepEqual(calls[0].body, { filter: [{ varName: 'voyage_id', searchTerm: [70], op: 'in' }], page: 1, page_size: 1 });
  assert.equal(v.departed, '1835-09-01');
  assert.equal(v.landed, '1835');
  assert.deepEqual(v.from, ['Town X']);
  assert.deepEqual(v.to, ['Town Y']);
  assert.equal(v.rig, 'Brig');
  assert.deepEqual(v.people, [{ id: 7, name: 'Rossi, Maria' }]);
  assert.equal(v.link, 'https://www.slavevoyages.org/voyage/70');
  assert.equal(await sv.voyage(71), 'no voyage 71');
});

test('a 429, other errors and a page with no token come back as strings', async () => {
  assert.match(await loaded({ status: 429 }).sv.people('Rossi'), /^HTTP 429 .*stop and wait 30 minutes/);
  assert.equal(await loaded({ status: 500 }).sv.voyage(70), 'HTTP 500');
  const none = loaded({ token: null });
  assert.match(await none.sv.people('Rossi'), /no API token on this page/);
  assert.equal(none.calls.length, 0);
});
