import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A fake IIIF archive: a v3 manifest, a v2 manifest, a collection. Image "r429" answers 429.
const seen = [];
let base;
const v3 = () => ({
  '@context': 'http://iiif.io/api/presentation/3/context.json', type: 'Manifest', id: `${base}/arkis!V001/manifest`,
  label: { en: ['Parish of Town X, births 1801-1820'] },
  metadata: [{ label: { en: ['Date'] }, value: { none: ['1801-1820'] } }],
  items: [1, 2, 3, 4, 5].map(n => ({
    type: 'Canvas', id: `${base}/c${n}`,
    items: [{ type: 'AnnotationPage', items: [{ type: 'Annotation', motivation: 'painting', body: {
      id: `${base}/img/v${n}/full/max/0/default.jpg`, type: 'Image',
      service: [{ id: `${base}/img/${n === 4 ? 'r429' : `v${n}`}`, type: 'ImageService3' }, { '@id': `${base}/v2/img/v${n}`, '@type': 'ImageService2' }],
    } }] }],
  })),
});
const v2 = () => ({
  '@context': 'http://iiif.io/api/presentation/2/context.json', '@type': 'sc:Manifest', label: 'Rossi family letters',
  sequences: [{ canvases: [1, 2].map(n => ({ images: [{ resource: { '@id': `${base}/raw${n}.jpg`, service: { '@id': `${base}/img/w${n}/`, '@context': 'http://iiif.io/api/image/2/context.json' } } }] })) }],
});
const v2bare = () => ({ '@type': 'sc:Manifest', label: [{ '@value': 'No service' }], sequences: [{ canvases: [{ images: [{ resource: { '@id': `${base}/plain.jpg` } }] }] }] });
const coll = () => ({ '@type': 'sc:Collection', label: 'Town X', manifests: [{ '@id': `${base}/v2/manifest`, label: 'Letters' }] });

const server = createServer((req, res) => {
  seen.push({ url: req.url, ua: req.headers['user-agent'] });
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url === '/arkis!V001/manifest') return json(v3());
  if (req.url === '/v2/manifest') return json(v2());
  if (req.url === '/bare/manifest.json') return json(v2bare());
  if (req.url === '/coll') return json(coll());
  if (req.url === '/page') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html></html>'); }
  if (req.url.startsWith('/img/r429/')) { res.writeHead(429); return res.end(); }
  const img = /^\/img\/([a-z0-9]+)\/full\/(max|full)\/0\/default\.jpg$/.exec(req.url);
  if (img) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(`image ${img[1]} ${img[2]}`); }
  res.writeHead(404); res.end();
});

let state, mod;
before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  state = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-state-')));
  process.env.AGENTREE_STATE = state;
  mod = await import('../lib/iiif.mjs');
});
after(() => server.close());

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  writeFileSync(join(dir, 'agentree.json'), JSON.stringify({ archives: { iiif: { enabled: true, batchSize: 2, pauseSeconds: 0.01 } } }));
  return dir;
}

