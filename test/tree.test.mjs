import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gedDate, splitName, checkTree, checkLedgerLinks, livingIds, toGedcom } from '../lib/tree.mjs';

const NOW = new Date(2026, 10, 1);
const tree = () => ({
  title: 'Rossi family',
  places: { 'Town X': 'Town X, Province Y, Region Z, Italy', 'City W': 'City W, County V, State U, USA' },
  people: [
    { id: 'giovanni', name: 'Giovanni Rossi', sex: 'm', birth: { date: '1815-12-13', place: 'Town X' }, death: { date: '1881-09-18' } },
    { id: 'anna', name: 'Anna di Stefano', sex: 'f', birth: { date: '~1820' } },
    { id: 'pietro', name: 'Pietro “Pete” Rossi', sex: 'm', birth: { date: '1850-03', place: 'Town X' }, death: { place: 'City W' } },
    { id: 'kid', name: 'Maria Rossi', sex: 'f', birth: { date: '1990-01-02', place: 'City W' } },
    { id: 'kidmom', name: 'Rosa Bianchi', sex: 'f' },
  ],
  families: [
    { id: 'f1', partners: ['anna', 'giovanni'], children: ['pietro'], marriage: { date: '1845-02-10', place: 'Town X' } },
    { id: 'f2', partners: ['kidmom'], children: ['kid'], marriage: { date: '1985' } },
  ],
  sources: [
    { id: 's1', title: 'Town X births 1850, act 12', url: 'https://example.org/a@b', cites: [{ person: 'pietro', event: 'birth' }, { person: 'giovanni' }, { person: 'kid' }] },
    { id: 's2', title: 'City W deaths', cites: [{ person: 'pietro', event: 'death' }, { person: 'anna', event: 'death' }] },
  ],
});

test('gedDate', () => {
  const cases = {
    '1815-12-13': '13 DEC 1815', '1815-02': 'FEB 1815', '1815': '1815', '~1815-02': 'ABT FEB 1815',
    '<1820': 'BEF 1820', '>1820': 'AFT 1820', '1916/1917': 'BET 1916 AND 1917', '192?': 'BET 1920 AND 1929', '19??': 'BET 1900 AND 1999',
  };
  for (const [k, v] of Object.entries(cases)) assert.equal(gedDate(k), v, k);
  for (const bad of ['12/13/1815', '1815-13', '1815-02-40', '1917/1916', '1815?', '', undefined]) assert.equal(gedDate(bad), null, String(bad));
});

test('splitName', () => {
  assert.deepEqual(splitName('Pietro “Pete” Rossi (II)'), { given: 'Pietro', surname: 'Rossi', nick: 'Pete' });
  assert.deepEqual(splitName('Anna Maria di Stefano'), { given: 'Anna Maria', surname: 'di Stefano', nick: undefined });
  assert.deepEqual(splitName('Anna'), { given: 'Anna', surname: '', nick: undefined });
});

test('splitName uses the project surnames, longest first, any spelling', () => {
  const known = [{ name: 'Bianco' }, { name: 'Dalla Torre', variants: ['Dallà Torre Bassa'] }];
  assert.deepEqual(splitName('Maria Luisa Dalla Torre', known), { given: 'Maria Luisa', surname: 'Dalla Torre', nick: undefined });
  assert.deepEqual(splitName('Ugo Dalla Torre Bassa', known), { given: 'Ugo', surname: 'Dalla Torre Bassa', nick: undefined });
  assert.deepEqual(splitName('Anna di Bianco', known), { given: 'Anna', surname: 'di Bianco', nick: undefined });
  // The whole name is never the surname; unknown names fall back to the last word.
  assert.deepEqual(splitName('Dalla Torre', known), { given: 'Dalla', surname: 'Torre', nick: undefined });
  assert.deepEqual(splitName('Carlo Alto Basso', known), { given: 'Carlo Alto', surname: 'Basso', nick: undefined });
});

