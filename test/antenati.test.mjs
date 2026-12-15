import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// page.js + antenati.js, run as function bodies against a fake site.
const MANIFEST = { sequences: [{ canvases: [1, 2, 3].map(n => ({ images: [{ resource: { service: { '@id': 'https://iiif/svc' + n } } }] })) }] };
const SEARCH = `<ul>
  <li>Town X > Matrimoni 1856 <a href="https://antenati.cultura.gov.it/ark:/12657/an_ua100/">Vedi il registro</a></li>
  <li>Town X > Morti 1856 <a href="/ark:/12657/an_ua101/">Vedi il registro</a></li>
  <li><a href="/other/">Something else</a></li>
</ul>`;

function site() {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    if (url.startsWith('/search-registry/')) return { ok: true, text: async () => SEARCH };
    if (url === '/ark:/12657/an_ua100/') return { ok: true, text: async () => '<script>m="https://dam/antenati/containers/AbC12/manifest"</script>' };
    if (url === '/ark:/12657/an_ua999/') return { ok: true, text: async () => '<html>no viewer</html>' };
    if (url.endsWith('/containers/AbC12/manifest')) return { ok: true, json: async () => MANIFEST };
    if (url.startsWith('https://iiif/svc2/')) return { ok: false, status: 403 };
    if (url.startsWith('https://iiif/')) return { ok: true, status: 200, blob: async () => new Blob(['x']) };
    return { ok: false, status: 404 };
  };
  // Cookies: reading gives "k=v; k2=v2"; writing an expired cookie deletes it.
  const jar = new Map([['antenati_antenati_token-bookmark-save-100', '1'], ['antenati_antenati_token-bookmark-delete-100', '2'], ['session', 's']]);
  const saved = [];
  const document = {
    get cookie() { return [...jar].map(([k, v]) => k + '=' + v).join('; '); },
    set cookie(s) { const [kv] = s.split(';'); const k = kv.split('=')[0]; if (/expires=Thu, 01 Jan 1970/.test(s)) jar.delete(k); },
    body: { appendChild() {} },
    createElement: () => ({ click() { saved.push(this.download); }, remove() {} }),
  };
  // Just enough DOMParser for the search page: <li> items holding <a> links.
  class DOMParser {
    parseFromString(html) {
      const as = [];
      for (const li of html.matchAll(/<li>([\s\S]*?)<\/li>/g)) {
        const liNode = { textContent: li[1].replace(/<[^>]+>/g, '') };
        for (const a of li[1].matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)) {
          as.push({ textContent: a[2], getAttribute: () => a[1], closest: () => liNode });
        }
      }
      return { querySelectorAll: () => as };
    }
  }
  const window = {};
  const timer = (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 60000) t.unref(); return t; };
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', 'DOMParser',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, timer, DOMParser);
  return { window, run, calls, jar, saved };
}

test('antenati.js needs page.js first', () => {
  const s = site();
  assert.throws(() => s.run('antenati.js'), /paste browser\/page.js first/);
  s.run('page.js');
  assert.equal(s.run('antenati.js'), 'agentree antenati helpers ready');
});

function loaded() {
  const s = site();
  s.run('page.js');
  s.run('antenati.js');
  return { ...s, an: s.window.agentree.an, A: s.window.agentree };
}

test('registers lists a town and year', async () => {
  const { an, calls } = loaded();
  assert.deepEqual(await an.registers('Town X', 1856), [
    { title: 'Town X > Matrimoni 1856', ark: 'an_ua100' },
    { title: 'Town X > Morti 1856', ark: 'an_ua101' },
  ]);
  assert.equal(calls[0], '/search-registry/?localita=Town%20X&anno=1856');
});

test('container reads the ark page and clears the bookmark cookies', async () => {
  const { an, jar } = loaded();
  assert.equal(await an.container('an_ua100'), 'AbC12');
  assert.deepEqual([...jar.keys()], ['session']);
  assert.equal(await an.container(999), null);
  assert.equal(await an.container('an_ua5'), 'HTTP 404');
});

test('images gives the service URLs in image order', async () => {
  const { an } = loaded();
  assert.deepEqual(await an.images('https://antenati.cultura.gov.it/ark:/12657/an_ua100/'), ['https://iiif/svc1', 'https://iiif/svc2', 'https://iiif/svc3']);
  assert.equal(await an.images('an_ua999'), 'no container on the ark page');
});

test('tasks download at width 1600 and report problems', async () => {
  const { an, A, calls, saved } = loaded();
  const svcs = await an.manifest('AbC12');
  A.start(an.tasks('txm', svcs, 1, 4));
  assert.equal(await A.wait(2000), '4 done DONE | problems: txm-2.jpg:403 txm-4.jpg:no such image');
  assert.deepEqual(saved, ['txm-1.jpg', 'txm-3.jpg']);
  assert.ok(calls.includes('https://iiif/svc1/full/1600,/0/default.jpg'));
  an.tasks('w', svcs, 1, 1, 800)[0]();
  assert.ok(calls.includes('https://iiif/svc1/full/800,/0/default.jpg'));
});
