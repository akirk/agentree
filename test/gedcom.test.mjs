import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromGedcom, parseGedcom, treeDate } from '../lib/gedcom.mjs';
import { checkTree, toGedcom } from '../lib/tree.mjs';

// Shaped like an export from a family-tree website: BOM, CONC, CHR instead of BIRT, ranges, a nickname.
const GED = '﻿' + [
  '0 HEAD', '1 SOUR Example', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
  '0 @I1@ INDI', '1 NAME Giovanni /Rossi/', '2 GIVN Giovanni', '2 SURN Rossi', '1 SEX M',
  '1 BIRT', '2 DATE 13 DEC 1815', '2 PLAC Town X, Province Y, Italy', '2 SOUR @S1@', '3 PAGE act 12',
  '1 DEAT', '2 DATE BET 1880 AND 1885', '1 OCCU farmer', '1 FAMS @F1@',
  '0 @I2@ INDI', '1 NAME Anna /di Stefano/', '1 SEX F', '1 CHR', '2 DATE ABT 1820', '1 DEAT Y', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Pietro /Rossi/', '2 NICK Pete', '1 SEX M', '1 BIRT', '2 DATE MAR 1850',
  '2 PLAC Town X, Province Z, Italy', '1 FAMC @F1@',
  '1 RESI', '2 DATE 1880', '2 PLAC City W, State U, USA', '2 SOUR @S1@',
  '1 CENS', '2 DATE 1900', '2 PLAC City W, State U, USA', '2 SOUR @S1@',
  '1 CENS', '2 DATE 1910', '2 PLAC City W, State U, USA', '2 NOTE 12 Main St', '2 SOUR @S1@',
  '1 EVEN', '2 TYPE Military Draft Registration', '2 DATE 1917',
  '1 EDUC grammar school', '1 NOTE @N1@', '1 NOTE Second note', '1 OBJE', '2 FILE photo.jpg',
  '0 @I4@ INDI', '1 NAME María José /García López/', '1 SEX F', '1 BIRT', '2 DATE 1855', '1 FAMC @F1@',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', '1 CHIL @I4@', '1 MARR', '2 DATE 10 FEB 1845', '2 PLAC Town X, Province Y, Italy',
  '0 @S1@ SOUR', '1 TITL Town X births 1815, a very long', '2 CONC  title',
  '0 @S2@ SOUR', '1 TITL Never cited',
  '0 @N1@ NOTE First line', '1 CONT second line',
  '0 TRLR', '',
].join('\r\n');

test('parseGedcom nests lines and joins CONC/CONT', () => {
  const r = parseGedcom('0 @S1@ SOUR\n1 TITL abc\n2 CONC def\n2 CONT ghi\n');
  assert.equal(r[0].xref, '@S1@');
  assert.equal(r[0].children[0].value, 'abcdef\nghi');
});

test('treeDate', () => {
  assert.deepEqual(treeDate('13 DEC 1815'), { date: '1815-12-13' });
  assert.deepEqual(treeDate('dec 1815'), { date: '1815-12' });
  assert.deepEqual(treeDate('ABT 1815'), { date: '~1815' });
  assert.deepEqual(treeDate('EST 1815'), { date: '~1815' });
  assert.deepEqual(treeDate('BEF 1820'), { date: '<1820' });
  assert.deepEqual(treeDate('AFT 3 JAN 1820'), { date: '>1820-01-03' });
  assert.deepEqual(treeDate('BET 1916 AND 1917'), { date: '1916/1917' });
  assert.deepEqual(treeDate('BET 1920 AND 1929'), { date: '192?' });
  assert.deepEqual(treeDate('BET 1880 AND 1885'), { date: '~1880', approx: true });
  assert.deepEqual(treeDate('17 August 1938'), { date: '1938-08-17' });
  assert.deepEqual(treeDate('July 21, 1672'), { date: '1672-07-21' });
  assert.deepEqual(treeDate('april 15 1948'), { date: '1948-04-15' });
  assert.deepEqual(treeDate('Sept 1900'), { date: '1900-09' });
  assert.deepEqual(treeDate('Abt. 1798'), { date: '~1798' });
  assert.deepEqual(treeDate('circa 1627'), { date: '~1627' });
  assert.deepEqual(treeDate('C 1724'), { date: '~1724' });
  assert.deepEqual(treeDate('CAL 1724'), { date: '~1724' });
  assert.deepEqual(treeDate('about 1955'), { date: '~1955' });
  assert.deepEqual(treeDate('03Nov1924'), { date: '1924-11-03' });
  assert.deepEqual(treeDate('30Dec 1822'), { date: '1822-12-30' });
  assert.deepEqual(treeDate('7/27/1981'), { date: '1981-07-27' });
  assert.deepEqual(treeDate('27/7/1981'), { date: '1981-07-27' });
  assert.deepEqual(treeDate('8/8/1926'), { date: '1926-08-08' });
  assert.deepEqual(treeDate('3/10/2007'), {}); // March or October
  assert.deepEqual(treeDate('UNKNOWN'), {});
  assert.deepEqual(treeDate('Mayo 1900'), {});
  assert.deepEqual(treeDate('(about the war)'), {});
  assert.deepEqual(treeDate('13 1815'), {});
});

