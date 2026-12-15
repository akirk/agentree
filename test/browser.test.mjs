import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { byPrefix, land, pending } from '../lib/downloads.mjs';

// ---- page.js, run as a function body against a fake page ----
function loadPage(fetchImpl) {
  const saved = [];
  const window = {};
  const document = {
    body: { appendChild() {} },
    createElement: () => ({ click() { saved.push(this.download); }, remove() {} }),
  };
  const src = readFileSync(new URL('../browser/page.js', import.meta.url), 'utf8');
  // Timers that don't keep the test process alive (save() frees its blob URL after 60 s).
  const timer = (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 60000) t.unref(); return t; };
  const ret = new Function('window', 'document', 'fetch', 'setTimeout', src)(window, document, fetchImpl, timer);
  return { A: window.agentree, saved, ret };
}
const ok = () => Promise.resolve({ ok: true, status: 200, blob: async () => new Blob(['x']) });

test('page.js loads and get() saves a download', async () => {
  const { A, saved, ret } = loadPage(ok);
  assert.equal(ret, 'agentree page helpers ready');
  assert.equal(await A.get('a-1.jpg', 'https://x/1'), 'a-1.jpg:ok');
  assert.deepEqual(saved, ['a-1.jpg']);
});

test('get() reports HTTP errors and timeouts', async () => {
  const { A } = loadPage(() => Promise.resolve({ ok: false, status: 403 }));
  assert.equal(await A.get('a-1.jpg', 'u'), 'a-1.jpg:403');
  const hang = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error(), { name: 'AbortError' }))));
  const { A: B } = loadPage(hang);
  const fetchT = B.fetchT;
  B.fetchT = (u, o) => fetchT(u, o, 20);
  assert.equal(await B.get('b-1.jpg', 'u'), 'b-1.jpg:timeout');
});

test('start/wait run a batch and report problems', async () => {
  const { A } = loadPage(ok);
  const tasks = [() => A.get('p-1.jpg', 'u'), async () => 'p-2.jpg:404', async () => { throw new TypeError('x'); }];
  assert.equal(A.start(tasks), 'started 3');
  assert.match(A.start(tasks), /^busy/);
  assert.equal(await A.wait(2000), '3 done DONE | problems: p-2.jpg:404 task 3:TypeError');
});

test('a 429 stops the batch', async () => {
  const { A } = loadPage(ok);
  let ran = 0;
  A.start([async () => { ran++; return 'p-1.jpg:429'; }, async () => { ran++; return 'p-2.jpg:ok'; }]);
  assert.match(await A.wait(2000), /1 done DONE \| problems: p-1.jpg:429 STOPPED: 429/);
  assert.equal(ran, 1);
});

// ---- familysearch.js catalog, on the response shape seen live 2026-11-01 ----
test('fs.catalog reads { value } fields, and item lists films', async () => {
  const urls = [];
  const fake = async url => (urls.push(url), {
    ok: true,
    json: async () => url.includes('/v3/search')
      ? { searchHits: [{ metadataHit: { metadata: { title: [{ value: 'Town X. Civil records', lang: 'en-US' }], identifier: { value: 'https://www.familysearch.org/service/search/catalog/item/koha:123' } } } }] }
      : { a: [{ digital_film_no: '2345678', text: 'Births 1820-1823' }] },
  });
  const window = {};
  const document = { cookie: 'fssessionid=t', body: { appendChild() {} }, createElement: () => ({ click() {}, remove() {} }) };
  const run = f => new Function('window', 'document', 'fetch', readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fake);
  run('page.js');
  run('familysearch.js');
  assert.deepEqual(await window.agentree.fs.catalog('Town X'), [{ title: 'Town X. Civil records', id: 'koha:123' }]);
  assert.deepEqual(await window.agentree.fs.item('koha:123'), [{ film: '2345678', text: 'Births 1820-1823' }]);
  // Names with spaces are quoted once; one-word names are not.
  await window.agentree.fs.catalog('"Town X"');
  await window.agentree.fs.catalog('Rossi');
  const queries = urls.filter(u => u.includes('/v3/search')).map(u => decodeURIComponent(u.split('query=')[1]));
  assert.deepEqual(queries, ['+place:"Town X"', '+place:"Town X"', '+place:Rossi']);
});

