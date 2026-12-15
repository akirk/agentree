// agentree Find a Grave helpers: search memorials, read one memorial (dates, burial, inscription, bio, family
// links, citation), list its photos and download them.
// Paste browser/page.js first, then this file, each as ONE evaluate call, in a tab on www.findagrave.com.
// No sign-in needed. It reads the site's own pages; the command line gets a 403.
//
// window.agentree.fg:
//   locations(text)       places matching text: [{ id, name }]. Pass an id as search's location
//   cemeteries(opts)      { page, more, hits: [{ id, name, place, memorials, link }] }. opts: { name, location (an id
//                         from locations()), page }. Pass an id as search's cemetery
//   search(opts)          { total, page, pages, hits: [{ id, name, dates, cemetery: { id, name }, place, plot, link }] },
//                         20 a page. opts: { first, middle, last, born, bornRange, died, diedRange (a year; range:
//                         'exact', 'before', 'after', 1, 3, 5, 10 or 25), location (an id from locations()), cemetery
//                         (a cemetery id: search only there), maiden (true: match maiden names too), page }
//   memorial(id)          { id, name, veteran, famous, birth: { date, place }, death: { date, place }, burial: { cemetery, place,
//                         plot, gps }, inscription, bio, family: { Parents: [{ id, name, born, died }], ... },
//                         createdBy, added, citation, link }. id: a memorial id or link
//   photos(id)            [{ n, photoId, url, type, caption, addedBy, added }], every photo on the memorial (30 at most)
//   tasks(prefix, photos) download tasks for [{ n, url }], saved as <prefix>-<n>.jpg
// One request per call (a task: one per photo); pause between calls. A 429 comes back as a string: stop.
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const WWW = 'https://www.findagrave.com';
  const RANGES = ['exact', 'before', 'after', '1', '3', '5', '10', '25'];
  const BOT = 'the site answered a bot check, not the page: ask the user to open findagrave.com in this tab and pass the check';
  // The site's own place lookup, sent as the full query so a new site build doesn't break it.
  const TYPEAHEAD = `query locationTypeahead($search: LocationSearchInput) {
    locationsByTypeahead(search: $search) {
      total
      locations { ... on Location { id locations(format: short) { city county state country continent } names { name } } }
    }
  }`;

  const status = r => (r.status === 429 ? 'HTTP 429 (too many requests): stop and wait 30 minutes' : r.status === 403 ? 'HTTP 403: ' + BOT : 'HTTP ' + r.status);
  const page = async path => {
    const r = await A.fetchT(WWW + path, { credentials: 'include' });
    if (!r.ok) return status(r);
    const t = await r.text();
    if (/challenge-form|cf-chl-|<title>Just a moment/.test(t)) return BOT;
    return new DOMParser().parseFromString(t, 'text/html');
  };
  // Text with <br> as a new line and runs of spaces as one.
  const text = el => {
    if (!el) return '';
    const walk = n => (n.nodeType === 3 ? n.textContent : n.tagName?.toLowerCase() === 'br' ? '\n' : [...n.childNodes].map(walk).join(''));
    return walk(el).split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  };
  const line = el => text(el).replace(/\n/g, ' ');
  const idOf = v => {
    const s = String(v ?? '').trim();
    const m = /^\d+$/.test(s) ? [, s] : /findagrave\.com\/memorial\/(\d+)/.exec(s) || /^\/memorial\/(\d+)/.exec(s);
    if (!m) throw new Error('not a memorial id or link: ' + v);
    return m[1];
  };
  const cemeteryOf = href => /\/cemetery\/(\d+)/.exec(href ?? '')?.[1] ?? null;
  const year = (k, v) => {
    if (!/^\d{4}$/.test(String(v))) throw new Error(k + ' takes a year');
    return String(v);
  };
  const range = (k, v) => {
    if (v == null) return 'exact';
    if (!RANGES.includes(String(v))) throw new Error(k + ' takes ' + RANGES.join(', '));
    return String(v);
  };
  const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  A.fg = {
    async locations(name) {
      const q = String(name ?? '').trim();
      if (!q) throw new Error('give a place name');
      const r = await A.fetchT(WWW + '/orc/graphql', {
        method: 'POST', credentials: 'include',
        headers: { 'content-type': 'application/json', 'apollo-require-preflight': 'true' },
        body: JSON.stringify({ operationName: 'locationTypeahead', query: TYPEAHEAD, variables: { search: { name: q, autocomplete: 'location', categories: ['yes'] } } }),
      });
      if (!r.ok) return status(r);
      let d;
      try { d = JSON.parse(await r.text()); } catch { return BOT; }
      const list = d?.data?.locationsByTypeahead?.locations;
      if (!list) return 'the site changed its place lookup: ask the user to pick the place in the site\'s own search form and read locationId from the address';
      return list.map(x => {
        const h = x.locations?.[0] ?? {};
        return { id: x.id, name: [h.city, h.county, h.state, h.country].filter(Boolean).join(', ') || x.names?.[0]?.name || '' };
      });
    },
    async cemeteries(opts = {}) {
      const name = String(opts.name ?? '').trim();
      if (!name) throw new Error('give a cemetery name');
      const q = new URLSearchParams({ name });
      if (opts.location != null) {
        if (!/^[a-z]+_\d+$/.test(String(opts.location))) throw new Error('location takes an id from locations(), such as city_123');
        q.set('locationId', String(opts.location));
      }
      const n = Math.max(1, Number(opts.page ?? 1));
      if (n > 1) q.set('page', String(n));
      const d = await page('/cemetery/search?' + q);
      if (typeof d === 'string') return d;
      const hits = [...d.querySelectorAll('.memorial-item')].filter(e => /^cem-\d+$/.test(e.id)).map(e => {
        const id = e.id.slice(4);
        const a = e.querySelector('a[data-location]');
        let loc = {};
        try { loc = JSON.parse(a?.getAttribute('data-location') ?? '{}'); } catch { /* keep empty */ }
        const count = /([\d,]+)/.exec(line(e.querySelector('.mem-count')))?.[1];
        return {
          id,
          name: a?.getAttribute('data-cemetery-name') || line(e.querySelector('h3')),
          place: [loc.city, loc.county, loc.state, loc.country].filter(Boolean).join(', '),
          memorials: count ? Number(count.replace(/,/g, '')) : null,
          link: WWW + '/cemetery/' + id,
        };
      });
      // The site gives no total, only pages of 20.
      return { page: n, more: hits.length >= 20, hits };
    },
    async search(opts = {}) {
      const q = new URLSearchParams();
      for (const [k, p] of [['first', 'firstname'], ['middle', 'middlename'], ['last', 'lastname']]) {
        if (opts[k]) q.set(p, String(opts[k]).trim());
      }
      if (!q.has('lastname') && !q.has('firstname')) throw new Error('give a first or last name');
      for (const [k, p] of [['born', 'birth'], ['died', 'death']]) {
        if (opts[k] == null) continue;
        q.set(p + 'year', year(k, opts[k]));
        q.set(p + 'yearfilter', range(k + 'Range', opts[k + 'Range']));
      }
      if (opts.location != null) {
        if (!/^[a-z]+_\d+$/.test(String(opts.location))) throw new Error('location takes an id from locations(), such as city_123');
        q.set('locationId', String(opts.location));
      }
      if (opts.maiden) q.set('includeMaidenName', 'true');
      const n = Math.max(1, Number(opts.page ?? 1));
      if (n > 1) q.set('page', String(n));
      let path = '/memorial/search?';
      if (opts.cemetery != null) {
        if (!/^\d+$/.test(String(opts.cemetery))) throw new Error('cemetery takes a cemetery id');
        path = '/cemetery/' + opts.cemetery + '/memorial-search?';
      }
      const d = await page(path + q);
      if (typeof d === 'string') return d;
      const hits = [...d.querySelectorAll('.memorial-item')].filter(e => /^sr-\d+$/.test(e.id)).map(e => {
        const id = e.id.slice(3);
        const form = e.querySelector('.memorial-item---cemet form');
        const addr = [...e.querySelectorAll('.addr-cemet')];
        const plot = addr.find(p => p.querySelector('strong'));
        return {
          id,
          name: line(e.querySelector('.name-grave i')),
          dates: line(e.querySelector('.birthDeathDates')).replace(/ – /g, ' - '),
          cemetery: form ? { id: cemeteryOf(form.getAttribute('action')), name: line(form) } : null,
          place: line(addr.find(p => p !== plot)),
          plot: plot ? line(plot.querySelector('strong')) : '',
          link: WWW + '/memorial/' + id,
        };
      });
      const m = /([\d,]+) matching records?/.exec(d.body?.textContent ?? '');
      const total = m ? Number(m[1].replace(/,/g, '')) : hits.length;
      return { total, page: n, pages: Math.ceil(total / 20), hits };
    },
    async memorial(v) {
      const id = idOf(v);
      const d = await page('/memorial/' + id);
      if (typeof d === 'string') return d;
      const $ = s => d.getElementById(s);
      if (!$('bio-name')) return 'memorial ' + id + ' not found';
      const label = ul => line(d.getElementById(ul.getAttribute('aria-labelledby') ?? '')) || 'Family';
      const family = {};
      for (const ul of d.querySelectorAll('ul.member-family')) {
        family[label(ul)] = [...ul.querySelectorAll('li')].map(li => {
          const a = li.querySelector('a[href]');
          return {
            id: /\/memorial\/(\d+)/.exec(a?.getAttribute('href') ?? '')?.[1] ?? null,
            name: line(li.querySelector('h3')),
            born: line(li.querySelector('[itemprop="birthDate"]')),
            died: line(li.querySelector('[itemprop="deathDate"]')),
          };
        });
      }
      const gps = /[?&]q=(-?[\d.]+),(-?[\d.]+)/.exec($('gpsValue')?.getAttribute('href') ?? '');
      const cem = $('cemeteryNameLabel');
      const hidden = s => ($(s)?.getAttribute('value') ?? '').replace(/^[^:]*:\s*/, '').trim();
      const cite = $('citationInfo');
      const h1 = $('bio-name');
      return {
        id,
        // The heading's own text, without the Veteran and Famous badges.
        name: [...h1.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim(),
        veteran: !!h1.querySelector('.icon-vet'),
        famous: !!h1.querySelector('.icon-famous'),
        birth: { date: line($('birthDateLabel')), place: line($('birthLocationLabel')) },
        death: { date: line($('deathDateLabel')), place: line($('deathLocationLabel')) },
        burial: {
          cemetery: cem ? { id: cemeteryOf(cem.parentElement?.getAttribute('href')), name: line(cem) } : null,
          place: ['cemeteryCityName', 'cemeteryCountyName', 'cemeteryStateName', 'cemeteryCountryName'].map(s => line($(s))).filter(Boolean).join(', '),
          plot: line($('plotValueLabel')),
          gps: gps ? { lat: Number(gps[1]), lon: Number(gps[2]) } : null,
        },
        inscription: text($('inscriptionValue')),
        bio: text($('fullBio')),
        family,
        createdBy: hidden('originallyCreatedBy') || hidden('createdBy'),
        added: hidden('addedDate').slice(0, 10),
        citation: cite ? line(cite).replace('accessed )', 'accessed ' + today() + ')') : '',
        link: WWW + '/memorial/' + id,
      };
    },
    async photos(v) {
      const id = idOf(v);
      const d = await page('/memorial/' + id + '/-/photo');
      if (typeof d === 'string') return d;
      return [...d.querySelectorAll('.viewer-item')].map((e, i) => {
        const img = e.querySelector('.viewer-item---pic img');
        const src = img?.getAttribute('data-src') || img?.getAttribute('src') || '';
        const u = new URL(src, WWW);
        u.searchParams.delete('size');
        const by = /Added by:\s*(.*?)\s+on\s+(\d.*)$/.exec(line(e.querySelector('p.added-by')));
        const type = [...e.querySelectorAll('p')].map(line).find(s => /^Photo type:/.test(s));
        return {
          n: i + 1,
          photoId: e.getAttribute('data-photo-id'),
          url: u.href,
          type: type ? type.replace(/^Photo type:\s*/, '') : '',
          caption: text(e.querySelector('.photo-text')),
          addedBy: by?.[1] ?? '',
          added: by?.[2] ?? '',
        };
      });
    },
    tasks(prefix, photos) {
      return photos.map(p => {
        if (!/^https:\/\/images\.findagrave\.com\//.test(p.url ?? '')) throw new Error('not a Find a Grave photo: ' + p.url);
        return () => A.get(prefix + '-' + p.n + '.jpg', p.url);
      });
    },
  };
})();
return 'agentree findagrave helpers ready';
