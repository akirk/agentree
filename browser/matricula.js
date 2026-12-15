// agentree Matricula helpers (data.matricula-online.eu: Catholic parish registers, mostly Germany, Austria
// and Poland). The image host serves an image only at the address the site's viewer loads, so downloads
// page through the viewer in a tab. Paste browser/page.js first, then this file, each as ONE evaluate
// call, in a tab on data.matricula-online.eu. To download, the tab must show the register itself. No sign-in needed.
//
// window.agentree.mat:
//   registers(parish, page)      one page of a parish's register list: { rows: [{ book, type, dates, path }], pages }
//                                (parish like "/de/oesterreich/wien/01-st-stephan/"; path null if not online)
//   images(register)             image URLs of a register, in viewer order (index n-1 = image n, the viewer's ?pg=n),
//                                and the site's label for each: { urls, labels }
//   tasks(prefix, urls, a, b)    download tasks for images a..b, for agentree.start (tab on the register's page)
//   shown(urls, n)               show image n in the viewer; the address it loaded, null if the tab isn't on this register
// Example: const r = await agentree.mat.images('/de/oesterreich/wien/01-st-stephan/01-001/'); agentree.start(agentree.mat.tasks('stst01', r.urls, 1, 10), 2000);
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  // A full link or a path -> the path, without ?pg= or #.
  const pathOf = s => String(s).replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '').replace(/\/?$/, '/');
  const text = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const list = (html, key) => {
    const m = new RegExp('"' + key + '":\\s*(\\[[^\\]]*\\])').exec(html);
    return m ? JSON.parse(m[1]) : null;
  };
  A.mat = {
    async registers(parish, page = 1) {
      const r = await A.fetchT(pathOf(parish) + (page > 1 ? '?page=' + page : ''));
      if (!r.ok) return 'HTTP ' + r.status;
      const html = await r.text();
      const rows = [];
      // Each register is a <tr> whose first cells hold the links, then book, type and dates. Detail rows (class="collapse") are skipped.
      for (const tr of html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
        const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1]);
        if (tds.length < 4) continue;
        const link = /href="([^"#]+)"[^>]*>\s*<span[^>]*fa-camera/.exec(tds[0]);
        rows.push({ book: text(tds[1]), type: text(tds[2]), dates: text(tds[3]), path: link ? link[1] : null });
      }
      const pages = Math.max(page, ...[...html.matchAll(/href="\?page=(\d+)"/g)].map(m => Number(m[1])));
      return { rows, pages };
    },
    async images(register) {
      const r = await A.fetchT(pathOf(register));
      if (!r.ok) return 'HTTP ' + r.status;
      const html = await r.text();
      const files = list(html, 'files');
      const host = (/"path":\s*"([^"]+)"/.exec(html) || [])[1];
      if (!files || !host) return 'no image list on the register page (not online, or the page changed)';
      return { urls: files.map(f => host.replace(/\/$/, '') + f), labels: list(html, 'labels') || [] };
    },
    // The image host serves an image only at the address the viewer itself loads (with its own tokens).
    // So each task shows image n in the viewer, as a person paging through would, then saves what it loaded.
    // Needs the tab on this register's own page.
    async shown(urls, n, ms = 20000) {
      const links = document.querySelectorAll('.docview-pagelink');
      if (links.length !== urls.length) return null;
      performance.setResourceTimingBufferSize(100000);
      const base = urls[n - 1] + '?';
      const find = () => performance.getEntriesByType('resource').map(e => e.name).find(u => u.startsWith(base) && /[?&]ctrl=/.test(u));
      if (!find()) links[n - 1].click();
      const end = Date.now() + ms;
      for (let u = find(); Date.now() < end; u = find()) {
        if (u) return u;
        await new Promise(r => setTimeout(r, 300));
      }
      return find() || 'timeout';
    },
    tasks(prefix, urls, a, b) {
      const out = [];
      for (let n = a; n <= b; n++) {
        const name = prefix + '-' + n + '.jpg';
        out.push(async () => {
          if (!urls[n - 1]) return name + ':no such image';
          const u = await A.mat.shown(urls, n);
          if (!u) return name + ':open this register in the tab first';
          if (u === 'timeout') return name + ':viewer did not load it';
          return A.get(name, u);
        });
      }
      return out;
    },
  };
})();
return 'agentree matricula helpers ready';
