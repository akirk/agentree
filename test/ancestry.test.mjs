import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// page.js + ancestry.js, run as function bodies against a fake site. Names and ids are made up.
const state = o => `<html><script>window.__PRELOADED_STATE__=${JSON.stringify(o)};</script></html>`;
const SEARCH = state({
  results: {
    results: {
      hitCount: 2,
      items: [
        {
          collectionId: '100', recordId: '7', collectionTitle: 'Town X, Deaths, 1900-1950', primaryCategory: 'Death',
          imageIds: ['IMG_A-0004'],
          fields: [
            { label: 'Name', text: "<span class='bold'>Mario</span> G. <span class='bold'>Rossi</span>" },
            { label: 'Death', text: '3 Mar 1931 Town X' },
            { label: 'Mother', text: '' },
            { label: 'View Record', text: 'View Record' },
          ],
        },
        { collectionId: 200, recordId: 8, title: 'Town X Census', fields: [{ label: 'Name', text: 'Anna &amp; Rosa' }] },
      ],
    },
  },
});
// Photos and stories from members' trees, as a search across everything shows them (person ids can be negative).
const SEARCH_PHOTOS = state({
  results: {
    results: {
      hitCount: 2,
      items: [
        { collectionId: 1093, recordId: 'r1', primaryCategory: 'Pictures', fields: [], recordUrl: '/mediaui-viewer/collection/1030/tree/50/person/60/media/m-1?queryId=q' },
        { collectionId: 1095, recordId: 'r2', primaryCategory: 'Stories', fields: [], recordUrl: '/mediaui-viewer/collection/1030/tree/51/person/-61/media/m-2' },
      ],
    },
  },
});
const RECORD = `<html><dl class="table">
  <dt>Name</dt><dd data-field-name="SelfName">Mario Rossi</dd>
  <dt>Residence</dt><dd>Town X</dd>
  <dt>Residence</dt><dd><span>Town</span> Y</dd>
</dl>
<table><tr><th>Household Members (Name)</th><th>Age</th></tr><tr><td><a href="/r">Mario Rossi</a></td><td>60</td></tr></table>
<script>thumbnailComponentRender({"recordGid":{"v":"7:100:7"},"images":[{"id":"IMG_A-0004","type":null}]});</script>
<section id="sourceCitation"><h3>Citation</h3><div class="conBody sourceText textWrap"><p>Year: <em>1931</em>; Place: <em>Town X</em></p></div></section></html>`;
const viewer = (id, n, next) => state({
  viewer: {
    imageInfo: {
      error: false, dbId: '100', imageId: id, imageNumber: String(n), imageCount: '6', nextImageId: next, previousImageId: null,
      browsePath: ['Town X', '1931'], imageDownloadUrl: '/api/media/retrieval/v2/image/namespaces/100/media/' + id + '.jpg?securitytoken=t&download=True',
    },
  },
});

// Hints for one made-up person in tree T1: a record, a photo from another tree, and a person in another tree.
const HINTS = {
  error: null,
  groups: [{
    persons: [{
      Id: '11', FirstName: 'Mario', LastName: 'Rossi', BirthDate: '1880', BirthLocation: 'Town X', DeathDate: null,
      hints: [
        {
          Id: 1, Score: 800, Type: 4, RecordDatabaseId: '100', RecordId: '7', RecordImageId: 'IMG_A-0004', RecordDatabaseTitle: 'Town X Census',
          RecordFields: {
            Name: { Status: 'Same' },
            Events: [{ Type: 'Birth', Status: 'Different', Record: { Date: '1881', Place: 'Town X' } }, { Type: 'Residence', Status: 'New', Record: { Place: 'Town Y' } }],
            Family: { Father: { Nodes: [{ Status: 'New' }] } },
          },
        },
        { Id: 2, Score: 1000, Type: 3, TargetTreeId: '50', TargetPersonId: '60', MediaId: 'm-1', MediaName: 'Obituary', MediaEventDate: '1950', MediaPlace: 'Town Y', MediaCategory: 'Document' },
        { Id: 3, Score: 600, Type: 2, TreeInfo: { treeId: '70', personId: '80' }, personName: 'Mario Rossi', treeName: 'Rossi family' },
        { Id: 4, Score: 1, Type: 9 },
      ],
    }],
  }],
};
const PERSON = `<html><script type="application/json" id="person-data">${JSON.stringify({
  person: {
    PersonResearch: {
      PersonFullName: 'Mario Rossi',
      PersonFacts: [
        { TypeString: 'Name', Title: 'Person/event_name', Date: null, Place: null, Value: 'Mario Rossi', SourceCitationIDs: null },
        { TypeString: 'Birth', Title: 'Person/event_birth', Date: '1880', Place: 'Town X', Value: '', SourceCitationIDs: ['c1'] },
      ],
      PersonFamily: { Fathers: [{ Id: 81, FullName: 'Luigi Rossi', LifeRange: '1850&ndash;1920' }], Children: [[{ Id: 82, FullName: 'Anna Rossi', LifeRange: null }]] },
      PersonSources: [{ CitationId: 'c1', Title: 'Town X Census', Detail: 'Year: <em>1900</em>', DatabaseId: '100', RecordId: '7', RecordImageId: null }],
    },
  },
})}</script></html>`;