test('helpers', () => {
  assert.equal(mod.manifestUrl('https://sok.riksarkivet.se/bildvisning/C0012345_00042'), 'https://lbiiif.riksarkivet.se/arkis!C0012345/manifest');
  assert.equal(mod.manifestUrl('https://sok.riksarkivet.se/bildvisning/C0012345'), 'https://lbiiif.riksarkivet.se/arkis!C0012345/manifest');
  assert.equal(mod.manifestUrl(' https://x.org/iiif/m1/manifest.json '), 'https://x.org/iiif/m1/manifest.json');
  assert.throws(() => mod.manifestUrl('not a url'), /Not a manifest URL/);
  const da = 'https://nye.digitalarkivet.no/api/media-file/image/presentation/manifest/1234.json';
  assert.equal(mod.manifestUrl('https://nye.digitalarkivet.no/source/1234/parish/0a1b2c3d-0000-4000-8000-000000000000?mode=focus'), da);
  assert.equal(mod.manifestUrl('https://media.digitalarkivet.no/view/1234/5'), da);
  assert.equal(mod.manifestUrl('https://media.digitalarkivet.no/kb/contents/1234'), da);
  const ia = 'https://iiif.archive.org/iiif/3/townxdirectory1901/manifest.json';
  assert.equal(mod.manifestUrl('https://archive.org/details/townxdirectory1901/page/n5/mode/2up'), ia);
  assert.equal(mod.manifestUrl('https://archive.org/details/townxdirectory1901'), ia);
  assert.equal(mod.siteOf(ia), 'internetarchive');
  assert.equal(mod.volumeOf(ia), 'townxdirectory1901');
  assert.equal(mod.siteOf(da), 'digitalarkivet');
  assert.equal(mod.volumeOf(da), '1234');
  assert.equal(mod.siteOf('https://lbiiif.riksarkivet.se/arkis!C1/manifest'), 'riksarkivet');
  assert.equal(mod.siteOf('https://archives.example.org/m'), 'archives.example.org');
  assert.equal(mod.volumeOf('https://lbiiif.riksarkivet.se/arkis!C0012345/manifest'), 'C0012345');
  assert.equal(mod.volumeOf('https://x.org/iiif/book%20one/manifest.json'), 'book_one');
  assert.equal(mod.labelText({ sv: ['Födde'], en: ['Births'] }), 'Births');
  assert.equal(mod.labelText([{ '@value': 'a' }, 'b']), 'a; b');
  assert.match(mod.USER_AGENT, /^agentree\/\d/);
});

test('parse: v3 uses the image service at max size; v2 at full; no service uses the image id', () => {
  const a = mod.parse(v3());
  assert.equal(a.kind, 'manifest');
  assert.equal(a.label, 'Parish of Town X, births 1801-1820');
  assert.deepEqual(a.metadata, [['Date', '1801-1820']]);
  assert.equal(a.images[0], `${base}/img/v1/full/max/0/default.jpg`);
  assert.equal(a.images.length, 5);
  assert.deepEqual(mod.parse(v2()).images, [`${base}/img/w1/full/full/0/default.jpg`, `${base}/img/w2/full/full/0/default.jpg`]);
  assert.deepEqual(mod.parse(v2bare()).images, [`${base}/plain.jpg`]);
  const html = { ...v3(), metadata: [{ label: { en: ['Archive reference'] }, value: { en: ["<a href='https://x.example/'>A/1</a>"] } }, { label: { en: ['Series'] }, value: { en: ['F: Church books<br />Fa: Series I'] } }] };
  assert.deepEqual(mod.parse(html).metadata, [['Archive reference', 'A/1'], ['Series', 'F: Church books; Fa: Series I']]);
  assert.deepEqual(mod.parse(coll()),{ kind: 'collection', label: 'Town X', children: [{ id: `${base}/v2/manifest`, label: 'Letters' }] });
});

