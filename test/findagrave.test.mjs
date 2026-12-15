import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOMParser } from './fixtures/minidom.mjs';

// ---- fake pages, shaped like the site's own (made-up people) ----
const hit = (id, name, dates, cem, place, plot) => `
<div class="memorial-item px-2 row" id="sr-${id}"><div class="col-12"><a href="/memorial/${id}/x">
<div class="memorial-item--info"><h2 class="name-grave d-flex"><i class="pe-2">${name}</i>
<button class="copy-id" data-id="${id}">${id}</button></h2><b class="birthDeathDates fw-light">${dates}</b></div></a></div>
<div class="memorial-item---cemet col-12"><form action="/cemetery/${cem[0]}/x"><button type="submit">${cem[1]}</button></form>
<p class="addr-cemet mb-1"> ${place} </p>${plot ? `<p class="addr-cemet mb-1"><span class="text-muted">Plot info:</span> <strong>${plot}</strong></p>` : ''}</div></div>`;
const SEARCH = `<html><body><h1>
  41 matching records found for</h1>
<div class="memorial-item row"><div>an ad</div></div>
${hit(111, 'Pietro Rossi', '1880 &ndash; 12 Mar 1931', [55, 'Saint Mary&#39;s Cemetery'], 'Town X, Some County, Ohio', 'Sec. 4')}
${hit(222, 'Maria Rossi', '3 May 1884 – 1950', [55, 'Saint Mary&#39;s Cemetery'], 'Town X, Some County, Ohio', '')}
</body></html>`;
const MEMORIAL = `<html><body id="memorial-summary"><script>var x = "<h1 id='bio-name'>not me</h1>";</script>
<h1 id="bio-name" class="bio-name" itemprop="name">Pietro Rossi <b class="icon-vet badge"><span aria-hidden="true">V</span><span class="visually-hidden">Veteran</span></b></h1>
<dl><dd><time id="birthDateLabel" itemprop="birthDate">1880</time><div id="birthLocationLabel" class="place"> Town Y, Italy </div></dd>
<dd><span id="deathDateLabel" class="info">12 Mar 1931 (aged 50–51)</span><div id="deathLocationLabel"> Town X, Some County, Ohio, USA </div></dd>
<dd><div class="info"><a href="/cemetery/55/saint-marys" itemprop="url"><span id="cemeteryNameLabel">Saint Mary's Cemetery</span></a></div>
<span id="cemeteryCityName">Town X</span>, <span id="cemeteryCountyName">Some County</span>, <span id="cemeteryStateName">Ohio</span>, <span id="cemeteryCountryName">USA</span>
<span id="gpsLocation"><a href="http://maps.google.com/maps?q=41.1,-80.6&amp;spn=0.004" id="gpsValue">Show Map</a></span></dd></dl>
<span id="plotValueLabel" class="info">Sec. 4</span>
<p id="inscriptionValue">PIETRO ROSSI<br>1880 - 1931</p>
<div id="fullBio">Came over in 1902.<br><br>Worked in the mill.</div>
<div class="overview-panel data-family"><h2 id="familyLabel">Family Members</h2><div id="family-grid">
<b id="parentsLabel" class="label-relation">Parents</b><ul class="member-family" aria-labelledby="parentsLabel">
<li><a href="/memorial/333/giovanni-rossi"><div class="member-item"><h3 itemprop="name"> Giovanni Rossi </h3>
<p class="life"><span id="familyBirthLabel" itemprop="birthDate">1850</span>–<span id="familyDeathLabel" itemprop="deathDate">1920</span></p></div></a></li></ul>
<b id="spouseLabel" class="label-relation">Spouse</b><ul class="member-family" aria-labelledby="spouseLabel">
<li><a href="/memorial/222/maria-rossi"><div class="member-item"><h3 itemprop="name"> Maria Rossi </h3>
<p class="life"><span itemprop="birthDate">1884</span>–<span itemprop="deathDate">1950</span></p></div></a></li></ul></div></div>
<input type="hidden" id="originallyCreatedBy" value="Originally Created by: A. Volunteer (123)">
<input type="hidden" id="addedDate" value="Added: 2019-07-21T18:13:19.000Z">
<div id="citationInfo"><em>Find a Grave</em>, database and images (<a href="https://www.findagrave.com/memorial/111/pietro-rossi">https://www.findagrave.com/memorial/111/pietro-rossi</a>: accessed <span id="dateHolder"></span>), memorial page for Pietro Rossi</div>
</body></html>`;
const photo = (id, src, by, on, type, caption) => `
<div class="viewer-item carousel-item" data-photo-id="${id}"><div class="viewer-item---pic"><img data-src="${src}" class="lazyload"></div>
<div class="carousel-footer"><div class="viewer-item---caption"><div class="photo-text p-sm-2">${caption}</div></div>
<p class="added-by"><b>Added by:&nbsp;</b> <a href="/user/profile/1">${by}</a> on ${on}</p><p><b>Photo type:</b> ${type}</p></div></div>`;
const PHOTOS = `<html><body><a data-photo-id="9" id="main-photo"><img src="https://images.findagrave.com/photos/2019/1/111_a.jpeg?size=photos250"></a>
${photo(9, 'https://images.findagrave.com/photos/2019/1/111_a.jpeg', 'A. Volunteer', '21 Jul 2019', 'Grave', '')}
${photo(10, 'https://images.findagrave.com/photos/2020/2/111_b.jpg?v=17', 'B. Helper', '1 Jan 2020', 'Person', 'At the mill')}
</body></html>`;
const cem = (id, name, city) => `<div class="row g-0 memorial-item border-bottom" id="cem-${id}">
<a class="d-flex" href="/cemetery/${id}/ x " data-cemetery-name="${name}" data-location="{&quot;city&quot;:&quot;${city}&quot;,&quot;county&quot;:&quot;Some County&quot;,&quot;state&quot;:&quot;Ohio&quot;,&quot;country&quot;:&quot;United States of America&quot;}">
<h3 class="name-grave"> ${name} </h3><p class="addr-cemet">12 Main St</p></a>
<ul><li><a href="/cemetery/${id}/memorial-search" class="mem-count"><span class="memorials">1,234</span> memorials</a></li></ul></div>`;
const CEMETERIES = `<html><body><div class="memorial-item" id="cem-search-button"></div>${cem(55, "Saint Mary's Cemetery", 'Town X')}${cem(56, 'Saint Mary Old Cemetery', 'Town Y')}</body></html>`;
const TYPEAHEAD = { data: { locationsByTypeahead: { total: 1, locations: [
  { id: 'city_99', locations: [{ city: 'Town X', county: 'Some County', state: 'Ohio', country: 'USA' }], names: [{ name: 'Town X' }] },
] } } };