function site() {
  const calls = [];
  const html = (body, url = '') => ({ ok: true, url, text: async () => body });
  const json = o => ({ ok: true, json: async () => o });
  const fetch = async (url, opts) => {
    calls.push(opts?.method === 'POST' ? 'POST ' + url : url);
    if (url.startsWith('/hintsui-personhints/api/ignorehint?')) return { ok: true, status: url.includes('hintid=99') ? 429 : 200 };
    // Browse list of collection 100: State X > Town X > 1910 > a book of 2 images. Collection 101 is signed out.
    if (url.startsWith('/api/browse-collection/100/hierarchy?')) {
      const path = new URLSearchParams(url.split('?')[1]).get('path') || '';
      const levels = {
        '': [{ value: 'State X', imageId: 'IMG_A-0001' }],
        'State X': [{ value: 'Town X', imageId: 'IMG_A-0001' }, { value: 'Town Y' }],
        'State X|Town X': [{ value: '1910', imageId: 'IMG_A-0001' }],
        'State X|Town X|1910': [{ value: 'Town X Directory, 1910', imageId: 'IMG_A-0001' }],
        'State X|Town X|1910|Town X Directory, 1910': [{ value: '1', imageId: 'IMG_A-0001' }, { value: '2', imageId: 'IMG_A-0002' }],
      };
      return json(levels[path] ?? []);
    }
    if (url.startsWith('/api/browse-collection/101/')) return { ok: true, url: 'https://www.ancestry.com/account/signin?returnUrl=x', json: async () => { throw new Error('html'); } };
    if (url === '/api/person-picker/trees?rights=all') return json({ AllTrees: [{ TreeId: 5, Name: 'Rossi tree', IsOwner: true }] });
    // Tree 5 exports after two checks; tree 6 fails; tree 7 is not the user's.
    if (url.startsWith('/api/treesui-list/trees/')) {
      const tree = url.split('/')[4];
      if (tree === '7') return { ok: false, status: 403 };
      const n = calls.filter(u => u.startsWith('/api/treesui-list/trees/' + tree + '/export')).length;
      const status = tree === '6' && n > 1 ? 'FAILED' : n >= 3 ? 'FINISHED' : n === 1 ? 'WAITING' : 'RUNNING';
      return json({ format: 'GED', id: 'e-' + tree, treeid: Number(tree), status, prog: status === 'FINISHED' ? 100 : 10 });
    }
    if (url.startsWith('/api/media/retrieval/v2/stream/')) return { ok: true, status: 200, blob: async () => new Blob(['PK']) };
    if (url === '/hints/api/tree/T1/summary') return json({ TotalPendingHintsCount: 4, RecordHintsCount: 1, ImageHintsCount: 1, PersonHintsCount: 1, StoryHintsCount: 0 });
    if (url.startsWith('/hints/api/tree/T1/')) {
      // Like the site, a page size can miss rows: page 1 at size 25 lacks hint 5, page 1 at size 10 has it.
      const q = new URLSearchParams(url.split('?')[1]);
      if (q.get('pn') !== '1') return json({ error: null, groups: [] });
      if (q.get('ps') !== '10') return json(HINTS);
      const p = HINTS.groups[0].persons[0];
      return json({ error: null, groups: [{ persons: [{ ...p, hints: [...p.hints, { Id: 5, Score: 900, Type: 3, TargetTreeId: '50', TargetPersonId: '61', MediaId: 'm-2', MediaName: 'Baptism' }] }] }] });
    }
    if (url.startsWith('/api/media/viewer/v2/trees/50/media?id=m-1')) {
      return json({ title: 'Obituary', date: '1950', location: 'Town Y', description: '', category: 'photo', subcategory: 'document', owner: { displayName: 'A member' }, originWebAddress: 'https://example.org/clip', ext: 'jpeg', collectionId: 1093 });
    }
    // A photo copied from another member's tree: its image is stored under the original's id.
    if (url.startsWith('/api/media/viewer/v2/trees/50/media?id=m-3')) {
      return json({ title: 'Index card', category: 'photo', subcategory: 'document', owner: { displayName: 'A member' }, ext: 'jpeg', collectionId: 1093, id: 'm-3', ms_lookup_id: 'orig-3', originalMid: 'm-3' });
    }
    if (url === '/family-tree/person/tree/70/person/80/facts') return html(PERSON);
    if (url === '/family-tree/person/tree/70/person/81/facts') return html('<html>private</html>');
    if (url.startsWith('/search/collections/100/records/7')) return html(RECORD);
    if (url.startsWith('/search/collections/999/records/')) return html('<html></html>', 'https://www.ancestry.com/account/signin?returnUrl=x');
    if (url.startsWith('/search/collections/1093/records/')) return { ok: false, status: 404 };
    if (url.startsWith('/search/?name=Photo')) return html(SEARCH_PHOTOS);
    if (url.startsWith('/search/')) return html(SEARCH);
    if (url === '/imageviewer/collections/100/images/IMG_A-0004') return html(viewer('IMG_A-0004', 4, 'IMG_A-0005'));
    if (url === '/imageviewer/collections/100/images/IMG_A-0005') return html(viewer('IMG_A-0005', 5, 'IMG_A-0006'));
    if (url === '/imageviewer/collections/100/images/IMG_A-0006') return html(viewer('IMG_A-0006', 6, null));
    if (url === '/imageviewer/collections/100/images/NOPE') return html(state({ viewer: { imageInfo: { error: true } } }));
    if (url === '/imageviewer/collections/100/images/BUSY') return { ok: false, status: 429 };
    if (url.includes('IMG_A-0005.jpg')) return { ok: false, status: 403 };
    if (url.startsWith('/api/media/retrieval/v2/image/')) return { ok: true, status: 200, blob: async () => new Blob(['x']) };
    if (url.startsWith('/api/media/viewer/')) return { ok: false, status: 404 };
    return { ok: false, status: 404 };
  };
  const saved = [];
  const clicks = [];
  const frames = [];
  const answers = [];
  // A hidden review page: hint 2 offers "Save to Mario Rossi", hint 6 offers another name.
  // Save and Ignore post a request that answers after the frame's next load event, as on the site.
  const frame = () => {
    const on = [];
    const fire = () => { const fs = on.splice(0); fs.forEach(fn => fn()); };
    const f = {
      style: {}, contentDocument: null, removed: false, fire,
      contentWindow: {
        location: { href: '' },
        fetch: url => new Promise(res => setTimeout(() => { answers.push({ url, removed: f.removed }); res({ ok: true }); }, 30)),
      },
      addEventListener(type, fn) { if (type === 'load') on.push(fn); },
      remove() { this.removed = true; },
      set src(u) {
        const hid = new URLSearchParams(u.split('?')[1]).get('hid');
        f.url = u;
        f.contentWindow.location.href = 'https://www.ancestry.com' + u;
        if (u.startsWith('/merge/')) return merge(f, hid);
        const save = { textContent: ' Save ', click() {
          clicks.push(hid);
          f.contentWindow.fetch('/api/save?hid=' + hid, { method: 'POST' });
          f.contentWindow.location.href = 'https://www.ancestry.com/hints/tree/T1/hints?hf=photo&successSource=Hint';
          setTimeout(fire, 5);
        } };
        const ignore = { textContent: 'Ignore', click() {
          clicks.push('ignore ' + hid);
          f.contentWindow.fetch('/hintsui-personhints/api/IgnoreHint?treeId=T1&personId=11&hintId=' + hid + '&timestamp=1', { method: 'POST' });
          setTimeout(fire, 5);
        } };
        const who = hid === '6' ? 'Luigi Rossi' : 'Mario Rossi';
        f.contentDocument = {
          body: { innerText: 'Obituary\nSave to ' + who + ' in your tree?\nSave\nIgnore' },
          querySelectorAll: () => [save, ignore],
        };
        setTimeout(fire, 5);
      },
    };
    frames.push(f);
    return f;
  };
  // A record hint's merge page. Death is ticked at first; the upload carries each ticked fact with its date.
  // Hint 14's page sends a new birth date even with nothing ticked; hint 15's page is for Luigi Rossi.
  const merge = (f, hid) => {
    const box = (id, checked) => ({ type: 'checkbox', id, checked, click() { this.checked = !this.checked; } });
    const boxes = [box('compare-switch', false), box('checkbox-Name-1', false), box('checkbox-Death-2', true)];
    const send = async () => {
      const events = [{ AssertionId: 'a2', CiteSource: true, Type: 'Birth' }];
      if (boxes[2].checked) events.push({ Type: 'Death', Date: '1950', CiteSource: true });
      if (hid === '14') events[0].Date = '1881';
      const body = JSON.stringify({ Nodes: { '1:99': {
        EvidencePointers: ['11:1030:T1', '7:100'], HintId: hid, HintType: 'record',
        Names: [{ Given: 'Mario', Surname: 'Rossi', AssertionId: 'a1', CiteSource: true }], Events: events, Gender: 'm',
        Family: { Father: '', Mother: '', Siblings: [], FamilyUnits: [{ Wife: '', Children: [] }] }, IsLiving: false,
      } } });
      try {
        await f.contentWindow.fetch('/api/hintsui-api/trees/T1/merge/job/upload', { method: 'POST', body });
        clicks.push('merge ' + hid);
        await f.contentWindow.fetch('/api/hintsui-api/trees/T1/merge/job/post/confirmation', { method: 'POST' });
      } catch { /* held */ }
    };
    const save = { textContent: 'Save to tree', click() { send(); } };
    const who = hid === '15' ? 'Luigi Rossi' : 'Mario Rossi';
    f.contentDocument = {
      body: { innerText: 'Mario Rossi\nin the Town X Census\n' + who + ' (1880 - )\nin your tree: Rossi tree\nGender: Male\nSave to tree' },
      querySelectorAll: sel => (sel === 'button' ? [save] : boxes),
    };
    setTimeout(f.fire, 5);
  };
  const document = {
    body: { appendChild() {} },
    createElement: tag => (tag === 'iframe' ? frame() : { click() { saved.push(this.download); }, remove() {} }),
  };
  const window = {};
  const timer = (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 60000) t.unref(); return t; };
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, timer);
  return { window, run, calls, saved, clicks, frames, answers };
}