test('toGedcom splits names with the project surnames and a person surname', () => {
  const t = { people: [
    { id: 'a', name: 'Maria Luisa Dalla Torre', birth: { date: '1850' } },
    { id: 'b', name: 'Ugo Alto Basso', surname: 'Alto Basso', birth: { date: '1850' } },
  ] };
  const g = toGedcom(t, { now: NOW, surnames: [{ name: 'Dalla Torre' }] });
  assert.match(g, /1 NAME Maria Luisa \/Dalla Torre\//);
  assert.match(g, /1 NAME Ugo \/Alto Basso\//);
  assert.match(g, /2 GIVN Ugo\r\n/);
});

test('a good tree passes', () => {
  assert.deepEqual(checkTree(tree()), []);
  assert.deepEqual(checkTree({}), []);
});

test('problems are all reported', () => {
  const t = tree();
  t.people.push({ id: 'giovanni', name: '', sex: 'x', birth: { date: '12/13/1815', place: 'Nowhere' } });
  t.families.push({ id: 'f3', partners: ['ghost'], children: ['pietro', 'f3x'] });
  t.families.push({ id: 'f4', partners: ['anna', 'giovanni', 'kid'] });
  t.people[0].events = [{ type: 'census', date: '1860' }, { type: 'census', date: '1870' }, { type: 'job' }, { type: 'occupation' },
    { type: 'residence', place: 'Nowhere' }];
  t.people[1].note = 5;
  t.sources.push({ id: 's3', title: 'x', cites: [{ person: 'ghost' }, { person: 'anna', event: 'baptism' }, { person: 'giovanni', event: 'census' },
    { person: 'giovanni', event: 'census', date: '1880' }, { person: 'giovanni', event: 'birth', date: '1815' }] });
  const e = checkTree(t).join('\n');
  for (const s of ['id "giovanni" also used', 'name must be', 'sex must be', 'date "12/13/1815" can\'t be read', 'place "Nowhere" has no full name',
    'partner "ghost" is not a person', 'child "pietro" is already a child in f1', 'child "f3x" is not a person', 'partners must list 1 or 2',
    'cites[0]: person must be', 'cites[1]: event must be birth, death, burial or an event type', 'events[2]: type must be one of',
    'events[3]: occupation needs text', 'events[4].place "Nowhere"', '(anna): note must be a string',
    'cites[2]: giovanni has 2 census events: add the date', 'cites[3]: giovanni has no census event dated 1880',
    'cites[4]: date is only for picking']) assert.ok(e.includes(s), s);
  assert.deepEqual(checkTree({ people: {} }), ['people must be a list']);
});

test('tree against the ledger', () => {
  const entries = [
    { id: 'L1', status: 'confirmed', on_tree: true }, { id: 'L2', status: 'lead (needs a second record)', on_tree: false },
    { id: 'L3', status: 'confirmed', on_tree: false }, { id: 'L4', status: 'confirmed', on_tree: true },
  ];
  // No source lists ledger ids: not checked yet.
  assert.deepEqual(checkLedgerLinks(tree(), entries), { linked: false, errors: [], unlinked: [] });
  const t = tree();
  t.sources[0].ledger = ['L1', 'L2', 'L3', 'L9'];
  assert.deepEqual(checkTree(t), []);
  const r = checkLedgerLinks(t, entries);
  assert.deepEqual(r.unlinked, ['s2']);
  assert.deepEqual(r.errors, [
    'source s1: ledger L2 has status lead; only confirmed finds go on the tree',
    'source s1: ledger L3 has on_tree false; set it to true',
    'source s1: ledger L9 is not in the ledger',
    'ledger L4 has on_tree true, but no tree source lists it',
  ]);
  t.sources[0].ledger = [];
  assert.match(checkTree(t).join(), /ledger must be a list of ledger ids/);
});

test('living: recent births, unknown births, borrowed estimates, overrides', () => {
  const t = tree();
  assert.deepEqual([...livingIds(t, NOW)].sort(), ['kid', 'kidmom']); // kidmom borrows 1990 - 25
  t.people.push({ id: 'nobody', name: 'No Dates' });
  assert.ok(livingIds(t, NOW).has('nobody'));
  t.people.at(-1).living = false;
  t.people[3].living = false;
  assert.deepEqual([...livingIds(t, NOW)], ['kidmom']);
});

test('GEDCOM output', () => {
  const g = toGedcom(tree(), { now: NOW });
  assert.ok(g.endsWith('0 TRLR\r\n'));
  const lines = g.split('\r\n');
  const block = x => { const i = lines.indexOf(x); let j = i + 1; while (j < lines.length && !lines[j].startsWith('0 ')) j++; return lines.slice(i, j).join('\n'); };
  assert.match(g, /^0 HEAD\r\n1 SOUR AGENTREE\r\n2 NAME agentree\r\n1 DATE 1 NOV 2026\r\n/);
  assert.match(g, /0 @U1@ SUBM\r\n1 NAME Rossi family/);
  assert.equal(block('0 @I1@ INDI'), [
    '0 @I1@ INDI', '1 NAME Giovanni /Rossi/', '2 GIVN Giovanni', '2 SURN Rossi', '1 SEX M',
    '1 BIRT', '2 DATE 13 DEC 1815', '2 PLAC Town X, Province Y, Region Z, Italy', '1 DEAT', '2 DATE 18 SEP 1881',
    '1 SOUR @S1@', '1 REFN giovanni', '1 FAMS @F1@'].join('\n'));
  assert.equal(block('0 @I3@ INDI'), [
    '0 @I3@ INDI', '1 NAME Pietro /Rossi/', '2 GIVN Pietro', '2 SURN Rossi', '2 NICK Pete', '1 SEX M',
    '1 BIRT', '2 DATE MAR 1850', '2 PLAC Town X, Province Y, Region Z, Italy', '2 SOUR @S1@',
    '1 DEAT', '2 PLAC City W, County V, State U, USA', '2 SOUR @S2@', '1 REFN pietro', '1 FAMC @F1@'].join('\n'));
  // Anna's death source has no death event to sit on, so it goes on her.
  assert.match(block('0 @I2@ INDI'), /1 NAME Anna \/di Stefano\/[\s\S]*1 BIRT\n2 DATE ABT 1820\n1 SOUR @S2@\n1 REFN anna\n1 FAMS @F1@/);
  // Living: name, sex, links only.
  assert.equal(block('0 @I4@ INDI'), ['0 @I4@ INDI', '1 NAME Maria /Rossi/', '2 GIVN Maria', '2 SURN Rossi', '1 SEX F', '1 REFN kid', '1 FAMC @F2@'].join('\n'));
  // Husband first whatever the order in partners; no marriage shown when a partner is living.
  assert.equal(block('0 @F1@ FAM'), ['0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', '1 MARR', '2 DATE 10 FEB 1845', '2 PLAC Town X, Province Y, Region Z, Italy'].join('\n'));
  assert.equal(block('0 @F2@ FAM'), ['0 @F2@ FAM', '1 WIFE @I5@', '1 CHIL @I4@'].join('\n'));
  assert.equal(block('0 @S1@ SOUR'), ['0 @S1@ SOUR', '1 TITL Town X births 1850, act 12', '1 WWW https://example.org/a@@b', '1 NOTE https://example.org/a@@b'].join('\n'));
});

test('GEDCOM output: events and notes', () => {
  const t = tree();
  t.people[2].events = [{ type: 'census', date: '1900', place: 'City W', text: '12 Main St' }, { type: 'occupation', text: 'shoemaker' },
    { type: 'military', date: '1917' }, { type: 'other', text: 'Education: grammar school' }];
  t.people[2].note = 'Line one\nLine two';
  t.people[3].events = [{ type: 'residence', date: '2010', place: 'City W' }];
  t.people[3].note = 'Lives in City W';
  t.sources.push({ id: 's3', title: 'Census 1900', cites: [{ person: 'pietro', event: 'census' }, { person: 'kid', event: 'residence' }] });
  const lines = toGedcom(t, { now: NOW }).split('\r\n');
  const block = x => { const i = lines.indexOf(x); let j = i + 1; while (j < lines.length && !lines[j].startsWith('0 ')) j++; return lines.slice(i, j).join('\n'); };
  assert.equal(block('0 @I3@ INDI'), [
    '0 @I3@ INDI', '1 NAME Pietro /Rossi/', '2 GIVN Pietro', '2 SURN Rossi', '2 NICK Pete', '1 SEX M',
    '1 BIRT', '2 DATE MAR 1850', '2 PLAC Town X, Province Y, Region Z, Italy', '2 SOUR @S1@',
    '1 DEAT', '2 PLAC City W, County V, State U, USA', '2 SOUR @S2@',
    '1 CENS', '2 DATE 1900', '2 PLAC City W, County V, State U, USA', '2 NOTE 12 Main St', '2 SOUR @S3@',
    '1 OCCU shoemaker', '1 EVEN', '2 TYPE Military', '2 DATE 1917', '1 EVEN', '2 TYPE Education: grammar school',
    '1 NOTE Line one', '2 CONT Line two', '1 REFN pietro', '1 FAMC @F1@'].join('\n'));
  // Living: no events, notes or their sources.
  assert.equal(block('0 @I4@ INDI'), ['0 @I4@ INDI', '1 NAME Maria /Rossi/', '2 GIVN Maria', '2 SURN Rossi', '1 SEX F', '1 REFN kid', '1 FAMC @F2@'].join('\n'));
});

test('GEDCOM output: burial, record details, marriage records', () => {
  const t = tree();
  t.places['Cem V'] = 'Cem V, City W, County V, State U, USA';
  t.people[0].burial = { place: 'Cem V' };
  t.sources = [
    { id: 's1', title: 'Town X births 1850, act 12', url: 'https://example.org/1', date: '1850-03-02', page: 'Act 12',
      text: 'Act 12\nPietro, son of Giovanni', cites: [{ person: 'pietro', event: 'birth' }] },
    { id: 's2', title: 'Grave', url: 'https://example.org/g', cites: [{ person: 'giovanni', event: 'burial' }] },
    { id: 's3', title: 'Marriage', date: '1845-02-10', text: 'Married', cites: [{ family: 'f1' }, { person: 'giovanni' }] },
    { id: 's4', title: 'Living', text: 'Names Maria', cites: [{ person: 'kid' }, { family: 'f2', event: 'marriage' }] },
  ];
  assert.deepEqual(checkTree(t), []);
  const lines = toGedcom(t, { now: NOW }).split('\r\n');
  const block = x => { const i = lines.indexOf(x); let j = i + 1; while (j < lines.length && !lines[j].startsWith('0 ')) j++; return lines.slice(i, j).join('\n'); };
  assert.match(block('0 @I1@ INDI'), /1 BURI\n2 PLAC Cem V, City W, County V, State U, USA\n2 SOUR @S2@\n1 SOUR @S3@\n2 DATA\n3 DATE 10 FEB 1845\n1 REFN giovanni\n/);
  assert.match(block('0 @I3@ INDI'), /1 BIRT\n2 DATE MAR 1850\n2 PLAC [^\n]+\n2 SOUR @S1@\n3 PAGE Act 12\n3 DATA\n4 DATE 2 MAR 1850\n/);
  assert.equal(block('0 @F1@ FAM'), ['0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', '1 MARR', '2 DATE 10 FEB 1845',
    '2 PLAC Town X, Province Y, Region Z, Italy', '2 SOUR @S3@', '3 DATA', '4 DATE 10 FEB 1845'].join('\n'));
  // A living couple's marriage record isn't cited.
  assert.equal(block('0 @F2@ FAM'), ['0 @F2@ FAM', '1 WIFE @I5@', '1 CHIL @I4@'].join('\n'));
  assert.equal(block('0 @S1@ SOUR'), ['0 @S1@ SOUR', '1 TITL Town X births 1850, act 12', '1 TEXT Act 12', '2 CONT Pietro, son of Giovanni',
    '1 WWW https://example.org/1', '1 NOTE https://example.org/1'].join('\n'));
  // A record naming someone living keeps its title, not its text.
  assert.equal(block('0 @S4@ SOUR'), ['0 @S4@ SOUR', '1 TITL Living'].join('\n'));
  t.sources.push({ id: 's5', title: 'x', page: '', date: 'June', cites: [{ family: 'nope' }, { family: 'f1', person: 'anna' }] });
  const e = checkTree(t).join('\n');
  for (const s of ['page must be a non-empty string', 'date "June" can\'t be read', 'cites[0]: family must be', 'cites[1]: a family cite takes only']) assert.ok(e.includes(s), s);
});

test('long values continue on CONC lines', () => {
  const g = toGedcom({ sources: [{ id: 's', title: 'x'.repeat(450), cites: [] }] }, { now: NOW });
  assert.match(g, /1 TITL x{200}\r\n2 CONC x{200}\r\n2 CONC x{50}\r\n/);
});

test('CLI check and gedcom', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-tree-'));
  writeFileSync(join(dir, 'agentree.json'), JSON.stringify({ paths: { tree: 'tree.json' } }));
  writeFileSync(join(dir, 'tree.json'), JSON.stringify(tree()));
  const cli = fileURLToPath(new URL('../bin/tree.mjs', import.meta.url));
  const run = (...a) => spawnSync('node', [cli, ...a], { cwd: dir, encoding: 'utf8' });
  assert.match(run('check').stdout, /5 people, 2 families, 2 sources OK \(2 treated as living\)/);
  assert.match(run('gedcom', 'out.ged').stdout, /out.ged: 5 people, 2 families, 2 sources/);
  assert.match(readFileSync(join(dir, 'out.ged'), 'utf8'), /0 @I5@ INDI/);
  assert.match(run('gedcom').stdout, /^0 HEAD/);
  // Only the header date differs: the file is left alone. A tree change rewrites it.
  const out = join(dir, 'out.ged');
  writeFileSync(out, readFileSync(out, 'utf8').replace(/1 DATE \d+ [A-Z]+ \d+/, '1 DATE 1 JAN 2000'));
  assert.match(run('gedcom', 'out.ged').stdout, /out.ged: unchanged/);
  assert.match(readFileSync(out, 'utf8'), /1 DATE 1 JAN 2000/);
  const t = tree();
  t.people[0].name = 'Giovanni Russo';
  writeFileSync(join(dir, 'tree.json'), JSON.stringify(t));
  assert.match(run('gedcom', 'out.ged').stdout, /out.ged: 5 people/);
  assert.match(readFileSync(out, 'utf8'), /Giovanni \/Russo\//);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ people: [{ id: 'a' }] }));
  const bad = run('check', '--file', join(dir, 'bad.json'));
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /1 problem\(s\)\n  people\[0\] \(a\): name must be/);
});
