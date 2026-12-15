import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A fake FamilySearch: token "good" works; ark 3:1:R429 answers 429.
const seen = [];
const server = createServer((req, res) => {
  seen.push({ url: req.url, ua: req.headers['user-agent'], auth: req.headers.authorization, cookie: req.headers.cookie });
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };
  if (req.headers.authorization !== 'Bearer good') return send(401, '{}');
  if (req.url === '/search/filmdatainfo/film-data') {
    let b = '';
    req.on('data', c => (b += c));
    return req.on('end', () => {
      const d = JSON.parse(b).args.dgsNum;
      if (d === '007654000') return send(200, JSON.stringify({ images: ['R403', 'S403', 'V403'].map(a => `https://x/ark:/61903/3:1:${a}`) }));
      if (d !== '001234567') return send(200, '{"images":[]}');
      send(200, JSON.stringify({ images: [1, 2, 3, 4, 5].map(n => `https://x/ark:/61903/3:1:A${n}?wc=1`) }));
    });
  }
  const img = /^\/service\/records\/storage\/dascloud\/das\/v2\/(3:1:[^/]+)\/dist\.jpg/.exec(req.url);
  if (img) {
    if (img[1] === '3:1:R429') return send(429, '');
    if (/403$/.test(img[1])) return send(403, '{"error":"Access to artifact denied"}');
    return send(200, `image ${img[1]}`, 'image/jpeg');
  }
  if (req.url.startsWith('/platform/records/waypoints/W1')) {
    return send(200, JSON.stringify({ sourceDescriptions: [
      { about: 'https://x/platform/records/waypoints/W2?cc=9', titles: [{ value: 'Deaths 1888-1910' }] },
      { about: 'https://x/ark:/61903/3:1:B1' }, { about: 'https://x/ark:/61903/3:1:B2' },
    ] }));
  }
  if (req.url.startsWith('/service/search/hr/v2/personas')) {
    return send(200, JSON.stringify({ results: 2, entries: [
      { content: { gedcomx: { persons: [{ names: [{ nameForms: [{ fullText: 'Anna Rossi' }] }], facts: [{ type: 'x/Baptism', date: { original: '1750' }, place: { original: 'Town X' } }] }], sourceDescriptions: [{ about: 'https://x/ark:/61903/3:1:C1' }] } } },
      { content: { gedcomx: { persons: [{ names: [{ nameForms: [{ fullText: 'Anna Rossi' }] }], facts: [{ type: 'x/Baptism', place: { original: 'Elsewhere' } }] }] } } },
    ] }));
  }
  // Catalog: the response shapes seen live 2026-11-15.
  if (req.url.startsWith('/service/search/catalog/v3/search')) {
    return send(200, JSON.stringify({ searchHits: [{ metadataHit: { metadata: { title: [{ value: 'Town X. Civil records', lang: 'en-US' }], identifier: { value: 'https://www.familysearch.org/service/search/catalog/item/koha:123' } } } }] }));
  }
  if (req.url === '/service/search/catalog/item/koha:123') return send(200, JSON.stringify({ a: [{ digital_film_no: '2345678', text: 'Births 1820-1823' }] }));
  // image-data: the 403 shapes seen live 2026-11-23. R403 = Center or member, view only; S403 = staff only
  // (roles only in the rights URL); V403 opens in the viewer but won't download; Q429 = too many requests.
  // Live 2026-11-28: the firewall blocks the agentree user agent here, and the Bearer token is ignored (only the cookie counts).
  if (req.url === '/search/filmdatainfo/image-data') {
    if (/^agentree\//.test(req.headers['user-agent'])) return send(403, JSON.stringify({ incidentId: 'x', errorCode: '15', description: 'This request was blocked by our security service' }));
    if (req.headers.cookie !== 'fssessionid=good') return send(403, JSON.stringify({ error: { message: 'User not authorized to see this image.', failedRoles: ['CrxRoleAnyone', 'ThemisRoleAnyone'] } }));
    let b = '';
    req.on('data', c => (b += c));
    return req.on('end', () => {
      const ark = /3:1:[^/]+$/.exec(JSON.parse(b).args.imageURL)?.[0];
      const rights = q => ({ imageMeta: { sourceDescriptions: [{ rights: [`http://familysearch.org/accessControl?restricted=true&${q}&authorized=false`] }] } });
      if (ark === '3:1:R403') return send(403, JSON.stringify({ error: { failedRoles: ['CrxRoleFhlc', 'ThemisRoleFhlc', 'CrxRoleLdsMember', 'ThemisRoleLdsMember'], ...rights('allowDownload=false&allowPrint=true&failedRole=CrxRoleFhlc') } }));
      if (ark === '3:1:S403') return send(403, JSON.stringify({ error: rights('allowDownload=true&failedRole=CrxRolePipelineOperator') }));
      if (ark === '3:1:Q429') return send(429, '');
      send(200, JSON.stringify({ meta: { dgsNum: '001234567', imageIndex: 41, other: 'x' } }));
    });
  }
  send(404, '{}');
});

