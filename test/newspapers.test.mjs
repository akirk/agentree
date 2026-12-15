import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// page.js + newspapers.js, run as function bodies against a fake site.
const TOKEN = 'h.' + Buffer.from(JSON.stringify({ p: 300, u: 42 })).toString('base64url') + '.s';
const AUTH = {
  image: {
    imageId: 300, publicationId: 70, publicationTitle: 'The Town X Herald', date: '1901-03-04', edition: 'Main Edition',
    title: '5', location: 'Town X, Missouri', language: 'eng', width: 4000, height: 5000, canView: true,
  },
  iat: TOKEN,
  rights: { Download: { allowed: true, fcfToken: TOKEN } },
};
const PAGE_HIT = {
  type: 'page', publication: { id: 70, canonicalId: 7, name: 'The Town X Herald', location: 'Town X, Missouri' },
  page: { date: '1901-03-04', id: 300, pageNumber: '5' },
};
const OBIT_HIT = {
  type: 'obituary', publication: { id: 71, name: 'The Town Y News', location: 'Town Y, Ohio' },
  page: { date: '1950-01-02', id: 301, pageNumber: '8' }, articleId: 'a1',
  obituary: { id: 'a1', deathDate: '1949-12-30', deathLocation: 'Town Y', rectangle: { x: 1, y: 2, width: 3, height: 4 }, self: { givenName: 'Pietro', surname: 'Rossi' } },
};
const ARTICLES = {
  obituaries: [{
    id: 'o1', rectangle: { x: 400, y: 1000, width: 800, height: 500 }, extractionKey: 1, excluded: false,
    extraction: {
      self: { FullName: ['ROSSI-Pietro Rossi,'], GivenName: ['Pietro'], Surname: ['Rossi'], DeathDates: [{ value: 'Jan. 1, 1950' }], Gender: 'Male' },
      spouses: [{ FullName: ['Maria Bianchi Rossi;'], Surname: ['Rossi'] }],
      otherPlaces: ['Town Y', 'Town Y', 'Town Z'],
      otherOrganizations: ['Smith &amp; Sons'],
    },
  }, { id: 'o2', excluded: true, rectangle: { x: 0, y: 0, width: 1, height: 1 } }],
  marriages: [{
    id: 'm1', articleId: 'ma1', rectangle: { x: 0, y: 0, width: 2000, height: 1000 },
    marriage: { self: { fullName: 'Luigi Rossi,', givenName: 'Luigi', surname: 'Rossi', residencePlaces: ['Town X'] }, spouse: { givenName: 'Anna', surname: 'Verdi' } },
  }],
  births: [],
  enslavements: [{ id: 'e1', polygon: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.25 }, { x: 0.2, y: 0.4 }] }],
  everydayStories: [{ id: 's1' }, { id: 's2' }],
  crimeArticles: [{ id: 'c1' }],
};

function site({ status, html } = {}) {
  const calls = [];
  const json = body => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(body) });
  const fetch = async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers });
    if (status) return { ok: false, status, headers: { get: () => '' }, text: async () => '' };
    if (html) return { ok: true, status: 200, headers: { get: () => 'text/html' }, text: async () => '<!doctype html><html></html>' };
    const u = new URL('https://www.newspapers.com' + url);
    if (u.pathname === '/api/search/query') {
      if (u.searchParams.get('count') === '0') {
        return json({ facets: { publication: [{ value: 7, title: 'The Town X Herald', location: 'Town X, Missouri', count: 9 }], region: [{ value: 'us-mo', count: 9 }], entity: [{ value: 'page', count: 9 }] }, records: [] });
      }
      return json({ recordCount: 2, nextStart: 'CUR2', records: [PAGE_HIT, OBIT_HIT] });
    }
    if (u.pathname === '/api/client/image/authorize/') return u.searchParams.get('id') === '999' ? json({ ...AUTH, image: { ...AUTH.image, canView: false } }) : json(AUTH);
    if (u.pathname === '/api/search/hits') return json([[{ relevanceIndex: 1, x: 2000, y: 2500, width: 400, height: 500 }, { relevanceIndex: 0, x: 0, y: 0, width: 400, height: 500 }]]);
    if (u.pathname === '/api/article/page/300/articles') return json(ARTICLES);
    if (u.pathname === '/api/client/image/ocr/') return u.searchParams.get('objectId') === 'o1' ? json({ ocr: 'ROSSI-Pietro Rossi, of Town Y' }) : { ok: false, status: 404, headers: { get: () => '' }, text: async () => '' };
    if (u.pathname === '/api/browse/get-issue/7/1901-03-04') return json({ publicationId: 7, date: '1901-03-04', editions: [{ pages: [{ id: 298, number: '1' }, { id: 299, number: '2' }] }] });
    if (u.pathname === '/api/browse/get-issue/7/1901-03-05') return json({ publicationId: 7, date: '1901-03-05', editions: [] });
    if (u.pathname === '/img/img') return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, blob: async () => new Blob(['x']) };
    return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '' };
  };
  const saved = [];
  const document = { body: { appendChild() {} }, createElement: () => ({ click() { saved.push(this.download); }, remove() {} }) };
  const URL_ = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
  const window = {};
  // Short pauses run at once; the 90 s fetch timeout stays and doesn't hold the test open.
  const timer = (fn, ms) => { const t = setTimeout(fn, ms >= 60000 ? ms : 0); if (ms >= 60000) t.unref(); return t; };
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', 'URL',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, timer, URL_);
  return { window, run, calls, saved };
}