function loaded() {
  const s = site();
  s.run('page.js');
  s.run('ancestry.js');
  return { ...s, anc: s.window.agentree.anc, A: s.window.agentree };
}

test('ancestry.js needs page.js first', () => {
  const s = site();
  assert.throws(() => s.run('ancestry.js'), /paste browser\/page.js first/);
  s.run('page.js');
  assert.equal(s.run('ancestry.js'), 'agentree ancestry helpers ready');
});

test('search reads the results from the page state', async () => {
  const { anc, calls } = loaded();
  assert.deepEqual(await anc.search({ name: 'Mario_Rossi', birth: 1880, death: '' }), {
    total: 2,
    hits: [
      {
        collection: '100', record: '7', title: 'Town X, Deaths, 1900-1950', category: 'Death', images: ['IMG_A-0004'],
        fields: { Name: 'Mario G. Rossi', Death: '3 Mar 1931 Town X' },
      },
      { collection: '200', record: '8', title: 'Town X Census', category: '', images: [], fields: { Name: 'Anna & Rosa' } },
    ],
  });
  assert.equal(calls[0], '/search/?name=Mario_Rossi&birth=1880');
  await anc.search({ name: 'A_B' }, 'cat:34');
  await anc.search({ name: 'A_B' }, 100);
  assert.deepEqual(calls.slice(1), ['/search/categories/34/?name=A_B', '/search/collections/100/?name=A_B']);
});