function browser({ status, pages = {} } = {}) {
  const calls = [];
  const saved = [];
  const fetch = async (u, opts) => {
    calls.push({ url: u, opts });
    if (status) return { ok: false, status };
    const url = new URL(u);
    if (url.hostname === 'images.findagrave.com') return { ok: true, status: 200, blob: async () => 'IMG:' + url.pathname };
    const body = url.pathname === '/orc/graphql' ? JSON.stringify(pages.graphql ?? TYPEAHEAD)
      : url.pathname === '/cemetery/search' ? pages.cemeteries ?? CEMETERIES
      : /\/photo$/.test(url.pathname) ? pages.photos ?? PHOTOS
        : /^\/memorial\/\d+$/.test(url.pathname) ? pages.memorial ?? MEMORIAL
          : pages.search ?? SEARCH;
    return { ok: true, status: 200, text: async () => body };
  };
  const document = {
    body: { appendChild() {} },
    createElement: () => ({ click() { saved.push(this.download); }, remove() {} }),
  };
  const URL_ = Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x', revokeObjectURL() {} });
  const window = {};
  // page.js save() frees each download after 60 s; don't hold the test run open for it.
  const timer = (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; };
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', 'DOMParser', 'URL',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, timer, DOMParser, URL_);
  run('page.js');
  return { fg: run('findagrave.js') && window.agentree.fg, A: window.agentree, calls, saved, run };
}

test('findagrave.js needs page.js first', () => {
  const window = {};
  assert.throws(() => new Function('window', readFileSync(new URL('../browser/findagrave.js', import.meta.url), 'utf8'))(window), /paste browser\/page.js first/);
});

