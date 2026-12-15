import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, project, serve, stateDir } from './fixtures/fakesite.mjs';
import { describe, findParishes, fold, imageList, parishList, seriesList, viewerRef, viewerUrl, volumeList } from '../lib/arkivalieronline.mjs';

const collectionPage = `<html><script>
        var data = [{"Amt":"Amt X", "Arkivskaber":"Årby Sogn", "NgId":101},
{"Amt":"Amt Y", "Arkivskaber":"Årby Sogn", "NgId":101},
{"Amt":"Amt X", "Arkivskaber":"Gårby Sogn", "NgId":102},
{"Amt":"Amt Z", "Arkivskaber":"Næsby Sogn (Amt Z)", "NgId":103}];
        var countyCombo;</script></html>`;
const seriesPage = `<div class="row">
  <div class="col-md-12 col-xs-12" data-epid="5001">
    <img class="pic-series-toggle" src="/images/plus.png" onclick="togglePicSeries(this)"/>
    <a href="https://arkivalieronline.rigsarkivet.dk/da/billedviser?epid=5001" target="_blank">Kontraministerialbog (1813 - 1891)</a>
    <span style="color: #000000;">&nbsp;&nbsp;<b></b></span>
  </div></div>
<div class="row">
  <div class="col-md-12 col-xs-12" data-epid="5002">
    <a href="https://arkivalieronline.rigsarkivet.dk/da/billedviser?epid=5002" target="_blank">J&aelig;vnf&oslash;relsesregister (1834 - 1861)</a>
    <span style="color: #000000;">&nbsp;&nbsp;<b>Ny scanning i farver</b></span>
  </div></div>`;
const volumes = [{ key: 7001, title: 'FKVD 1813 - FKVD 1836', folder: true, lazy: true }, { key: 7002, title: 'FKVD 1837 - FKVD 1850' }];
const images = { SA_GUIDs: ['7001,900001', '7001,900002', '7001,900003', '7001,900004'], SA_URLs: ['//api.rigsarkivet.dk/ao/v1/images/900001', '//api.rigsarkivet.dk/ao/v1/images/900002', '//api.rigsarkivet.dk/ao/v1/images/900003', '//api.rigsarkivet.dk/ao/v1/images/900004'] };

let site, state;
before(async () => {
  site = await serve(u => {
    if (u === '/da/geo/geo-collection/5') return { body: collectionPage };
    if (u === '/da/geo/geo-collection/9') return { body: '<html>no list</html>' };
    if (u === '/da/geo/archive-series/5/101') return { body: seriesPage };
    if (u.startsWith('/ao/v1/billedviser/indeks-top?')) return { body: volumes };
    if (u === '/ao/v1/billedviser/billed-reference-lister?bsid=7001') return { body: images };
    if (u.startsWith('/ao/v1/billedviser/ep-beskrivelse?')) return { body: [{ Arkivskaber: 'Årby Sogn', Arkivserie: 'Kontraministerialbog' }] };
    const im = /^\/ao\/v1\/images\/90000(\d)$/.exec(u);
    if (im) return im[1] === '3' ? { status: 429 } : { body: `image ${im[1]}`, type: 'image/jpeg' };
  });
  state = stateDir();
});
after(() => site.close());