function loaded(o) {
  const s = site(o);
  s.run('page.js');
  s.run('newspapers.js');
  return { ...s, news: s.window.agentree.news, A: s.window.agentree };
}

test('newspapers.js needs page.js first', () => {
  const s = site();
  assert.throws(() => s.run('newspapers.js'), /paste browser\/page.js first/);
  s.run('page.js');
  assert.equal(s.run('newspapers.js'), 'agentree newspapers helpers ready');
});

test('search: filters, paging, page and obituary hits', async () => {
  const { news, calls } = loaded();
  const r = await news.search('Rossi', { from: 1901, to: '1901-12-31', region: ['US-MO', 'us-ks'], papers: [7, 8], kinds: ['obituary', 'marriage'], count: 5, next: 'CUR1' });
  const q = Object.fromEntries(new URL('https://x' + calls[0].url).searchParams);
  assert.deepEqual(q, {
    keyword: 'Rossi', 'entity-types': 'obituary,marriage', 'date-start': '1901', 'date-end': '1901-12-31',
    region: 'us-mo,us-ks', 'publication-ids': '7,8', start: 'CUR1', count: '5',
  });
  assert.equal(r.total, 2);
  assert.equal(r.next, 'CUR2');
  assert.deepEqual(r.hits[0], {
    kind: 'page', page: 300, date: '1901-03-04', paper: 'The Town X Herald', paperId: 7, place: 'Town X, Missouri',
    pageNumber: '5', article: null, fields: {}, link: 'https://www.newspapers.com/image/300/',
  });
  assert.equal(r.hits[1].paperId, 71);
  assert.deepEqual(r.hits[1].fields, { deathDate: '1949-12-30', deathLocation: 'Town Y', self: 'Pietro Rossi' });
  assert.equal(r.hits[1].link, 'https://www.newspapers.com/image/301/?article=a1');
  await news.search('Rossi Town X');
  const q2 = new URL('https://x' + calls[1].url).searchParams;
  assert.equal(q2.get('entity-types'), 'page');
  assert.equal(q2.get('start'), '*');
  assert.equal(q2.get('count'), '20');
  await assert.rejects(news.search(''), /give words/);
  await assert.rejects(news.search('Rossi', { from: '1901-3' }), /from takes a year/);
});

test('facets: papers, regions, kinds', async () => {
  const { news, calls } = loaded();
  assert.deepEqual(await news.facets('Rossi', { from: 1901 }), {
    papers: [{ id: 7, title: 'The Town X Herald', place: 'Town X, Missouri', count: 9 }],
    regions: [{ code: 'us-mo', count: 9 }],
    kinds: [{ kind: 'page', count: 9 }],
  });
  assert.equal(new URL('https://x' + calls[0].url).searchParams.get('facet-publication'), '20');
});