test('search marks photos and stories from members\' trees; record says to use photo() for them', async () => {
  const { anc } = loaded();
  const s = await anc.search({ name: 'Photo' });
  assert.deepEqual(s.hits.map(h => h.photo), [{ tree: '50', media: 'm-1' }, { tree: '51', media: 'm-2' }]);
  assert.match(await anc.record(1093, 'r1'), /^HTTP 404: no record page\. .*use photo\(tree, media\)/);
});

test('record reads fields, tables, citation and image ids', async () => {
  const { anc } = loaded();
  assert.deepEqual(await anc.record(100, 7), {
    fields: { Name: 'Mario Rossi', Residence: 'Town X', 'Residence (2)': 'Town Y' },
    tables: [[['Household Members (Name)', 'Age'], ['Mario Rossi', '60']]],
    citation: 'Year: 1931; Place: Town X',
    images: ['IMG_A-0004'],
  });
  assert.match(await anc.record(999, 1), /^signed out/);
});

test('image reads the viewer page', async () => {
  const { anc } = loaded();
  assert.deepEqual(await anc.image(100, 'IMG_A-0004'), {
    id: 'IMG_A-0004', n: 4, count: 6, next: 'IMG_A-0005', prev: null, path: ['Town X', '1931'],
    url: '/api/media/retrieval/v2/image/namespaces/100/media/IMG_A-0004.jpg?securitytoken=t&download=True',
  });
  assert.equal(await anc.image(100, 'NOPE'), 'no image data on the page');
  assert.equal(await anc.image(100, 'GONE'), 'HTTP 404');
});

