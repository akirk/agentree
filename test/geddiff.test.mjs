import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { diffGedcom, formatDiff, formatSources, personSources } from '../lib/geddiff.mjs';
import { keepExport, newestExport } from '../lib/gedfiles.mjs';

const ged = (...lines) => ['0 HEAD', '1 CHAR UTF-8', ...lines, '0 TRLR'].join('\n') + '\n';

const OLD = ged(
  '0 @I1@ INDI', '1 NAME Giovanni /Rossi/', '1 BIRT', '2 DATE 1815', '2 PLAC Town X', '1 FAMS @F1@',
  '0 @I2@ INDI', '1 NAME Anna /Bianchi/', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Pietro /Rossi/', '1 BIRT', '2 DATE 1850', '1 FAMC @F1@',
  '0 @I4@ INDI', '1 NAME Ugo /Verdi/', '1 BIRT', '2 DATE 1900',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@',
);
// xrefs renumbered, as a new export does; Pietro gains a death, Ugo is gone, Rosa is new, a new image.
const NEW = ged(
  '0 @P9@ INDI', '1 NAME Giovanni /Rossi/', '1 BIRT', '2 DATE 1815', '2 PLAC Town X', '1 FAMS @F7@',
  '0 @P8@ INDI', '1 NAME Anna /Bianchi/', '1 FAMS @F7@',
  '0 @P7@ INDI', '1 NAME Pietro /Rossi/', '1 BIRT', '2 DATE 1850', '1 DEAT', '2 DATE 1920', '2 PLAC City W', '1 FAMC @F7@',
  '1 SOUR @S1@', '2 PAGE Act 12', '2 _APID 1,1030::999',
  '1 OBJE @O1@',
  '0 @P6@ INDI', '1 NAME Rosa /Rossi/', '1 BIRT', '2 DATE 1852', '1 FAMC @F7@',
  '0 @F7@ FAM', '1 HUSB @P9@', '1 WIFE @P8@', '1 CHIL @P7@', '1 CHIL @P6@',
  '0 @S1@ SOUR', '1 TITL Public Member Trees',
  '0 @O1@ OBJE', '1 FILE x.jpg', '2 TITL Antenati image 52',
);

test('diffGedcom: new, changed and removed people, new images; xrefs ignored', () => {
  const d = diffGedcom(OLD, NEW);
  assert.equal(d.oldCount, 4);
  assert.equal(d.newCount, 4);
  assert.deepEqual(d.added.map(p => p.name), ['Rosa Rossi']);
  assert.equal(d.added[0].parents, 'Giovanni Rossi & Anna Bianchi');
  assert.deepEqual(d.removed.map(p => p.name), ['Ugo Verdi']);
  assert.equal(d.changed.length, 1);
  assert.equal(d.changed[0].person.name, 'Pietro Rossi');
  assert.deepEqual(d.changed[0].was, { died: '' });
  assert.deepEqual(d.media, ['Antenati image 52']);
  const text = formatDiff(d);
  assert.match(text, /== New people \(1\) ==\nRosa Rossi \| b\. 1852 \| parents Giovanni Rossi & Anna Bianchi \| sources: 0/);
  assert.match(text, /== Changed \(same name and birth year\) \(1\) ==\nPietro Rossi \| b\. 1850 \| d\. 1920 City W .*\n {4}d\. was: \(none\)/);
  assert.equal(formatDiff(diffGedcom(OLD, OLD)).match(/\(0\)/g).length, 4);
});

test('personSources: citations with page and _APID, images; name words in any order, accents ignored', () => {
  const [p, ...rest] = personSources(NEW, 'rossi pietro');
  assert.equal(rest.length, 0);
  assert.deepEqual(p.cites, [{ event: '', title: 'Public Member Trees', page: 'Act 12', apid: '1,1030::999' }]);
  assert.deepEqual(p.media, ['Antenati image 52']);
  assert.match(formatSources([p]), /== Pietro Rossi\n {2}-: Public Member Trees \| page Act 12 \| _APID 1,1030::999\n {2}image: Antenati image 52/);
  const evged = ged('0 @I1@ INDI', '1 NAME Nicolò /Rossi/', '1 BIRT', '2 DATE 1800', '2 SOUR @S1@', '0 @S1@ SOUR', '1 TITL Town X births');
  assert.deepEqual(personSources(evged, 'nicolo')[0].cites, [{ event: 'BIRT', title: 'Town X births' }]);
  assert.equal(personSources(NEW, 'Verdi').length, 0);
});

test('keepExport: dated versions, skips an identical export, writes the diff', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-ged-'));
  const store = join(dir, 'gedcom');
  const a = join(dir, 'a.ged'), b = join(dir, 'b.ged');
  writeFileSync(a, OLD);
  writeFileSync(b, NEW);
  const day = new Date(2026, 0, 5);
  const r1 = keepExport(a, store, day);
  assert.equal(r1.same, false);
  assert.equal(r1.file, join(store, '2026-01-05-1.ged'));
  assert.equal(r1.diff, null);
  assert.equal(keepExport(a, store, day).same, true);
  const r2 = keepExport(b, store, day);
  assert.equal(r2.file, join(store, '2026-01-05-2.ged'));
  assert.equal(r2.previous, r1.file);
  assert.match(r2.diff, /^2026-01-05-1\.ged -> 2026-01-05-2\.ged\n/);
  assert.equal(readFileSync(join(store, 'diffs', '2026-01-05-2.txt'), 'utf8'), r2.diff);
  assert.equal(readFileSync(r2.file, 'utf8'), NEW);
});

test('newestExport picks the newest .ged or .zip', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-dl-'));
  assert.equal(newestExport(join(dir, 'none')), null);
  for (const [f, t] of [['old.ged', 1000], ['new.zip', 3000], ['photo.jpg', 5000]]) {
    writeFileSync(join(dir, f), 'x');
    utimesSync(join(dir, f), t, t);
  }
  assert.equal(newestExport(dir), join(dir, 'new.zip'));
});

test('tree.mjs diff, sources and keep', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-gedcli-'));
  const cli = fileURLToPath(new URL('../bin/tree.mjs', import.meta.url));
  const run = (...a) => spawnSync('node', [cli, ...a], { cwd: dir, encoding: 'utf8' });
  writeFileSync(join(dir, 'old.ged'), OLD);
  writeFileSync(join(dir, 'new.ged'), NEW);
  let r = run('diff', 'old.ged', 'new.ged');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /== Removed \(1\) ==\nUgo Verdi/);
  r = run('sources', 'new.ged', 'Pietro Rossi');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /_APID 1,1030::999/);
  assert.equal(run('sources', 'new.ged', 'Nobody').status, 1);
  assert.equal(run('diff', 'old.ged').status, 1);
  assert.match(run('diff', 'old.ged', 'gone.ged').stderr, /gone\.ged: not found/);
  // keep: newest export in the downloads folder, saved under the archive
  mkdirSync(join(dir, 'dl'));
  writeFileSync(join(dir, 'agentree.json'), JSON.stringify({ paths: { downloads: 'dl', archive: 'arch' } }));
  assert.match(run('keep').stderr, /No \.ged or \.zip/);
  writeFileSync(join(dir, 'dl', 'export.ged'), OLD);
  r = run('keep');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /the first version/);
  assert.match(run('keep').stdout, /nothing new/);
  r = run('keep', 'new.ged');
  assert.match(r.stdout, /== New people \(1\) ==\nRosa Rossi/);
  assert.ok(existsSync(join(dir, 'arch', 'gedcom', 'diffs')));
});