test('page, issue and hits', async () => {
  const { news } = loaded();
  assert.deepEqual(await news.page('https://www.newspapers.com/image/300/?terms=Rossi'), {
    id: 300, paper: 'The Town X Herald', paperId: 70, date: '1901-03-04', edition: 'Main Edition', page: '5',
    place: 'Town X, Missouri', language: 'eng', width: 4000, height: 5000, canView: true, download: true,
    link: 'https://www.newspapers.com/image/300/',
  });
  await assert.rejects(news.page('Rossi'), /not a page id/);
  assert.deepEqual(await news.issue(7, '1901-03-04'), {
    paperId: 7, date: '1901-03-04', editions: [{ pages: [{ n: 1, id: 298, page: '1' }, { n: 2, id: 299, page: '2' }] }],
  });
  assert.equal(await news.issue(7, '1901-03-05'), 'no issue of paper 7 on 1901-03-05');
  await assert.rejects(news.issue(7, '1901'), /YYYY-MM-DD/);
  // Best match first, as fractions of the 4000 x 5000 page.
  assert.deepEqual(await news.hits(300, 'Pietro  Rossi'), ['0,0,0.1,0.1', '0.5,0.5,0.6,0.6']);
});

test('articles and their text', async () => {
  const { news, calls } = loaded();
  const r = await news.articles(300);
  assert.equal(calls.find(c => c.url.includes('/articles')).headers.Authorization, 'Bearer: ' + TOKEN);
  assert.equal(r.otherStories, 3);
  assert.deepEqual(r.articles, [
    {
      kind: 'obituary', article: 'o1', box: '0.1,0.2,0.3,0.3',
      fields: {
        self: 'ROSSI-Pietro Rossi', 'self DeathDates': 'Jan. 1, 1950', 'self Gender': 'Male',
        spouses: 'Maria Bianchi Rossi', otherPlaces: 'Town Y; Town Z', otherOrganizations: 'Smith & Sons',
      },
    },
    {
      kind: 'marriage', article: 'ma1', box: '0,0,0.5,0.2',
      fields: { self: 'Luigi Rossi', 'self residencePlaces': 'Town X', spouse: 'Anna Verdi' },
    },
    { kind: 'enslavement', article: 'e1', box: '0.1,0.2,0.3,0.4', fields: {} },
  ]);
  assert.equal(await news.text(300, 'o1'), 'ROSSI-Pietro Rossi, of Town Y');
  assert.equal(await news.text(300, 'zz'), 'no text for article zz on page 300');
});

test('downloads: page at the site size, a crop at full size, problems', async () => {
  const { news, A, saved, calls } = loaded();
  const tasks = [
    ...news.tasks('herald', [{ id: 300, n: 5 }, { id: 999, n: 6 }]),
    ...news.clipTasks('herald', [{ id: 300, box: '0.1,0.2,0.3,0.3', n: 90 }]),
  ];
  assert.equal(A.start(tasks), 'started 3');
  assert.equal(await A.wait(5000), '3 done DONE | problems: herald-6.jpg:not in the subscription');
  assert.deepEqual(saved, ['herald-5.jpg', 'herald-90.jpg']);
  const imgs = calls.filter(c => c.url.startsWith('/img/img?')).map(c => Object.fromEntries(new URL('https://x' + c.url).searchParams));
  // 4000 x 5000 is 20 megapixels: the site's own "Save as JPG" asks for about half the width.
  assert.equal(imgs[0].width, '2862');
  assert.equal(imgs[0].height, '3578');
  assert.equal(imgs[0].user, '42');
  assert.equal(imgs[0].iat, TOKEN);
  assert.equal(imgs[0].a, 'download');
  assert.equal(imgs[0].crop, undefined);
  assert.equal(imgs[1].crop, '400_1000_800_500');
  assert.equal(imgs[1].width, '800');
  assert.throws(() => news.clipTasks('herald', [{ id: 300, box: '0.5,0.2,0.3,0.3', n: 1 }]), /box takes/);
});

test('a 429, a sign-out and a web page come back as strings', async () => {
  assert.match(await loaded({ status: 429 }).news.search('Rossi'), /^HTTP 429 .*stop and wait 30 minutes/);
  assert.match(await loaded({ status: 401 }).news.page(300), /signed out/);
  assert.equal(await loaded({ status: 500 }).news.issue(7, '1901-03-04'), 'HTTP 500');
  assert.match(await loaded({ html: true }).news.search('Rossi'), /web page, not data/);
  const { A, news } = loaded({ status: 429 });
  A.start(news.tasks('herald', [{ id: 300, n: 1 }, { id: 300, n: 2 }]));
  assert.match(await A.wait(5000), /herald-1\.jpg:429.*STOPPED/);
});
