// agentree Antenati helpers (Portale Antenati, the Italian state archives). Images load only from a tab on
// antenati.cultura.gov.it: the command line gets 403, and opening the image host directly hits a Cloudflare
// block. Paste browser/page.js first, then this file, each as ONE evaluate call, in a tab on that site
// (any page, e.g. a register's ark page). No sign-in needed.
//
// window.agentree.an:
//   registers(town, year)        registers of a town and year: [{ title, ark }]   (ark like "an_ua12345")
//   container(ark)               container id of a register, read from its ark page ("an_ua12345" or "12345")
//   manifest(container)          image service URLs of a container (index n-1 = image n)
//   images(ark)                  container() then manifest()
//   tasks(prefix, svcs, a, b, w) download tasks for images a..b at width w (default 1600), for agentree.start
//   clear()                      delete the token-bookmark cookies (container() calls it after each page)
// Example: const s = await agentree.an.images('an_ua12345'); agentree.start(agentree.an.tasks('txm1856', s, 66, 76), 1000);
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const DAM = 'https://dam-antenati.cultura.gov.it/antenati/containers/';
  const num = ark => String(ark).replace(/^.*an_ua/, '').replace(/\D.*$/, '');
  A.an = {
    // Each ark page sets two token-bookmark-* cookies. After about 40 pages every request fails with
    // 400 "request header field exceeds server limit"; deleting them avoids that.
    clear() {
      let n = 0;
      for (const c of document.cookie.split('; ')) {
        const k = c.split('=')[0];
        if (/token-bookmark-/.test(k)) { document.cookie = k + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'; n++; }
      }
      return n;
    },
    async registers(town, year) {
      const r = await A.fetchT('/search-registry/?localita=' + encodeURIComponent(town) + '&anno=' + encodeURIComponent(year));
      if (!r.ok) return 'HTTP ' + r.status;
      const d = new DOMParser().parseFromString(await r.text(), 'text/html');
      return [...d.querySelectorAll('a')].filter(a => /Vedi il registro/.test(a.textContent) && /an_ua\d+/.test(a.getAttribute('href') || ''))
        .map(a => {
          const li = a.closest('li');
          return { title: li ? li.textContent.replace(/\s+/g, ' ').replace(/\s*Vedi il registro\s*/, ' ').trim() : '', ark: 'an_ua' + num(a.getAttribute('href')) };
        });
    },
    async container(ark) {
      const r = await A.fetchT('/ark:/12657/an_ua' + num(ark) + '/');
      A.an.clear();
      if (!r.ok) return 'HTTP ' + r.status;
      const m = /containers\/([A-Za-z0-9]+)\/manifest/.exec(await r.text());
      return m ? m[1] : null;
    },
    async manifest(container) {
      const r = await A.fetchT(DAM + container + '/manifest');
      if (!r.ok) return 'HTTP ' + r.status;
      return (await r.json()).sequences[0].canvases.map(c => c.images[0].resource.service['@id']);
    },
    async images(ark) {
      const c = await A.an.container(ark);
      if (!c || c.startsWith('HTTP')) return c || 'no container on the ark page';
      return A.an.manifest(c);
    },
    // "full/full" fails, and a width larger than the image's own returns 403: stay at 1600 or below
    // (the image's own width is in <svc>/info.json).
    tasks(prefix, svcs, a, b, w = 1600) {
      const out = [];
      for (let n = a; n <= b; n++) {
        const name = prefix + '-' + n + '.jpg';
        out.push(async () => svcs[n - 1] ? A.get(name, svcs[n - 1] + '/full/' + w + ',/0/default.jpg') : name + ':no such image');
      }
      return out;
    },
  };
})();
return 'agentree antenati helpers ready';