test('browse lists one level of the browse list, with first image ids', async () => {
  const { anc, calls } = loaded();
  assert.deepEqual(await anc.browse(100), [{ name: 'State X', image: 'IMG_A-0001' }]);
  assert.deepEqual(await anc.browse(100, ['State X']), [{ name: 'Town X', image: 'IMG_A-0001' }, { name: 'Town Y', image: null }]);
  assert.deepEqual(await anc.browse(100, ['State X', 'Town X', '1910', 'Town X Directory, 1910']),
    [{ name: '1', image: 'IMG_A-0001' }, { name: '2', image: 'IMG_A-0002' }]);
  assert.deepEqual(calls.slice(0, 2), [
    '/api/browse-collection/100/hierarchy?getImageIds=true',
    '/api/browse-collection/100/hierarchy?path=State%20X&getImageIds=true',
  ]);
  assert.match(calls[2], /path=State%20X\|Town%20X\|1910\|Town%20X%20Directory%2C%201910&/);
  assert.deepEqual(await anc.browse(100, ['Nowhere']), []);
  assert.match(await anc.browse(101), /^signed out/);
  assert.equal(await anc.browse(102), 'HTTP 404');
});

test('tasks follow next image ids, name files by image number, report problems', async () => {
  const { anc, A, saved } = loaded();
  A.start(anc.tasks('tx31', 100, 'IMG_A-0004', 4));
  assert.equal(await A.wait(2000), '4 done DONE | problems: tx31-5.jpg:403 tx31-?:end of the set');
  assert.deepEqual(saved, ['tx31-4.jpg', 'tx31-6.jpg']);
});

