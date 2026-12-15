// agentree FamilySearch helpers, for when the command-line adapter (bin/familysearch.mjs) is blocked,
// or to save the session token from a browser other than Safari. Paste browser/page.js first, then this file,
// each as ONE evaluate call, in a signed-in tab on www.familysearch.org.
//
// window.agentree.fs:
//   catalog(place)            catalog titles for a place: [{ title, id }]   (id like "koha:123456" or "olib:123456")
//   item(id)                  films of a catalog item: [{ film, text }]     (film = digital film number)
//   film(dgs)                 image ARKs of a film (index n-1 = image n)
//   tasks(prefix, arks, a, b) download tasks for images a..b, for agentree.start(tasks, pauseMs)
//   saveToken()               save the session token as a download, for `familysearch.mjs token download`
//                             (any browser; the token never shows in the conversation)
// Keep batches small (3 or so) with a pause: agentree.start(agentree.fs.tasks('1234567', arks, 1, 3), 10000).
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const tok = () => (document.cookie.match(/fssessionid=([^;]+)/) || [])[1];
  const H = () => ({ Authorization: 'Bearer ' + tok(), Accept: 'application/json' });
  const arkOf = s => { const m = /(3:1:[^?/\s"]+)/.exec(String(s)); return m ? m[1] : null; };
  // Catalog fields come as one { value } or a list of them.
  const texts = x => [].concat(x ?? []).map(v => (v && typeof v === 'object' ? v.value : v)).filter(v => v != null);
  // Every object in a JSON value that has key k.
  const withKey = (o, k, out = []) => {
    if (o && typeof o === 'object') {
      if (!Array.isArray(o) && k in o) out.push(o);
      for (const v of Object.values(o)) withKey(v, k, out);
    }
    return out;
  };
  A.fs = {
    saveToken() {
      const t = tok();
      if (!t) return 'signed out: ask the user to sign in at familysearch.org in this tab';
      A.save('agentree-familysearch-token.txt', new Blob([t]));
      return 'saved; now run: familysearch.mjs token download';
    },
    async catalog(place) {
      // A name with spaces must be quoted, or only its first word is the place.
      const p = String(place).trim().replace(/^"(.*)"$/, '$1');
      const q = '+place:' + (/\s/.test(p) ? '"' + p + '"' : p);
      const r = await A.fetchT('/service/search/catalog/v3/search?count=50&query=' + encodeURIComponent(q), { headers: H() });
      if (!r.ok) return 'HTTP ' + r.status;
      const j = await r.json();
      return (j.searchHits || []).map(h => h.metadataHit && h.metadataHit.metadata).filter(Boolean)
        .map(m => ({ title: texts(m.title).join(' '), id: String(texts(m.identifier)[0] || '').replace(/^.*\/item\//, '') }));
    },
    async item(id) {
      const r = await A.fetchT('/service/search/catalog/item/' + id, { headers: H() });
      if (!r.ok) return 'HTTP ' + r.status;
      return withKey(await r.json(), 'digital_film_no').map(o => ({ film: o.digital_film_no, text: o.text || '' }));
    },
    async film(dgs) {
      const d = String(dgs).replace(/\D/g, '').padStart(9, '0');
      const r = await A.fetchT('/search/filmdatainfo/film-data', {
        method: 'POST',
        headers: { ...H(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'film-data', args: { dgsNum: d, state: {}, locale: 'en' } }),
      });
      if (!r.ok) return 'HTTP ' + r.status;
      return ((await r.json()).images || []).map(arkOf).filter(Boolean);
    },
    tasks(prefix, arks, a, b) {
      const out = [];
      for (let n = a; n <= b; n++) {
        out.push(() => A.get(prefix + '-' + n + '.jpg',
          'https://sg30p0.familysearch.org/service/records/storage/dascloud/das/v2/' + arks[n - 1] + '/dist.jpg?proxy=true',
          { headers: { Authorization: 'Bearer ' + tok() } }));
      }
      return out;
    },
  };
})();
return 'agentree familysearch helpers ready';
