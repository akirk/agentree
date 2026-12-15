import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { ancestors, bio, day, line, matches, relatives, searchUrl, wikiId } from '../lib/wikitree.mjs';

const maria = { Id: 1, Name: 'Rossi-12', FirstName: 'Maria', LastNameAtBirth: 'Rossi', LastNameCurrent: 'Bianchi', BirthDate: '1801-00-00', DeathDate: '1850-03-02', BirthLocation: 'Town X', Father: 2, Mother: 3 };
const pietro = { Id: 2, Name: 'Rossi-11', FirstName: 'Pietro', LastNameAtBirth: 'Rossi', BirthDate: '1770-00-00', DeathDate: '0000-00-00', Father: 4, Mother: 0 };
const anna = { Id: 3, Name: 'Verdi-5', FirstName: 'Anna', LastNameAtBirth: 'Verdi', BirthDate: '1775-00-00', DeathDate: '1820-00-00', Father: 0, Mother: 0 };
const giovanni = { Id: 4, Name: 'Rossi-10', FirstName: 'Giovanni', LastNameAtBirth: 'Rossi', BirthDate: '1740-00-00', Father: 0, Mother: 0 };
const search = [{ status: 0, matches: [maria, pietro], total: 7, start: 0, limit: 2 }];
const rel = [{ status: 0, items: [{ key: 'Rossi-12', person: { ...maria,
  Parents: { 2: pietro, 3: anna },
  Spouses: { 9: { Id: 9, Name: 'Bianchi-3', FirstName: 'Luca', LastNameAtBirth: 'Bianchi', marriage_date: '1822-05-00', marriage_location: 'Town X' } },
  Children: {}, Siblings: [] } }] }];
const bioAnswer = [{ page_name: 'Rossi-12', profile: { Name: 'Rossi-12', bio:
  "<!--a note-->\n[[Category:Town X]]\n== Biography ==\n'''Maria''' was born in Town X.<ref>Town X baptisms 1801, entry 12, ''image 40''<br/>archive.example</ref> She married Luca.<ref name=\"m\">Town X marriages 1822</ref><ref name=\"m\"/>\n{{Italy Sticker}}\n== Sources ==\n<references />" } }];
const people = [{ status: '', resultByKey: { 'Rossi-12': { Id: 1 } }, people: { 1: maria, 2: pietro, 3: anna, 4: giovanni } }];

let site, state;
before(async () => {
  site = await serve(u => {
    const q = new URL(`http://x${u}`).searchParams;
    assert.equal(q.get('appId'), 'agentree');
    if (q.get('action') === 'searchPerson') return { body: search };
    if (q.get('action') === 'getRelatives') return q.get('keys') === 'Rossi-12' ? { body: rel } : { body: [{ status: 0, items: [] }] };
    if (q.get('action') === 'getProfile') return { body: bioAnswer };
    if (q.get('action') === 'getPeople') return { body: people };
  });
  state = stateDir();
});
after(() => site.close());

test('ids, dates, lines', () => {
  assert.equal(wikiId('https://www.wikitree.com/wiki/Rossi-12'), 'Rossi-12');
  assert.equal(wikiId(' De_Rossi-3 '), 'De_Rossi-3');
  assert.throws(() => wikiId('Rossi'), /Not a WikiTree id/);
  assert.equal(day('1801-00-00'), '1801');
  assert.equal(day('1822-05-00'), '1822-05');
  assert.equal(day('0000-00-00'), '');
  assert.equal(line(maria), 'Rossi-12  Maria Rossi (later Bianchi)  b. 1801, Town X  d. 1850-03-02');
  assert.equal(line(pietro), 'Rossi-11  Pietro Rossi  b. 1770');
});

test('searchUrl and parsers', () => {
  const q = new URL(searchUrl({ last: 'Rossi', first: 'Maria', born: '1801', died: '1850', place: 'Town X', count: '5', page: '2' })).searchParams;
  assert.equal(q.get('action'), 'searchPerson');
  assert.deepEqual([q.get('LastName'), q.get('FirstName'), q.get('BirthDate'), q.get('DeathDate'), q.get('BirthLocation'), q.get('limit'), q.get('start')], ['Rossi', 'Maria', '1801', '1850', 'Town X', '5', '5']);
  assert.throws(() => searchUrl({ last: 'Rossi', born: 'about 1800' }), /--born takes a year/);
  assert.throws(() => searchUrl({}), /last name/);
  assert.equal(matches(search).total, 7);
  const r = relatives(rel);
  assert.deepEqual(r.parents.map(p => p.Name), ['Rossi-11', 'Verdi-5']);
  assert.equal(r.spouses[0].marriage_location, 'Town X');
  assert.throws(() => relatives([{ items: [] }]), /no such profile/);
  const b = bio(bioAnswer);
  assert.equal(b.text, '== Biography ==\nMaria was born in Town X.[1] She married Luca.[2]');
  assert.deepEqual(b.sources, ['Town X baptisms 1801, entry 12, image 40; archive.example', 'Town X marriages 1822']);
  assert.deepEqual(ancestors(people, 'Rossi-12').map(x => [x.n, x.gen, x.person.Name]), [[1, 0, 'Rossi-12'], [2, 1, 'Rossi-11'], [3, 1, 'Verdi-5'], [4, 2, 'Rossi-10']]);
});

test('CLI search, person, ancestors', async () => {
  const env = { dir: project(), base: site.base, state };
  const s = await cli('wikitree', env, 'search', 'Rossi', 'Maria', '--born', '1801', '--count', '2');
  assert.equal(s.stderr, '');
  assert.match(s.stdout, /^Rossi-12  Maria Rossi \(later Bianchi\)/);
  assert.match(s.stdout, /7 found, showing 2 \(--page for more\)\. Profiles are leads/);
  const p = await cli('wikitree', env, 'person', 'Rossi-12');
  assert.equal(p.stderr, '');
  assert.match(p.stdout, /Parents:\n  Rossi-11  Pietro Rossi  b\. 1770\n  Verdi-5  Anna Verdi/);
  assert.match(p.stdout, /Spouses:\n  Bianchi-3  Luca Bianchi  m\. 1822-05, Town X/);
  assert.doesNotMatch(p.stdout, /Children:|Siblings:/);
  assert.match(p.stdout, /Sources:\n  \[1\] Town X baptisms 1801/);
  const a = await cli('wikitree', env, 'ancestors', 'Rossi-12', '--depth', '2');
  assert.match(a.stdout, /^   1  Rossi-12 .*\n   2    Rossi-11 .*\n   3    Verdi-5 .*\n   4      Rossi-10 /);
  assert.match(a.stdout, /3 ancestors on WikiTree, 2 generations asked/);
  assert.match((await cli('wikitree', env, 'ancestors', 'Rossi-12', '--depth', '20')).stderr, /--depth takes/);
  assert.match((await cli('wikitree', env, 'person', 'Rossi-99')).stderr, /no such profile/);
});