test('a 429 on the viewer page stops the batch', async () => {
  const { anc, A, saved } = loaded();
  A.start([...anc.tasks('b', 100, 'BUSY', 1), ...anc.tasks('c', 100, 'IMG_A-0004', 1)]);
  assert.equal(await A.wait(2000), '1 done DONE | problems: b-?:429 STOPPED: 429 (too many requests)');
  assert.deepEqual(saved, []);
});

test('trees and hint counts', async () => {
  const { anc } = loaded();
  assert.deepEqual(await anc.trees(), [{ id: '5', name: 'Rossi tree', owner: true }]);
  assert.deepEqual(await anc.hintCounts('T1'), { all: 4, record: 1, photo: 1, tree: 1, story: 0 });
});

test('hints are grouped by person, one shape per kind', async () => {
  const { anc, calls } = loaded();
  assert.deepEqual(await anc.hints('T1'), [{
    person: { id: '11', name: 'Mario Rossi', birth: '1880, Town X', death: '' },
    hints: [
      {
        id: '1', score: 800, kind: 'record', collection: '100', record: '7', image: 'IMG_A-0004', title: 'Town X Census',
        compare: ['Name Same', 'Birth Different: 1881, Town X', 'Residence New: Town Y', 'Father New'],
      },
      { id: '2', score: 1000, kind: 'photo', tree: '50', person: '60', media: 'm-1', title: 'Obituary', date: '1950', place: 'Town Y', category: 'Document' },
      { id: '3', score: 600, kind: 'tree', tree: '70', person: '80', name: 'Mario Rossi', treeName: 'Rossi family' },
      { id: '4', score: 1, kind: 'other', type: 9 },
    ],
  }]);
  assert.equal(calls[0], '/hints/api/tree/T1/allhints?pn=1&ps=20&fn=&ln=&sortType=recent');
  await anc.hints('T1', 'tree', { page: 2, size: 50, given: 'Mario', surname: 'Rossi' });
  assert.equal(calls[1], '/hints/api/tree/T1/mtree?pn=2&ps=25&fn=Mario&ln=Rossi&sortType=recent');
  assert.match(await anc.hints('T1', 'dna'), /^kind must be/);
});

test('hints with skip leave out logged ids and say how many', async () => {
  const { anc } = loaded();
  const r = await anc.hints('T1', 'all', { skip: [1, '3', '4'] });
  assert.equal(r.skipped, 3);
  assert.deepEqual(r.people[0].hints.map(h => h.id), ['2']);
  assert.deepEqual(await anc.hints('T1', 'all', { skip: ['1', '2', '3', '4'] }), { skipped: 4, people: [] });
});

test('allHints reads every page at two sizes and merges by hint id', async () => {
  const { anc, calls } = loaded();
  const r = await anc.allHints('T1', 'photo', { pauseMs: 0, skip: ['3'] });
  assert.equal(r.total, 1);
  assert.equal(r.listed, 5);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.people[0].hints.map(h => h.id), ['1', '2', '4', '5']);
  assert.deepEqual(calls.filter(u => u.includes('/photo?')).map(u => new URLSearchParams(u.split('?')[1]).toString()), [
    'pn=1&ps=25&fn=&ln=&sortType=recent', 'pn=2&ps=25&fn=&ln=&sortType=recent',
    'pn=1&ps=10&fn=&ln=&sortType=recent', 'pn=2&ps=10&fn=&ln=&sortType=recent',
  ]);
});

const person = { id: '11', name: 'Mario Rossi' };
const photoHint = id => ({ id, kind: 'photo', tree: '50', person: '60', media: 'm-1' });

test('saveHint clicks Save on the review page when the name matches', async () => {
  const { anc, clicks, frames, answers } = loaded();
  assert.equal(await anc.saveHint('T1', person, photoHint('2')), '2:ok');
  assert.deepEqual(clicks, ['2']);
  assert.equal(frames[0].url, '/mediaui-viewer/tree/50/person/60/media/m-1?destTreeId=T1&destPersonId=11&hid=2&usePUBJs=true');
  assert.deepEqual(answers, [{ url: '/api/save?hid=2', removed: false }]);
  assert.equal(frames[0].removed, true);
});