test('search: the site\'s fields, hits, total and pages', async () => {
  const b = browser();
  const r = await b.fg.search({ first: 'Pietro', last: 'Rossi', born: 1880, bornRange: 5, died: 1931, location: 'city_99', maiden: true, page: 2 });
  const u = new URL(b.calls[0].url);
  assert.equal(u.pathname, '/memorial/search');
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    firstname: 'Pietro', lastname: 'Rossi', birthyear: '1880', birthyearfilter: '5', deathyear: '1931', deathyearfilter: 'exact',
    locationId: 'city_99', includeMaidenName: 'true', page: '2',
  });
  assert.equal(b.calls[0].opts.credentials, 'include');
  assert.deepEqual(r, {
    total: 41, page: 2, pages: 3, hits: [
      { id: '111', name: 'Pietro Rossi', dates: '1880 - 12 Mar 1931', cemetery: { id: '55', name: "Saint Mary's Cemetery" }, place: 'Town X, Some County, Ohio', plot: 'Sec. 4', link: 'https://www.findagrave.com/memorial/111' },
      { id: '222', name: 'Maria Rossi', dates: '3 May 1884 - 1950', cemetery: { id: '55', name: "Saint Mary's Cemetery" }, place: 'Town X, Some County, Ohio', plot: '', link: 'https://www.findagrave.com/memorial/222' },
    ],
  });
});

test('search: in one cemetery; bad options throw', async () => {
  const b = browser();
  await b.fg.search({ last: 'Rossi', cemetery: 55, died: 1918, diedRange: 'before' });
  const u = new URL(b.calls[0].url);
  assert.equal(u.pathname, '/cemetery/55/memorial-search');
  assert.equal(u.searchParams.get('deathyearfilter'), 'before');
  assert.equal(u.searchParams.has('page'), false);
  await assert.rejects(b.fg.search({}), /give a first or last name/);
  await assert.rejects(b.fg.search({ last: 'Rossi', born: 'about 1880' }), /born takes a year/);
  await assert.rejects(b.fg.search({ last: 'Rossi', born: 1880, bornRange: 2 }), /bornRange takes exact, before, after, 1, 3/);
  await assert.rejects(b.fg.search({ last: 'Rossi', location: 'Town X' }), /location takes an id from locations\(\)/);
  await assert.rejects(b.fg.search({ last: 'Rossi', cemetery: 'Saint Mary' }), /cemetery takes a cemetery id/);
  assert.equal(b.calls.length, 1);
});

test('locations: the site\'s place lookup', async () => {
  const b = browser();
  assert.deepEqual(await b.fg.locations('Town X'), [{ id: 'city_99', name: 'Town X, Some County, Ohio, USA' }]);
  assert.equal(new URL(b.calls[0].url).pathname, '/orc/graphql');
  const sent = JSON.parse(b.calls[0].opts.body);
  assert.equal(b.calls[0].opts.method, 'POST');
  assert.match(sent.query, /^query locationTypeahead\(\$search: LocationSearchInput\)/);
  assert.equal(sent.variables.search.name, 'Town X');
  assert.match(await browser({ pages: { graphql: { errors: [{ message: 'PersistedQueryNotFound' }] } } }).fg.locations('Town X'), /changed its place lookup/);
  await assert.rejects(b.fg.locations(' '), /give a place name/);
});

test('cemeteries: by name and place, 20 a page with no total', async () => {
  const b = browser();
  const r = await b.fg.cemeteries({ name: 'Saint Mary', location: 'city_99', page: 2 });
  const u = new URL(b.calls[0].url);
  assert.equal(u.pathname, '/cemetery/search');
  assert.deepEqual(Object.fromEntries(u.searchParams), { name: 'Saint Mary', locationId: 'city_99', page: '2' });
  assert.deepEqual(r, { page: 2, more: false, hits: [
    { id: '55', name: "Saint Mary's Cemetery", place: 'Town X, Some County, Ohio, United States of America', memorials: 1234, link: 'https://www.findagrave.com/cemetery/55' },
    { id: '56', name: 'Saint Mary Old Cemetery', place: 'Town Y, Some County, Ohio, United States of America', memorials: 1234, link: 'https://www.findagrave.com/cemetery/56' },
  ] });
  const many = browser({ pages: { cemeteries: '<html><body>' + Array.from({ length: 20 }, (_, i) => cem(i + 1, 'C' + i, 'Town X')).join('') + '</body></html>' } });
  assert.equal((await many.fg.cemeteries({ name: 'C' })).more, true);
  await assert.rejects(b.fg.cemeteries({}), /give a cemetery name/);
  await assert.rejects(b.fg.cemeteries({ name: 'Saint Mary', location: 'Town X' }), /location takes an id/);
});