let base, state, fsmod;
before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  state = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-state-')));
  process.env.AGENTREE_FS_SITE = base;
  process.env.AGENTREE_FS_IMAGES = base;
  process.env.AGENTREE_STATE = state;
  fsmod = await import('../lib/familysearch.mjs');
});
after(() => server.close());

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  writeFileSync(join(dir, 'agentree.json'), JSON.stringify({ archives: { familysearch: { enabled: true, batchSize: 2, pauseSeconds: 0.01, tokenFile: join(dir, 'tok') } } }));
  writeFileSync(join(dir, 'tok'), 'good\n');
  return dir;
}

test('helpers', () => {
  assert.equal(fsmod.arkOf('https://x/ark:/61903/3:1:ABC-D?x'), '3:1:ABC-D');
  assert.equal(fsmod.dgsNum('3456789'), '003456789');
  assert.equal(fsmod.filmId('003456789'), '3456789');
  assert.match(fsmod.USER_AGENT, /^agentree\/\d/);
});

test('client: film list, honest user agent, token refresh on 401', async () => {
  const dir = project();
  writeFileSync(join(dir, 'tok'), 'stale\n');
  let refreshed = 0;
  const c = fsmod.client({ tokenFile: join(dir, 'tok'), refresh: () => { refreshed++; return 'good'; } });
  assert.deepEqual(await c.film('1234567'), ['3:1:A1', '3:1:A2', '3:1:A3', '3:1:A4', '3:1:A5']);
  assert.equal(refreshed, 1);
  assert.equal(readFileSync(join(dir, 'tok'), 'utf8').trim(), 'good');
  assert.match(seen.at(-1).ua, /^agentree\//);
});

test('client: signed out when refresh fails', async () => {
  const dir = project();
  writeFileSync(join(dir, 'tok'), 'stale\n');
  const c = fsmod.client({ tokenFile: join(dir, 'tok'), refresh: () => null });
  await assert.rejects(c.film('1234567'), fsmod.SignedOut);
});

test('client: waypoint, search, info', async () => {
  const dir = project();
  const c = fsmod.client({ tokenFile: join(dir, 'tok'), refresh: () => null });
  assert.deepEqual(await c.waypoint('W1', 9), { children: [{ title: 'Deaths 1888-1910', id: 'W2' }], arks: ['3:1:B1', '3:1:B2'] });
  const s = await c.search('q.surname=Rossi', { collection: 5, place: 'town x' });
  assert.deepEqual(s, { total: 2, rows: [{ people: ['Anna Rossi [Baptism:1750]'], ark: '3:1:C1' }] });
  assert.match(seen.at(-1).url, /f\.collectionId=5&count=100/);
  assert.deepEqual(await c.info('3:1:A1'), [['meta.dgsNum', '001234567'], ['meta.imageIndex', 41]]);
  assert.equal(seen.at(-1).cookie, 'fssessionid=good');
  assert.equal(seen.at(-1).ua, fsmod.BROWSER_USER_AGENT);
});

test('accessOf: firewall blocks and signed-out answers are not access levels', () => {
  const firewall = fsmod.accessOf(403, { incidentId: 'x', errorCode: '15', description: 'This request was blocked by our security service' });
  assert.equal(firewall.text, fsmod.NOT_AN_ANSWER.firewall);
  const signedOut = fsmod.accessOf(403, { error: { failedRoles: ['CrxRoleAnyone', 'ThemisRoleAnyone'] } });
  assert.equal(signedOut.text, fsmod.NOT_AN_ANSWER.signedOut);
  assert.notEqual(signedOut.text, 'Open online');
  assert.equal(fsmod.accessOf(200, {}).text, 'Open online');
});

test('client: info says when image-data was not an access answer', async () => {
  const dir = project();
  let fetchHeaders;
  const fake = async (url, init) => { fetchHeaders = init.headers; return new Response(JSON.stringify({ error: { failedRoles: ['CrxRoleAnyone', 'ThemisRoleAnyone'] } }), { status: 403 }); };
  const c = fsmod.client({ tokenFile: join(dir, 'tok'), refresh: () => null, fetch: fake });
  await assert.rejects(c.info('3:1:A1'), /^Error: 3:1:A1: HTTP 403, signed-out answer; token not accepted/);
  assert.equal(fetchHeaders.Cookie, 'fssessionid=good');
  assert.equal(fetchHeaders.Authorization, 'Bearer good');
});

test('accessLevel: roles to a plain level', () => {
  const L = fsmod.accessLevel;
  const pair = r => [`CrxRole${r}`, `ThemisRole${r}`];
  assert.equal(L([]), 'Open online');
  assert.equal(L(pair('Anyone')), 'Open online');
  assert.equal(L([...pair('Fhlc'), ...pair('Affiliate')]), 'Affiliate library OK');
  assert.equal(L([...pair('Fhlc'), ...pair('LdsMember')], true), 'FamilySearch Center or member, view only');
  assert.equal(L(pair('Fhlc')), 'FamilySearch Center only');
  assert.equal(L(pair('LdsMember')), 'Church member only');
  assert.equal(L(pair('PipelineOperator'), true), 'Staff only');
  assert.equal(L(['CrxRoleNew']), 'Restricted (roles: CrxRoleNew)');
});

test('client: access and info on refused images', async () => {
  const dir = project();
  const c = fsmod.client({ tokenFile: join(dir, 'tok'), refresh: () => null });
  const r = await c.access('3:1:R403');
  assert.equal(r.text, 'FamilySearch Center or member, view only');
  assert.equal(r.status, 403);
  assert.equal((await c.access('3:1:S403')).text, 'Staff only');
  assert.equal((await c.access('3:1:A1')).text, 'Open online');
  await assert.rejects(c.info('3:1:R403'), /refused \(HTTP 403\)\. Access: FamilySearch Center or member, view only/);
  // One call per image, with a pause between; stops at a 429.
  const sleeps = [];
  const a = await fsmod.checkAccess(c, ['3:1:R403', '3:1:Q429', '3:1:S403'], { pauseSeconds: 4, sleep: async ms => sleeps.push(ms) });
  assert.deepEqual(a.results.map(x => x.text), ['FamilySearch Center or member, view only']);
  assert.match(a.stopped, /429/);
  assert.deepEqual(sleeps, [4000]);
  (await import('node:fs')).rmSync(join(state, 'familysearch-429'));
});

test('client: catalog and item, without a browser tab', async () => {
  const dir = project();
  const c = fsmod.client({ tokenFile: join(dir, 'tok'), refresh: () => null });
  assert.deepEqual(await c.catalog('Town X'), [{ title: 'Town X. Civil records', id: 'koha:123' }]);
  assert.equal(decodeURIComponent(seen.at(-1).url.split('query=')[1]), '+place:"Town X"');
  assert.equal(seen.at(-1).auth, 'Bearer good');
  assert.deepEqual(await c.item('koha:123'), [{ film: '2345678', text: 'Births 1820-1823' }]);
  // Names with spaces are quoted once; one-word names are not.
  assert.equal(fsmod.catalogQuery('"Town X"'), '+place:"Town X"');
  assert.equal(fsmod.catalogQuery(' Rossi '), '+place:Rossi');
});

test('download: batches, skips existing, stops at 429 and blocks', async () => {
  const dir = project();
  const c = fsmod.client({ tokenFile: join(dir, 'tok'), refresh: () => null });
  const out = join(dir, 'vol');
  mkdirSync(out);
  writeFileSync(join(out, 'v-2.jpg'), 'already');
  const sleeps = [];
  const arks = ['3:1:A1', '3:1:A2', '3:1:A3', '3:1:R429', '3:1:A5'];
  const r = await fsmod.download(c, arks, [1, 2, 3, 4, 5], out, 'v', { batchSize: 2, pauseSeconds: 7, sleep: async ms => sleeps.push(ms) });
  assert.deepEqual(r.ok, [1, 3]);
  assert.deepEqual(r.exists, [2]);
  assert.match(r.failed[0], /^4: FamilySearch answered 429/);
  assert.match(r.stopped, /429/);
  assert.deepEqual(sleeps, [7000]);
  assert.ok(!existsSync(join(out, 'v-5.jpg')));
  assert.equal(readFileSync(join(out, 'v-1.jpg'), 'utf8'), 'image 3:1:A1');
  assert.ok(fsmod.blockedUntil() > new Date());
  writeFileSync(join(state, 'familysearch-429'), '');
  const old = new Date(Date.now() - 31 * 60000);
  (await import('node:fs')).utimesSync(join(state, 'familysearch-429'), old, old);
  assert.equal(fsmod.blockedUntil(), null);
});

test('lock: one download at a time', () => {
  const release = fsmod.lock();
  writeFileSync(join(state, 'familysearch.lock'), String(process.ppid)); // a live process that isn't us
  assert.throws(() => fsmod.lock(), /another FamilySearch download is running/);
  release();
  const r2 = fsmod.lock();
  r2();
});

// CLI runs in a child process (async spawn, so the fake server keeps answering).
function cli(dir, ...a) {
  return cliIn(dir, null, ...a);
}
function cliIn(dir, input, ...a) {
  const bin = fileURLToPath(new URL('../bin/familysearch.mjs', import.meta.url));
  return new Promise(res => {
    const p = spawn('node', [bin, ...a], { cwd: dir, env: { ...process.env } });
    let stdout = '', stderr = '';
    p.stdout.on('data', d => (stdout += d));
    p.stderr.on('data', d => (stderr += d));
    p.on('close', status => res({ status, stdout, stderr }));
    p.stdin.end(input ?? '');
  });
}

test('cleanToken', () => {
  assert.equal(fsmod.cleanToken('  abcdef123456\n'), 'abcdef123456');
  assert.equal(fsmod.cleanToken('x=1; fssessionid=abcdef123456; y=2'), 'abcdef123456');
  assert.equal(fsmod.cleanToken('short'), null);
  assert.equal(fsmod.cleanToken('two words here'), null);
  assert.equal(fsmod.cleanToken(''), null);
});

test('CLI token download and token -', async () => {
  const dir = project();
  const dl = join(dir, 'dl');
  mkdirSync(dl);
  const cfgFile = join(dir, 'agentree.json');
  const cfg = JSON.parse(readFileSync(cfgFile, 'utf8'));
  cfg.paths = { downloads: dl };
  writeFileSync(cfgFile, JSON.stringify(cfg));

  assert.match((await cli(dir, 'token', 'download')).stderr, /No agentree-familysearch-token\.txt/);
  writeFileSync(join(dl, 'agentree-familysearch-token.txt'), 'oldtoken1234');
  await new Promise(r => setTimeout(r, 20));
  writeFileSync(join(dl, 'agentree-familysearch-token (1).txt'), 'newtoken5678');
  const d = await cli(dir, 'token', 'download');
  assert.match(d.stdout, /token saved/);
  assert.equal(readFileSync(join(dir, 'tok'), 'utf8').trim(), 'newtoken5678');
  assert.ok(!existsSync(join(dl, 'agentree-familysearch-token.txt')) && !existsSync(join(dl, 'agentree-familysearch-token (1).txt')));

  assert.match((await cliIn(dir, 'fssessionid=piped12345; other=1', 'token', '-')).stdout, /token saved/);
  assert.equal(readFileSync(join(dir, 'tok'), 'utf8').trim(), 'piped12345');
  const bad = await cliIn(dir, 'nope', 'token', '-');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /not a FamilySearch session token/);
});