test('ignoreHint clicks Ignore when the name matches and waits for the IgnoreHint request', async () => {
  const { anc, clicks, frames, answers } = loaded();
  assert.equal(await anc.ignoreHint('T1', person, photoHint('2')), '2:ok');
  assert.deepEqual(clicks, ['ignore 2']);
  assert.deepEqual(answers, [{ url: '/hintsui-personhints/api/IgnoreHint?treeId=T1&personId=11&hintId=2&timestamp=1', removed: false }]);
  assert.equal(frames[0].removed, true);
});

test('ignoreHint does not click on a dry run or another name', async () => {
  const { anc, clicks, frames } = loaded();
  assert.equal(await anc.ignoreHint('T1', person, photoHint('2'), { dryRun: true }), '2:would ignore for Mario Rossi');
  assert.equal(await anc.ignoreHint('T1', person, photoHint('6')), '6:the page offers to save to Luigi Rossi, not Mario Rossi');
  assert.deepEqual(clicks, []);
  assert.ok(frames.every(f => f.removed));
});

test('ignoreTasks run one at a time through start()', async () => {
  const { anc, A, clicks } = loaded();
  const tasks = anc.ignoreTasks('T1', [{ person, hint: photoHint('2') }, { person, hint: photoHint('6') }]);
  assert.equal(A.start(tasks), 'started 2');
  assert.match(A.start(tasks), /^busy/);
  assert.equal(await A.wait(5000), '2 done DONE | problems: 6:the page offers to save to Luigi Rossi, not Mario Rossi');
  assert.deepEqual(clicks, ['ignore 2']);
});

test('saveHint does not click on a dry run, another name, or a tree hint', async () => {
  const { anc, clicks, frames } = loaded();
  assert.equal(await anc.saveHint('T1', person, photoHint('2'), { dryRun: true }), '2:would save to Mario Rossi');
  assert.equal(await anc.saveHint('T1', person, photoHint('6')), '6:the page offers to save to Luigi Rossi, not Mario Rossi');
  assert.equal(await anc.saveHint('T1', person, { id: '3', kind: 'tree' }), '3:only photo and record hints can be saved');
  assert.deepEqual(clicks, []);
  assert.ok(frames.every(f => f.removed));
});

const recordHint = id => ({ id, kind: 'record', collection: '100', record: '7' });

test('saveHint saves a record hint as a source only: unticks every fact first', async () => {
  const { anc, clicks, frames, answers } = loaded();
  assert.equal(await anc.saveHint('T1', person, recordHint('13')), '13:ok');
  assert.equal(frames[0].url, '/merge/tree/T1/person/11?sourceGid=7:100&hid=13&usePUBJs=true');
  assert.deepEqual(clicks, ['merge 13']);
  assert.deepEqual(answers.map(a => a.url), ['/api/hintsui-api/trees/T1/merge/job/upload', '/api/hintsui-api/trees/T1/merge/job/post/confirmation']);
  assert.equal(frames[0].removed, true);
});

test('saveHint holds a record upload on a dry run, another name, or new facts', async () => {
  const { anc, clicks, answers, frames } = loaded();
  assert.equal(await anc.saveHint('T1', person, recordHint('13'), { dryRun: true }), '13:would save as a source for Mario Rossi');
  assert.equal(await anc.saveHint('T1', person, recordHint('15')), '15:the page offers to merge into Luigi Rossi, not Mario Rossi');
  assert.equal(await anc.saveHint('T1', person, recordHint('14')), '14:not saved: upload adds or changes Birth');
  assert.deepEqual(clicks, []);
  assert.deepEqual(answers, []);
  assert.ok(frames.every(f => f.removed));
});

test('ignoreHint ignores a record hint with the request the record page sends', async () => {
  const { anc, calls } = loaded();
  assert.equal(await anc.ignoreHint('T1', person, recordHint('1'), { dryRun: true }), '1:would ignore for Mario Rossi');
  assert.deepEqual(calls, []);
  assert.equal(await anc.ignoreHint('T1', person, recordHint('1')), '1:ok');
  assert.equal(await anc.ignoreHint('T1', person, recordHint('99')), '99:429');
  assert.deepEqual(calls, [
    'POST /hintsui-personhints/api/ignorehint?treeid=T1&personid=11&hintid=1',
    'POST /hintsui-personhints/api/ignorehint?treeid=T1&personid=11&hintid=99',
  ]);
});

