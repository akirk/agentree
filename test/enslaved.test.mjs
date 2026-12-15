import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { card, citation, connections, details, htmlLines, record, recordId, searchUrl, showText } from '../lib/enslaved.mjs';

const personCard = `<li class="card">
    <a href='https://enslaved.org/record/person/Q7'>
        <div class='card-type'><img src='x.svg'><p>Person Record</p></div>
        <div class='card-title'>
            <h3>Pietro Rossi</h3>
        </div>
        <div class="details">
            <div class='detail'><p class='detail-title'>Sex</p><p>Male</p></div>
            <div class='detail'><p class='detail-title'>Person Status</p><p>Freed Person</p></div>
            <div class='detail'><p class='detail-title'>Place</p><p>Town X &amp; Town Y</p></div>
            <div class='detail'><p class='detail-title'>Date</p><p></p></div>
        </div>
        <div class="connectionswrap"><p>Person's Connections</p><div class="connection-menu"><h1>1 Connected Places</h1><ul><li>Place Name</li></ul></div></div>
    </a>
</li>`;

const tip = name => `<div class='detail-menu' id='tooltip'> <h1>${name}</h1> <p>About ${name}.</p> </div>`;
const personJson = {
  header: `<h4 class='last-page-header'><div class="breadcrumbs"><span id='current-title'>Pietro Rossi</span></div></h4><div class="search-title"><h1>Pietro Rossi</h1></div>`,
  description: '',
  details: `<div class="detailwrap"><div class="detail name">
  <h3  >Name </h3>
  <div class="detail-bottom"><p>Pietro Rossi</p></a></div></div><div class="detail sex">
  <h3  >Sex </h3>
  <div class="detail-bottom"><div><a class='detail-text link-to-search' href='https://enslaved.org/search/all?gender=Male'>Male</a>${tip('Male')}</div></a></div></div><div class="detail age">
<h3>Age</h3><div class="detail-bottom">
  <div>Age 8</div> - <a href='https://enslaved.org/record/event/Q11' class='highlight'>Relocation of Pietro Rossi</a></div><div class="detail-bottom">
  <div>Age 35</div> - <a href='https://enslaved.org/record/event/Q12' class='highlight'>Registration of Pietro Rossi</a></div></div><div class="detail place of origin">
  <h3 id = 'upperlabelToolTip'  >Place of Origin <div class='detail-menu detail-text' id='tooltip'> <h1>Place of Origin</h1> <p></p> </div></h3>
  <div class="detail-bottom"><div><a href='https://enslaved.org/record/place/Q20'>Town X</a></div><br></div></div><div class="detail project references">
  <h3>Project References</h3>
  <div class='detail-bottom'>
  <a href="https://archive.example/item/1" target='_blank'>https://archive.example/item/1<a>
  <br></div>
  </div></div>`,
};
const statusJson = {
  header: '<h1></h1>',
  details: `<div class="detailwrap"><div class="detail status">
  <h3>Status</h3><div class="detail-bottom">
  <div><a class='detail-text link-to-search' href='x'>Freed Person</a>${tip('Freed Person')}</div> - <a href='https://enslaved.org/record/event/Q13' class='highlight'>Manumission of Pietro Rossi</a></div></div></div>`,
};
const rolesJson = { header: '<h1></h1>', details: '' };
const uri = q => ({ type: 'uri', value: `https://lod.enslaved.org/entity/${q}` });
const lit = value => ({ type: 'literal', value });
const personConn = {
  'Person-count': 1,
  Person: [{ people: uri('Q30'), peoplename: lit('Maria Bianchi'), relationslabel: lit('Enslaver or Owner') }],
  'Event-count': 1,
  Event: [{ event: uri('Q11'), eventlabel: lit('Relocation of Pietro Rossi') }],
  'Source-count': 40,
  Source: [{ source: uri('Q40'), sourcelabel: lit('Register of Town X') }],
  'Project-count': 1,
  Project: [{ project: uri('Q5'), projectLabel: lit('Example Database') }],
};
const eventJson = {
  header: '<div class="search-title"><h1>Registration of Pietro Rossi</h1></div>',
  description: '',
  details: `<div class="detailwrap"><div class="detail date">
  <h3  >Date </h3>
  <div class="detail-bottom"><div><a href='x'>1857-03-03</a></div></a></div></div><div class="detail type">
  <h3  >Type </h3>
  <div class="detail-bottom"><div><a href='x'>Registration</a>${tip('Registration')}</div></a></div></div></div>`,
};
const eventConn = {
  Person: [{ people: uri('Q7'), peoplename: lit('Pietro Rossi'), role: lit('Registered Person'), eventQid: uri('Q12') }],
  Place: [{ place: uri('Q20'), placelabel: lit('Town X') }],
};