test('download: batches, skips existing, stops at 429 and blocks the host', async () => {
  const dir = project();
  const c = mod.client();
  const m = await c.manifest(`${base}/arkis!V001/manifest`);
  assert.match(seen.at(-1).ua, /^agentree\//);
  const out = join(dir, 'vol');
  mkdirSync(out);
  writeFileSync(join(out, 'v-2.jpg'), 'already');
  const sleeps = [];
  const r = await mod.download(c, m.images, [1, 2, 3, 4, 5], out, 'v', { batchSize: 2, pauseSeconds: 7, sleep: async ms => sleeps.push(ms) });
  assert.deepEqual(r.ok, [1, 3]);
  assert.deepEqual(r.exists, [2]);
  assert.match(r.failed[0], /^4: 127\.0\.0\.1 answered 429/);
  assert.match(r.stopped, /429/);
  assert.deepEqual(sleeps, [7000]);
  assert.ok(!existsSync(join(out, 'v-5.jpg')));
  assert.equal(readFileSync(join(out, 'v-1.jpg'), 'utf8'), 'image v1 max');
  assert.ok(mod.blockedUntil('127.0.0.1') > new Date());
  assert.equal(mod.blockedUntil('other.host'), null);
  rmSync(join(state, 'iiif-127.0.0.1.429'));
});

test('lock: one download per host at a time', () => {
  const release = mod.lock('a.host');
  writeFileSync(join(state, 'iiif-a.host.lock'), String(process.ppid));
  assert.throws(() => mod.lock('a.host'), /another download from a\.host is running/);
  mod.lock('b.host')();
  release();
  mod.lock('a.host')();
});

function cli(dir, ...a) {
  const bin = fileURLToPath(new URL('../bin/iiif.mjs', import.meta.url));
  return new Promise(res => {
    const p = spawn('node', [bin, ...a], { cwd: dir, env: { ...process.env } });
    let stdout = '', stderr = '';
    p.stdout.on('data', d => (stdout += d));
    p.stderr.on('data', d => (stderr += d));
    p.on('close', status => res({ status, stdout, stderr }));
    p.stdin.end();
  });
}

test('CLI list and get', async () => {
  const dir = project();
  const l = await cli(dir, 'list', `${base}/v2/manifest`, 'letters', '--site', 'testarch');
  assert.equal(l.stderr, '');
  assert.match(l.stdout, /Rossi family letters\n2 images -> .*research[\\/]archive[\\/]testarch[\\/]letters[\\/]images\.txt  \(get testarch\/letters FROM TO\)/);
  const vdir = join(dir, 'research/archive/testarch/letters');
  assert.ok(existsSync(join(vdir, 'manifest.json')));
  const g = await cli(dir, 'get', 'testarch/letters', '1', '9');
  assert.match(g.stdout, /2 to fetch \(1-2\), 2 at a time, 0.01 s pause/);
  assert.match(g.stdout, /saved 2 \(1-2\)/);
  assert.equal(readFileSync(join(vdir, 'letters-2.jpg'), 'utf8'), 'image w2 full');
  assert.match((await cli(dir, 'get', 'testarch/letters', '1', '2')).stdout, /already archived/);

  const v = await cli(dir, 'list', `${base}/arkis!V001/manifest`);
  assert.match(v.stdout, /  Date: 1801-1820\n5 images -> .*127\.0\.0\.1[\\/]V001[\\/]images\.txt/);
  const s = await cli(dir, 'get', '127.0.0.1/V001', '3', '5');
  assert.equal(s.status, 3);
  assert.match(s.stderr, /STOPPED: 127\.0\.0\.1 answered 429/);
  const b = await cli(dir, 'get', '127.0.0.1/V001', '5', '5');
  assert.equal(b.status, 2);
  assert.match(b.stderr, /Blocked: 127\.0\.0\.1 answered 429/);
  rmSync(join(state, 'iiif-127.0.0.1.429'));
});

test('CLI collection, bad input', async () => {
  const dir = project();
  const c = await cli(dir, 'list', `${base}/coll`);
  assert.match(c.stdout, new RegExp(`${base}/v2/manifest\\tLetters\\nTown X: a collection of 1`));
  assert.match((await cli(dir, 'list', `${base}/page`)).stderr, /not JSON/);
  assert.match((await cli(dir, 'list', `${base}/nothing`)).stderr, /HTTP 404/);
  assert.match((await cli(dir, 'get', 'letters', '1', '2')).stderr, /SITE\/VOLUME/);
  assert.match((await cli(dir, 'get', '../x/y', '1', '2')).stderr, /SITE\/VOLUME/);
  assert.match((await cli(dir, 'get', 'a/b', '1', '2')).stderr, /not found/);
  assert.equal((await cli(dir, 'list', `${base}/v2/manifest`, '..')).status, 1);
});