test('saveTasks run one at a time through start()', async () => {
  const { anc, A, clicks } = loaded();
  const tasks = anc.saveTasks('T1', [{ person, hint: photoHint('2') }, { person, hint: photoHint('6') }]);
  assert.equal(A.start(tasks), 'started 2');
  assert.match(A.start(tasks), /^busy/);
  assert.equal(await A.wait(5000), '2 done DONE | problems: 6:the page offers to save to Luigi Rossi, not Mario Rossi');
  assert.deepEqual(clicks, ['2']);
});

test('photo gives details and the full-size address', async () => {
  const { anc } = loaded();
  assert.deepEqual(await anc.photo('50', 'm-1'), {
    title: 'Obituary', date: '1950', place: 'Town Y', description: '', category: 'photo/document', sharedBy: 'A member',
    origin: 'https://example.org/clip', ext: 'jpeg',
    url: '/api/media/retrieval/v2/image/namespaces/1093/media/m-1?client=trees-mediaservice&imageQuality=hq',
  });
  assert.equal(await anc.photo('50', 'gone'), 'HTTP 404');
});

test('photo copied from another tree gives the stored image address', async () => {
  const { anc } = loaded();
  assert.equal((await anc.photo('50', 'm-3')).url,
    '/api/media/retrieval/v2/image/namespaces/1093/media/orig-3?client=trees-mediaservice&imageQuality=hq');
});

test('person reads facts, family and cited sources from another tree', async () => {
  const { anc } = loaded();
  assert.deepEqual(await anc.person('70', '80'), {
    name: 'Mario Rossi',
    facts: [
      { what: 'Name', date: '', place: '', value: 'Mario Rossi', sources: [] },
      { what: 'Birth', date: '1880', place: 'Town X', value: '', sources: ['c1'] },
    ],
    family: {
      fathers: [{ name: 'Luigi Rossi', life: '1850–1920', id: '81' }], mothers: [], spouses: [],
      children: [{ name: 'Anna Rossi', life: '', id: '82' }], siblings: [],
    },
    sources: [{ citation: 'c1', title: 'Town X Census', detail: 'Year: 1900', collection: '100', record: '7', image: null }],
  });
  assert.match(await anc.person('70', '81'), /^no person data/);
});

test('photoTasks download hinted photos in list order', async () => {
  const { anc, A, saved } = loaded();
  A.start(anc.photoTasks('ph', [{ tree: '50', media: 'm-1' }, { tree: '50', media: 'gone' }], 3));
  assert.equal(await A.wait(2000), '2 done DONE | problems: ph-4:404');
  assert.deepEqual(saved, ['ph-3.jpeg']);
});

test('exportTasks start the export, wait for FINISHED, save the zip', async () => {
  const { anc, A, calls, saved } = loaded();
  A.start(anc.exportTasks('5', 'rossi-tree', { pollMs: 1 }));
  assert.equal(await A.wait(2000), '1 done DONE');
  assert.deepEqual(saved, ['rossi-tree.zip']);
  assert.deepEqual(calls, [
    '/api/treesui-list/trees/5/export?start=true', '/api/treesui-list/trees/5/export', '/api/treesui-list/trees/5/export',
    '/api/media/retrieval/v2/stream/namespaces/61515/media/e-5.ged?Client=Ancestry.Trees&filename=rossi-tree',
  ]);
});

test('exportTasks report a failed export and a tree the user does not own', async () => {
  const { anc, A, saved } = loaded();
  A.start([...anc.exportTasks('6', undefined, { pollMs: 1 }), ...anc.exportTasks('7', undefined, { pollMs: 1 })]);
  assert.equal(await A.wait(2000), '2 done DONE | problems: ancestry-tree-6:export failed ancestry-tree-7:403');
  assert.deepEqual(saved, []);
});