let site, state;
before(async () => {
  site = await serve(u => {
    if (u.startsWith('/api/keywordSearch?')) {
      const total = { type: { buckets: [{ key: 'people', doc_count: 12 }, { key: 'event', doc_count: 3 }] } };
      if (u.includes('Nobody')) return { body: { total: { type: { buckets: [] } } } };
      return { body: { gridCard: [personCard], total } };
    }
    if (u === '/api/getFullRecordHtml?QID=Q12&type=event') return { body: eventJson };
    if (u === '/api/getFullRecordConnections?Qid=Q12&recordForm=event') return { body: eventConn };
    if (u === '/api/getFullRecordHtml?QID=Q13&type=event') return { body: eventJson };
    if (u === '/api/getFullRecordConnections?Qid=Q13&recordForm=event') return { body: ' ' };
    if (u.startsWith('/api/busy')) return { status: 429 };
  });
  state = stateDir();
});
after(() => site.close());

test('searchUrl: words, type, years, sex, status, paging', () => {
  const u = new URL(searchUrl({ terms: 'Rossi', type: 'events', years: '1850', sex: 'Female', status: 'Freed Person', count: '5', page: '3' }));
  assert.equal(u.origin + u.pathname, 'https://enslaved.org/api/keywordSearch');
  assert.deepEqual([...u.searchParams], [
    ['preset', 'all'], ['display', 'events'], ['templates[]', 'gridCard'], ['filters[searchbar]', 'Rossi'],
    ['filters[date][]', '1850-1850'], ['filters[gender][]', 'Female'], ['filters[status][]', 'Freed Person'],
    ['sort_field', 'label.sort'], ['limit', '5'], ['offset', '10'],
  ]);
  assert.equal(new URL(searchUrl({ terms: 'Rossi' })).searchParams.get('display'), 'people');
  assert.equal(new URL(searchUrl({ terms: 'Rossi', years: '1840-1860' })).searchParams.get('filters[date][]'), '1840-1860');
  assert.equal(new URL(searchUrl({ terms: 'Rossi', count: 500 })).searchParams.get('limit'), '50');
  assert.throws(() => searchUrl({}), /Give words/);
  assert.throws(() => searchUrl({ terms: 'Rossi', years: '1850s' }), /--years/);
  assert.throws(() => searchUrl({ terms: 'Rossi', sex: 'x' }), /--sex/);
  assert.throws(() => searchUrl({ terms: 'Rossi', type: 'person' }), /--type/);
});

test('record ids', () => {
  assert.deepEqual(recordId('person/Q7'), { kind: 'person', qid: 'Q7' });
  assert.deepEqual(recordId('https://enslaved.org/record/source/Q40'), { kind: 'source', qid: 'Q40' });
  assert.throws(() => recordId('Q7'), /Not a record id/);
  assert.throws(() => recordId('story/Q7'), /Not a record id/);
});

test('cards, details and connections', () => {
  assert.deepEqual(card(personCard), {
    id: 'person/Q7', kind: 'person', title: 'Pietro Rossi',
    fields: [['Sex', 'Male'], ['Person Status', 'Freed Person'], ['Place', 'Town X & Town Y']],
  });
  assert.deepEqual(htmlLines('<p>a&#39;b</p><br>c'), ["a'b", 'c']);
  assert.deepEqual(details(personJson.details), [
    { label: 'Name', values: ['Pietro Rossi'] },
    { label: 'Sex', values: ['Male'] },
    { label: 'Age', values: ['Age 8 - Relocation of Pietro Rossi (event/Q11)', 'Age 35 - Registration of Pietro Rossi (event/Q12)'] },
    { label: 'Place of Origin', values: ['Town X (place/Q20)'] },
    { label: 'Project References', values: ['https://archive.example/item/1'] },
  ]);
  assert.deepEqual(connections('person', personConn), [
    { label: 'Related people', values: ['Maria Bianchi (Enslaver or Owner) (person/Q30)'] },
    { label: 'Sources, 1 of 40', values: ['Register of Town X (source/Q40)'] },
    { label: 'Projects (the database it came from)', values: ['Example Database'] },
  ]);
  assert.deepEqual(connections('event', eventConn)[0], { label: 'Related people', values: ['Pietro Rossi (Registered Person) (person/Q7)'] });
  assert.deepEqual(connections('event', null), []);
});

