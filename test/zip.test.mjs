import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { readZip } from '../lib/zip.mjs';

// A zip like Ancestry's export: deflated, with a data descriptor (sizes 0 in the local header, real
// sizes only in the central directory). files: [{ name, text, stored }].
function zip(files) {
  const locals = [];
  const central = [];
  let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const raw = Buffer.from(f.text ?? '');
    const data = f.stored ? raw : deflateRawSync(raw);
    const method = f.stored ? 0 : 8;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(0x808, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(name.length, 26);
    const desc = Buffer.alloc(16);
    desc.writeUInt32LE(0x08074b50, 0);
    desc.writeUInt32LE(data.length, 8);
    desc.writeUInt32LE(raw.length, 12);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(0x808, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(off, 42);
    locals.push(local, name, data, desc);
    central.push(cen, name);
    off += 30 + name.length + data.length + 16;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

const GED = ['0 HEAD', '1 CHAR UTF-8', '0 @I1@ INDI', '1 NAME Mario /Rossi/', '1 SEX M', '0 TRLR', ''].join('\n');

test('readZip reads deflated and stored files, skips folders', () => {
  const files = readZip(zip([{ name: 'Rossi tree.ged', text: GED }, { name: 'dir/' }, { name: 'dir/a.txt', text: 'ciao', stored: true }]));
  assert.deepEqual(files.map(f => [f.name, f.data.toString()]), [['Rossi tree.ged', GED], ['dir/a.txt', 'ciao']]);
  assert.throws(() => readZip(Buffer.from('0 HEAD\n')), /not a zip file/);
});

test('tree.mjs import reads the one .ged in a zip', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-zip-')));
  const bin = fileURLToPath(new URL('../bin/tree.mjs', import.meta.url));
  writeFileSync(join(dir, 'tree.zip'), zip([{ name: 'Rossi tree.ged', text: GED }]));
  const out = execFileSync('node', [bin, 'import', join(dir, 'tree.zip'), join(dir, 'imported.json')], { encoding: 'utf8' });
  assert.match(out, /1 people/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'imported.json'), 'utf8')).people[0].name, 'Mario Rossi');
  writeFileSync(join(dir, 'empty.zip'), zip([{ name: 'notes.txt', text: 'x' }]));
  const bad = spawnSync('node', [bin, 'import', join(dir, 'empty.zip'), join(dir, 'other.json')], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /expected one \.ged file in the zip, found 0/);
});