test('memorial: vitals, burial, inscription, bio, family, citation', async () => {
  const b = browser();
  const m = await b.fg.memorial('https://www.findagrave.com/memorial/111/pietro-rossi');
  assert.equal(b.calls[0].url, 'https://www.findagrave.com/memorial/111');
  assert.match(m.citation, /^Find a Grave, database and images \(https:\/\/www\.findagrave\.com\/memorial\/111\/pietro-rossi: accessed \d{1,2} \w+ \d{4}\), memorial page for Pietro Rossi$/);
  delete m.citation;
  assert.deepEqual(m, {
    id: '111', name: 'Pietro Rossi', veteran: true, famous: false,
    birth: { date: '1880', place: 'Town Y, Italy' },
    death: { date: '12 Mar 1931 (aged 50–51)', place: 'Town X, Some County, Ohio, USA' },
    burial: { cemetery: { id: '55', name: "Saint Mary's Cemetery" }, place: 'Town X, Some County, Ohio, USA', plot: 'Sec. 4', gps: { lat: 41.1, lon: -80.6 } },
    inscription: 'PIETRO ROSSI\n1880 - 1931',
    bio: 'Came over in 1902.\nWorked in the mill.',
    family: {
      Parents: [{ id: '333', name: 'Giovanni Rossi', born: '1850', died: '1920' }],
      Spouse: [{ id: '222', name: 'Maria Rossi', born: '1884', died: '1950' }],
    },
    createdBy: 'A. Volunteer (123)', added: '2019-07-21',
    link: 'https://www.findagrave.com/memorial/111',
  });
  assert.equal(await browser({ pages: { memorial: '<html><body>gone</body></html>' } }).fg.memorial(5), 'memorial 5 not found');
  await assert.rejects(b.fg.memorial('Pietro'), /not a memorial id or link/);
});

test('photos: every photo at full size; tasks save them as <prefix>-<n>.jpg', async () => {
  const b = browser();
  const p = await b.fg.photos(111);
  assert.equal(new URL(b.calls[0].url).pathname, '/memorial/111/-/photo');
  assert.deepEqual(p, [
    { n: 1, photoId: '9', url: 'https://images.findagrave.com/photos/2019/1/111_a.jpeg', type: 'Grave', caption: '', addedBy: 'A. Volunteer', added: '21 Jul 2019' },
    { n: 2, photoId: '10', url: 'https://images.findagrave.com/photos/2020/2/111_b.jpg?v=17', type: 'Person', caption: 'At the mill', addedBy: 'B. Helper', added: '1 Jan 2020' },
  ]);
  const results = [];
  for (const t of b.fg.tasks('fg111', p)) results.push(await t());
  assert.deepEqual(results, ['fg111-1.jpg:ok', 'fg111-2.jpg:ok']);
  assert.deepEqual(b.saved, ['fg111-1.jpg', 'fg111-2.jpg']);
  assert.throws(() => b.fg.tasks('x', [{ n: 1, url: 'https://example.com/a.jpg' }]), /not a Find a Grave photo/);
});

test('a 429, a 403 and a bot check come back as strings', async () => {
  assert.match(await browser({ status: 429 }).fg.search({ last: 'Rossi' }), /^HTTP 429 .*stop and wait 30 minutes/);
  assert.match(await browser({ status: 403 }).fg.memorial(1), /^HTTP 403: the site answered a bot check/);
  assert.match(await browser({ status: 429 }).fg.locations('Town X'), /^HTTP 429/);
  assert.equal(await browser({ status: 500 }).fg.photos(1), 'HTTP 500');
  const bot = '<html><head><title>Just a moment...</title></head><body></body></html>';
  assert.match(await browser({ pages: { search: bot } }).fg.search({ last: 'Rossi' }), /bot check/);
});