test('fs.saveToken saves the session token as a download, or says signed out', () => {
  const saved = [];
  const window = {};
  const document = { cookie: 'a=1; fssessionid=tok123456', body: { appendChild() {} }, createElement: () => ({ click() { saved.push(this.download); }, remove() {} }) };
  const timer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; };
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, null, timer);
  run('page.js');
  run('familysearch.js');
  assert.match(window.agentree.fs.saveToken(), /^saved/);
  assert.deepEqual(saved, ['agentree-familysearch-token.txt']);
  document.cookie = 'a=1';
  assert.match(window.agentree.fs.saveToken(), /^signed out/);
});

// ---- downloads ----
function dirs() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  const dl = join(root, 'Downloads');
  mkdirSync(dl);
  for (const f of ['vol-1.jpg', 'vol-2.jpg', 'vol-10.jpg', 'vol-3.jpg.download', 'volx-4.jpg', 'other-5.jpg', 'notes.txt']) writeFileSync(join(dl, f), 'img');
  return { root, dl, dest: join(root, 'archive', 'fs', 'vol') };
}

test('pending matches only PREFIX-<n> images', () => {
  const { dl } = dirs();
  assert.deepEqual(pending(dl, 'vol').map(p => p.n), [1, 2, 10]);
  assert.deepEqual(pending(join(dl, 'none'), 'vol'), []);
});

test('pending with a * pattern', () => {
  const { dl } = dirs();
  assert.deepEqual(pending(dl, 'vol*').map(p => p.file), ['vol-1.jpg', 'vol-2.jpg', 'vol-10.jpg', 'volx-4.jpg']);
  assert.equal(byPrefix(pending(dl, 'vol*')), 'vol 1-2, 10; volx 4');
});

test('land moves, removes exact duplicates, never overwrites', () => {
  const { dl, dest } = dirs();
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, 'vol-2.jpg'), 'img');            // same size: duplicate
  writeFileSync(join(dest, 'vol-10.jpg'), 'different');     // different: conflict
  const r = land(dl, 'vol', dest);
  assert.deepEqual(r.moved.map(x => x.n), [1]);
  assert.deepEqual(r.duplicates.map(x => x.n), [2]);
  assert.deepEqual(r.conflicts, ['vol-10.jpg']);
  assert.ok(existsSync(join(dest, 'vol-1.jpg')) && !existsSync(join(dl, 'vol-1.jpg')));
  assert.ok(!existsSync(join(dl, 'vol-2.jpg')));
  assert.ok(existsSync(join(dl, 'vol-10.jpg')));
  assert.equal(readFileSync(join(dest, 'vol-10.jpg'), 'utf8'), 'different');
});

test('downloads CLI', () => {
  const { root, dl } = dirs();
  writeFileSync(join(root, 'agentree.json'), JSON.stringify({ paths: { downloads: dl, archive: 'archive' } }));
  const cli = fileURLToPath(new URL('../bin/downloads.mjs', import.meta.url));
  const run = (...a) => spawnSync('node', [cli, ...a], { cwd: root, encoding: 'utf8' });
  assert.match(run('list', 'vol').stdout, /3 in .*: vol 1-2, 10/);
  assert.match(run('land', 'fs/vol').stdout, /moved 3 \(vol 1-2, 10\) to .*archive[\\/]fs[\\/]vol/);
  assert.match(run('land', 'fs/other', 'oth*').stdout, /moved 1 \(other 5\)/);
  assert.match(run('list', 'vol').stdout, /^none/);
  assert.equal(run('land', 'fs').status, 1);
});
