import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// page.js + matricula.js, run as function bodies against a fake site shaped like data.matricula-online.eu.
const row = (book, type, dates, href) => `
  <tr>
    <td nowrap>
      ${href ? `<a class="mr-2 btn" href="${href}" target="_blank">
        <span title="Zum Buch" class="fa fa-camera"></span>
      </a>` : ''}
      <a class="btn" title="Matrikelinfos" data-toggle="collapse" href="#details-1"><span class="fa fa-book"></span></a>
    </td>
    <td nowrap>${book}</td>
    <td>${type}</td>
    <td>${dates}</td>
  </tr>
  <tr class="collapse" id="details-1">
    <td colspan="4"><dl><dt>Matrikeltyp</dt><dd>Taufen</dd></dl></td>
  </tr>`;
const PARISH = `<table><tr><th>Buch</th><th>Typ</th></tr>
  ${row('01-001', 'Taufbuch', '1701-1750', '/de/land/bistum/town-x/01-001/')}
  ${row('02-001', 'Trauungsbuch', '1701-1780', null)}
</table>
<a href="?page=2">2</a><a href="?page=3">3</a>`;
const REGISTER = `<script>
dv1 = new arc.imageview.MatriculaDocView("document", {
  "labels": ["01-Einband_0001", "02-Taufe_0001", "02-Taufe_0002"],
  "files": ["/image/AAA/", "/image/BBB/", "/image/CCC/"],
  "path": "https://img.example/",
  "zoom": 1
});</script>`;

function site() {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    if (url === '/de/land/bistum/town-x/' || url === '/de/land/bistum/town-x/?page=2') return { ok: true, text: async () => PARISH };
    if (url === '/de/land/bistum/town-x/01-001/') return { ok: true, text: async () => REGISTER };
    if (url === '/de/land/bistum/town-x/09-009/') return { ok: true, text: async () => '<html>no viewer</html>' };
    // The image host answers only at the address the viewer loaded (with its tokens).
    if (url.startsWith('https://img.example/image/BBB/?')) return { ok: false, status: 429 };
    if (/^https:\/\/img\.example\/image\/\w+\/\?csrf=t&ctrl=c$/.test(url)) return { ok: true, status: 200, blob: async () => new Blob(['x']) };
    if (url.startsWith('https://img.example/')) return { ok: false, status: 403 };
    return { ok: false, status: 404 };
  };
  // The viewer: one page link per image; clicking one loads that image with tokens (a resource timing entry).
  const entries = [];
  const files = ['AAA', 'BBB', 'CCC'];
  const links = files.map(f => ({ click() { if (f !== 'CCC') entries.push({ name: `https://img.example/image/${f}/?csrf=t&ctrl=c` }); } }));
  const saved = [];
  const document = {
    body: { appendChild() {} },
    createElement: () => ({ click() { saved.push(this.download); }, remove() {} }),
    viewer: true,
    querySelectorAll: sel => (sel === '.docview-pagelink' && document.viewer ? links : []),
  };
  const performance = { setResourceTimingBufferSize() {}, getEntriesByType: () => entries };
  const window = {};
  const timer = (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 60000) t.unref(); return t; };
  const run = f => new Function('window', 'document', 'fetch', 'setTimeout', 'performance',
    readFileSync(new URL('../browser/' + f, import.meta.url), 'utf8'))(window, document, fetch, timer, performance);
  return { window, run, calls, saved, document, entries };
}

function loaded() {
  const s = site();
  s.run('page.js');
  s.run('matricula.js');
  return { ...s, mat: s.window.agentree.mat, A: s.window.agentree };
}

test('matricula.js needs page.js first', () => {
  const s = site();
  assert.throws(() => s.run('matricula.js'), /paste browser\/page.js first/);
  s.run('page.js');
  assert.equal(s.run('matricula.js'), 'agentree matricula helpers ready');
});

test('registers reads one page of the parish list, with the page count', async () => {
  const { mat, calls } = loaded();
  assert.deepEqual(await mat.registers('https://data.matricula-online.eu/de/land/bistum/town-x/'), {
    rows: [
      { book: '01-001', type: 'Taufbuch', dates: '1701-1750', path: '/de/land/bistum/town-x/01-001/' },
      { book: '02-001', type: 'Trauungsbuch', dates: '1701-1780', path: null },
    ],
    pages: 3,
  });
  await mat.registers('/de/land/bistum/town-x', 2);
  assert.equal(calls.at(-1), '/de/land/bistum/town-x/?page=2');
  assert.equal(await mat.registers('/de/nowhere/'), 'HTTP 404');
});

test('images gives full image URLs and labels in viewer order', async () => {
  const { mat } = loaded();
  assert.deepEqual(await mat.images('https://data.matricula-online.eu/de/land/bistum/town-x/01-001/?pg=2'), {
    urls: ['https://img.example/image/AAA/', 'https://img.example/image/BBB/', 'https://img.example/image/CCC/'],
    labels: ['01-Einband_0001', '02-Taufe_0001', '02-Taufe_0002'],
  });
  assert.match(await mat.images('/de/land/bistum/town-x/09-009/'), /no image list/);
});

test('tasks show each image in the viewer and save what it loaded; a 429 stops the batch', async () => {
  const { mat, A, saved, calls } = loaded();
  const { urls } = await mat.images('/de/land/bistum/town-x/01-001/');
  A.start(mat.tasks('tx', urls, 1, 3));
  assert.equal(await A.wait(2000), '2 done DONE | problems: tx-2.jpg:429 STOPPED: 429 (too many requests)');
  assert.deepEqual(saved, ['tx-1.jpg']);
  assert.ok(calls.includes('https://img.example/image/AAA/?csrf=t&ctrl=c'));
  assert.ok(!calls.includes('https://img.example/image/AAA/'));
  A.start(mat.tasks('tx', urls, 4, 4));
  assert.equal(await A.wait(2000), '1 done DONE | problems: tx-4.jpg:no such image');
});

test('shown: an image already loaded is not clicked again; wrong tab; viewer that never loads', async () => {
  const { mat, document, entries } = loaded();
  const { urls } = await mat.images('/de/land/bistum/town-x/01-001/');
  assert.equal(await mat.shown(urls, 1), 'https://img.example/image/AAA/?csrf=t&ctrl=c');
  assert.equal(await mat.shown(urls, 1), 'https://img.example/image/AAA/?csrf=t&ctrl=c');
  assert.equal(entries.length, 1);
  assert.equal(await mat.shown(urls, 3, 400), 'timeout');
  document.viewer = false;
  assert.equal(await mat.shown(urls, 1), null);
  const s = loaded();
  s.document.viewer = false;
  s.A.start(s.mat.tasks('tx', urls, 1, 1));
  assert.equal(await s.A.wait(2000), '1 done DONE | problems: tx-1.jpg:open this register in the tab first');
});