test('parish list, search, series, refs', () => {
  const list = parishList(collectionPage);
  assert.equal(list.length, 4);
  assert.equal(fold('Århus'), fold('Aarhus'));
  assert.deepEqual(findParishes(list, 'aarby'), [{ id: 101, parish: 'Årby Sogn', counties: ['Amt X', 'Amt Y'] }]);
  assert.deepEqual(findParishes(list, 'amt x').map(p => p.id), [102, 101]); // Danish order: Å comes last
  assert.deepEqual(findParishes(list, 'næsby').map(p => p.id), [103]);
  assert.throws(() => parishList('<html></html>'), /no parish list/);
  assert.deepEqual(seriesList(seriesPage), [
    { epid: 5001, title: 'Kontraministerialbog (1813 - 1891)', note: '' },
    { epid: 5002, title: 'Jævnførelsesregister (1834 - 1861)', note: 'Ny scanning i farver' },
  ]);
  assert.deepEqual(viewerRef('https://arkivalieronline.rigsarkivet.dk/da/billedviser?epid=5001'), { epid: '5001' });
  assert.deepEqual(viewerRef('https://arkivalieronline.rigsarkivet.dk/da/billedviser?bsid=7001#7001,900002'), { bsid: '7001' });
  assert.deepEqual(viewerRef('5001'), { epid: '5001' });
  assert.deepEqual(viewerRef('7001', 'bsid'), { bsid: '7001' });
  assert.throws(() => viewerRef('Årby'), /Not an Arkivalieronline/);
  assert.deepEqual(volumeList(volumes), [{ bsid: 7001, title: 'FKVD 1813 - FKVD 1836' }, { bsid: 7002, title: 'FKVD 1837 - FKVD 1850' }]);
  const il = imageList(images);
  assert.equal(il.urls[0], 'https://api.rigsarkivet.dk/ao/v1/images/900001');
  assert.equal(il.ids[1], '900002');
  assert.throws(() => imageList({ SA_URLs: [] }), /no images/);
  assert.equal(describe([{ Arkivskaber: 'Årby Sogn', Arkivserie: 'Kontraministerialbog' }]), 'Årby Sogn: Kontraministerialbog');
  assert.equal(viewerUrl(7001, '900002'), 'https://arkivalieronline.rigsarkivet.dk/da/billedviser?bsid=7001#7001,900002');
});

test('CLI: parishes, registers, volumes, list, get, link', async () => {
  const dir = project({ arkivalieronline: { batchSize: 1, pauseSeconds: 0.01 } });
  const env = { dir, base: site.base, state };
  const p = await cli('arkivalieronline', env, 'parishes', 'Aarby');
  assert.equal(p.stderr, '');
  assert.match(p.stdout, /^101  Årby Sogn  \(Amt X, Amt Y\)\n1 found in collection 5/);
  assert.match((await cli('arkivalieronline', env, 'parishes', 'x', '--collection', '9')).stderr, /no parish list/);
  const r = await cli('arkivalieronline', env, 'registers', '101');
  assert.match(r.stdout, /^5001  Kontraministerialbog \(1813 - 1891\)\n5002  Jævnførelsesregister \(1834 - 1861\)  \[Ny scanning i farver\]\n2 registers/);
  const v = await cli('arkivalieronline', env, 'volumes', 'https://arkivalieronline.rigsarkivet.dk/da/billedviser?epid=5001');
  assert.match(v.stdout, /^7001  FKVD 1813 - FKVD 1836\n7002/);
  assert.match(site.seen.at(-1).url, /indeks-top\?epid=5001$/);
  const l = await cli('arkivalieronline', env, 'list', 'https://arkivalieronline.rigsarkivet.dk/da/billedviser?bsid=7001');
  assert.equal(l.stderr, '');
  assert.match(l.stdout, /^Årby Sogn: Kontraministerialbog\n4 images -> .*arkivalieronline[\\/]7001[\\/]images\.txt  \(get arkivalieronline\/7001 FROM TO\)/);
  const vdir = join(dir, 'research/archive/arkivalieronline/7001');
  const g = await cli('arkivalieronline', env, 'get', 'arkivalieronline/7001', '1', '2');
  assert.match(g.stdout, /saved 2 \(1-2\)/);
  assert.equal(readFileSync(join(vdir, '7001-2.jpg'), 'utf8'), 'image 2');
  const stop = await cli('arkivalieronline', env, 'get', '7001', '1', '4');
  assert.equal(stop.status, 3);
  assert.match(stop.stdout, /2 to fetch \(3-4\)/);
  assert.match(stop.stderr, /STOPPED: Arkivalieronline answered 429/);
  assert.ok(!existsSync(join(vdir, '7001-4.jpg')));
  assert.match((await cli('arkivalieronline', env, 'list', '7001')).stderr, /Blocked: Arkivalieronline/);
  assert.equal((await cli('arkivalieronline', env, 'link', '7001', '2')).stdout.trim(), 'https://arkivalieronline.rigsarkivet.dk/da/billedviser?bsid=7001#7001,900002');
  assert.match((await cli('arkivalieronline', env, 'link', '7001', '9')).stderr, /No image 9/);
  assert.match((await cli('arkivalieronline', env, 'list', 'epid=5001')).stderr, /register \(epid\), not a volume/);
  assert.match((await cli('arkivalieronline', env, 'get', '7002', '1', '2')).stderr, /not found\. Run: arkivalieronline\.mjs list 7002/);
});