test('CLI film, get, ark, waypoint, search', async () => {
  const dir = project();
  const f = await cli(dir, 'film', '1234567');
  assert.equal(f.stderr, '');
  assert.match(f.stdout, /5 images -> .*research[\\/]archive[\\/]familysearch[\\/]1234567[\\/]images.txt/);
  const g = await cli(dir, 'get', '1234567', '2', '9');
  assert.match(g.stdout, /4 to fetch \(2-5\), 2 at a time, 0.01 s pause/);
  assert.match(g.stdout, /saved 4 \(2-5\)/);
  assert.ok(statSync(join(dir, 'research/archive/familysearch/1234567/1234567-5.jpg')).size > 0);
  assert.match((await cli(dir, 'get', '1234567', '2', '5')).stdout, /already archived/);
  assert.match((await cli(dir, 'ark', '3:1:A9')).stdout, /^ok: .*by-id[\\/]3_1_A9\.jpg/);
  const cfgFile = join(dir, 'agentree.json');
  const cfg = JSON.parse(readFileSync(cfgFile, 'utf8'));
  cfg.archives.familysearch.singleFolder = 'by-ark';
  writeFileSync(cfgFile, JSON.stringify(cfg));
  assert.match((await cli(dir, 'ark', '3:1:A8')).stdout, /^ok: .*familysearch[\\/]by-ark[\\/]3_1_A8\.jpg/);
  const w = await cli(dir, 'waypoint', 'W1', '9', 'deaths');
  assert.match(w.stdout, /W2\tDeaths 1888-1910\n2 images -> .*familysearch[\\/]deaths[\\/]images.txt/);
  assert.match((await cli(dir, 'search', 'q.surname=Rossi', '--place', 'Town X')).stdout, /Anna Rossi \[Baptism:1750\] >> 3:1:C1\n1 shown \(place "Town X"\); 2 matches in all/);
  // Town names with spaces work unquoted (two words) as well as quoted (one word).
  assert.equal((await cli(dir, 'catalog', 'Town', 'X')).stdout, 'koha:123\tTown X. Civil records\n1 catalog titles\n');
  assert.equal(decodeURIComponent(seen.at(-1).url.split('query=')[1]), '+place:"Town X"');
  assert.equal((await cli(dir, 'item', 'koha:123')).stdout, '2345678\tBirths 1820-1823\n1 films; list one with: familysearch.mjs film FILM\n');
  assert.equal((await cli(dir, 'film', '7654321')).status, 1);
  assert.equal((await cli(dir, 'get', 'nofilm', '1', '2')).status, 1);
});