test('fromGedcom reads people, families, places and cited sources', () => {
  const { tree, warnings, skipped } = fromGedcom(GED, { title: 'Rossi family' });
  assert.deepEqual(checkTree(tree), []);
  assert.equal(tree.title, 'Rossi family');
  const [giovanni, anna, pietro, maria] = tree.people;
  assert.deepEqual(giovanni, { id: 'giovanni-1815', name: 'Giovanni Rossi', sex: 'm',
    birth: { date: '1815-12-13', place: 'Town X' }, death: { date: '~1880', gedcom: 'BET 1880 AND 1885' },
    events: [{ type: 'occupation', text: 'farmer' }] });
  assert.deepEqual(pietro.events, [
    { type: 'residence', date: '1880', place: 'City W' },
    { type: 'census', date: '1900', place: 'City W' },
    { type: 'census', date: '1910', place: 'City W', text: '12 Main St' },
    { type: 'military', date: '1917', text: 'Military Draft Registration' },
    { type: 'other', text: 'Education: grammar school' },
  ]);
  assert.equal(pietro.note, 'First line\nsecond line\n\nSecond note');
  assert.deepEqual(anna, { id: 'anna-1820', name: 'Anna di Stefano', sex: 'f', birth: { date: '~1820' }, living: false });
  assert.equal(pietro.name, 'Pietro “Pete” Rossi');
  assert.equal(pietro.birth.place, 'Town X, Province Z, Italy'); // same short name, different place
  assert.deepEqual([maria.id, maria.name, maria.given, maria.surname], ['maria-1855', 'María José García López', 'María José', 'García López']);
  assert.deepEqual(tree.places, { 'Town X': 'Town X, Province Y, Italy', 'Town X, Province Z, Italy': 'Town X, Province Z, Italy', 'City W': 'City W, State U, USA' });
  assert.deepEqual(tree.families, [{ id: 'giovanni-anna', partners: ['giovanni-1815', 'anna-1820'],
    children: ['pietro-1850', 'maria-1855'], marriage: { date: '1845-02-10', place: 'Town X' } }]);
  assert.deepEqual(tree.sources, [{ id: 'town-x-births-1815-a-very-long-title', title: 'Town X births 1815, a very long title',
    cites: [{ person: 'giovanni-1815', event: 'birth' }, { person: 'pietro-1850', event: 'residence' },
      { person: 'pietro-1850', event: 'census', date: '1900' }, { person: 'pietro-1850', event: 'census', date: '1910' }] }]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Giovanni Rossi, death: "BET 1880 AND 1885" became ~1880/);
  assert.deepEqual(skipped, { OBJE: 1 });
});

test('a source on one of two undated events of a type goes on the person', () => {
  const ged = ['0 @I1@ INDI', '1 NAME Ada /Rossi/', '1 RESI', '2 PLAC Town X', '2 SOUR @S1@', '1 RESI', '2 PLAC City W',
    '0 @S1@ SOUR', '1 TITL Directory', '0 TRLR'].join('\n');
  const { tree } = fromGedcom(ged);
  assert.deepEqual(checkTree(tree), []);
  assert.deepEqual(tree.sources[0].cites, [{ person: 'ada-rossi' }]);
});

test('events, notes and their sources survive GEDCOM and back', () => {
  const tree = {
    title: 'Rossi family', places: { 'City W': 'City W, State U, USA' },
    people: [{ id: 'pietro', name: 'Pietro Rossi', sex: 'm', birth: { date: '1850' }, death: { date: '1920' },
      note: 'Line one\nLine two', events: [
        { type: 'census', date: '1900', place: 'City W' }, { type: 'census', date: '1910', place: 'City W', text: '12 Main St' },
        { type: 'occupation', date: '1900', text: 'shoemaker' }, { type: 'immigration', date: '1880-04', text: 'ship Example' },
        { type: 'military', date: '1917', text: 'draft card' }, { type: 'other', text: 'Education: grammar school' }] }],
    sources: [{ id: 's1', title: 'Census 1910', cites: [{ person: 'pietro', event: 'census', date: '1910' }, { person: 'pietro', event: 'immigration' }] }],
  };
  assert.deepEqual(checkTree(tree), []);
  const back = fromGedcom(toGedcom(tree, { now: new Date('2026-01-01') })).tree;
  assert.deepEqual(back.people[0].events, tree.people[0].events);
  assert.equal(back.people[0].note, tree.people[0].note);
  assert.deepEqual(back.sources[0].cites, tree.sources[0].cites.map(c => ({ ...c, person: 'pietro-1850' })));
});

test('a tree survives GEDCOM and back', () => {
  const tree = JSON.parse(readFileSync(new URL('../examples/sample-project/research/tree.json', import.meta.url), 'utf8'));
  const back = fromGedcom(toGedcom(tree, { now: new Date('2026-01-01') })).tree;
  assert.deepEqual(back.people.map(p => [p.name, p.sex, p.birth?.date, p.death?.date]),
    tree.people.map(p => [p.name, p.sex, p.birth?.date, p.death?.date]));
  assert.deepEqual(back.families[0].marriage, tree.families[0].marriage);
});

test('tree.mjs import', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-ged-')));
  const bin = fileURLToPath(new URL('../bin/tree.mjs', import.meta.url));
  writeFileSync(join(dir, 'in.ged'), GED);
  const out = execFileSync('node', [bin, 'import', join(dir, 'in.ged'), join(dir, 'imported.json')], { encoding: 'utf8' });
  assert.match(out, /4 people, 1 families, 1 sources/);
  assert.match(out, /Dates to check by hand \(1\)/);
  assert.match(out, /Not imported: OBJE ×1/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'imported.json'), 'utf8')).people.length, 4);
  const again = spawnSync('node', [bin, 'import', join(dir, 'in.ged'), join(dir, 'imported.json')], { encoding: 'utf8' });
  assert.equal(again.status, 1);
  assert.match(again.stderr, /exists/);
});