test('a person in full', () => {
  const f = record('person', 'Q7', personJson, [statusJson, rolesJson], personConn);
  assert.equal(f.title, 'Pietro Rossi');
  assert.equal(citation(f), '"Pietro Rossi," Enslaved: Peoples of the Historical Slave Trade, https://enslaved.org/record/person/Q7 (CC BY 4.0)');
  const t = showText(f);
  assert.match(t, /^# Pietro Rossi\n\n- \*\*Record:\*\* person, https:\/\/enslaved.org\/record\/person\/Q7\n/);
  assert.match(t, /- \*\*Age:\*\*\n {2}- Age 8 - Relocation of Pietro Rossi \(event\/Q11\)\n {2}- Age 35/);
  assert.match(t, /- \*\*Status:\*\* Freed Person - Manumission of Pietro Rossi \(event\/Q13\)/);
  assert.match(t, /- \*\*Related people:\*\* Maria Bianchi \(Enslaver or Owner\) \(person\/Q30\)/);
  assert.doesNotMatch(t, /About Male|\*\*Events/);
  assert.match(t, /\nCite: "Pietro Rossi,"/);
});

test('CLI search and show', async () => {
  const env = { dir: project(), base: site.base, state };
  const s = await cli('enslaved', env, 'search', 'Rossi', '--years', '1830-1840', '--count', '1');
  assert.equal(s.stderr, '');
  assert.equal(s.stdout, 'person/Q7 | Pietro Rossi | Sex: Male; Person Status: Freed Person; Place: Town X & Town Y\n12 found, showing 1-1. Data via Enslaved.org (CC BY 4.0).\n');
  assert.match(site.seen.at(-1).url, /filters%5Bsearchbar%5D=Rossi/);
  assert.match(site.seen.at(-1).ua, /^agentree\//);
  assert.match((await cli('enslaved', env, 'search', 'Nobody')).stdout, /^0 found, showing none/);
  const sh = await cli('enslaved', env, 'show', 'https://enslaved.org/record/event/Q12');
  assert.equal(sh.stderr, '');
  assert.match(sh.stdout, /^# Registration of Pietro Rossi\n/);
  assert.match(sh.stdout, /\*\*Date:\*\* 1857-03-03\n- \*\*Type:\*\* Registration\n/);
  assert.match(sh.stdout, /\*\*Related people:\*\* Pietro Rossi \(Registered Person\) \(person\/Q7\)/);
  assert.match(sh.stdout, /\*\*Places:\*\* Town X \(place\/Q20\)/);
  const none = await cli('enslaved', env, 'show', 'event/Q13');
  assert.equal(none.stderr, '');
  assert.doesNotMatch(none.stdout, /Related people/);
  assert.match((await cli('enslaved', env, 'show', 'Q7')).stderr, /Not a record id/);
  assert.match((await cli('enslaved', env, 'search')).stderr, /Give words/);
  assert.match((await cli('enslaved', env)).stderr, /^Usage/);
});

test('CLI stops on a 429 and refuses until the block ends', async () => {
  const s = stateDir();
  const env = { dir: project(), base: `${site.base}/api/busy?`, state: s };
  const r = await cli('enslaved', env, 'search', 'Rossi');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /Enslaved.org answered 429/);
  const again = await cli('enslaved', { ...env, base: site.base }, 'search', 'Rossi');
  assert.equal(again.status, 3);
  assert.match(again.stderr, /Blocked: Enslaved.org answered 429 recently/);
});