test('CLI access, and refused images in ark and get', async () => {
  const dir = project();
  const date = /\(checked \d{4}-\d{2}-\d{2}\)/;
  const one = await cli(dir, 'access', '3:1:R403', '3:1:S403');
  assert.equal(one.status, 0);
  assert.match(one.stdout, new RegExp(`^3:1:R403\\t3:1:R403\\tFamilySearch Center or member, view only ${date.source}\\n3:1:S403\\t3:1:S403\\tStaff only ${date.source}\\n$`));
  // A film: image 10 by default, capped at the film's length; or the images asked for.
  assert.match((await cli(dir, 'access', '7654000')).stdout, /^7654000 image 3\t3:1:V403\tOpen online /);
  assert.match((await cli(dir, 'access', '7654000', '2')).stdout, /^7654000 image 2\t3:1:S403\tStaff only /);
  assert.match((await cli(dir, 'access', '7654000', '9')).stderr, /has 3 images; no image 9/);
  const ark = await cli(dir, 'ark', '3:1:R403');
  assert.equal(ark.status, 1);
  assert.match(ark.stderr, /3:1:R403: refused \(HTTP 403\)\. Access: FamilySearch Center or member, view only \(checked /);
  assert.match((await cli(dir, 'ark', '3:1:V403')).stderr, /Access: viewer opens it, but the download was refused/);
  assert.equal((await cli(dir, 'film', '7654000')).status, 0);
  const g = await cli(dir, 'get', '7654000', '1', '3');
  assert.match(g.stdout, /checking access for 3 refused image\(s\), one at a time/);
  assert.match(g.stdout, /access 1: FamilySearch Center or member, view only \(checked /);
  assert.match(g.stdout, /access 2: Staff only \(checked /);
  assert.match(g.stdout, /access 3: viewer opens it, but the download was refused \(checked /);
});

test('CLI refuses while blocked', async () => {
  const dir = project();
  writeFileSync(join(state, 'familysearch-429'), 'x');
  const r = await cli(dir, 'film', '1234567');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Blocked: FamilySearch answered 429/);
  (await import('node:fs')).rmSync(join(state, 'familysearch-429'));
});
