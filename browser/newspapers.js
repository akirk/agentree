// agentree Newspapers.com helpers: search the page text and the indexed obituaries, marriages and births,
// read where the words are on a page, list an issue's pages, and download pages or full-size crops.
// Paste browser/page.js first, then this file, each as ONE evaluate call, in a tab on www.newspapers.com
// where the user is signed in (pages need their own subscription). It calls the site's own addresses.
//
// window.agentree.news:
//   search(words, opts)     { total, next, hits: [{ kind, page, date, paper, paperId, place, pageNumber, article, fields, link }] }
//                           opts: { from, to (a year or YYYY-MM-DD), region ('us-mo', or a list), papers (paper ids),
//                           kinds ('page' (default), 'obituary', 'marriage', 'birth', or a list), count (default 20),
//                           next (the `next` of the previous call, for the next results) }
//   facets(words, opts)     where the matches are: { papers: [{ id, title, place, count }], regions: [{ code, count }],
//                           kinds: [{ kind, count }] }. Same opts as search
//   page(id)                one page: paper, date, edition, page number, place, size, whether the subscription
//                           covers it (canView) and allows downloads (download), link
//   issue(paperId, date)    an issue's pages in order: { paperId, date, editions: [{ pages: [{ n, id, page }] }] }
//   hits(id, words)         where the words are on a page: boxes x0,y0,x1,y1 as fractions of the page, best first
//   articles(id)            the obituaries, marriages, births and enslavement notices the site indexed on a page:
//                           { articles: [{ kind, article, box, fields }], otherStories }. fields are the site's own
//                           machine reading: the person (self), spouses, children, dates, places
//   text(id, article)       the machine-read text of one indexed article (`article` from articles() or a search hit)
//   tasks(prefix, pages)    download tasks for [{ id, n }] (e.g. issue(...).editions[0].pages), saved as <prefix>-<n>.jpg,
//                           at the size the site's own "Save as JPG" gives
//   clipTasks(prefix, clips)
//                           download tasks for [{ id, box, n }]: the box (x0,y0,x1,y1 fractions) at full resolution,
//                           saved as <prefix>-<n>.jpg
// One request per call, two for page details; pause between calls. A 429 comes back as a string: stop.
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const SITE = 'https://www.newspapers.com';
  const sleep = ms => new Promise(res => setTimeout(res, ms));
  const NOT_DATA = 'the site answered a web page, not data (signed out, or a bot check): ask the user to look at their newspapers.com tab';

  const get = async (path, opts) => {
    const r = await A.fetchT(path, opts);
    if (r.status === 429) return 'HTTP 429 (too many requests): stop and wait 30 minutes';
    if (r.status === 401) return 'HTTP 401: signed out; ask the user to sign in at newspapers.com in this tab';
    if (!r.ok) return 'HTTP ' + r.status;
    const t = await r.text();
    try { return JSON.parse(t); } catch { return NOT_DATA; }
  };
  const idOf = v => {
    const m = /(?:^|\/image\/)(\d+)\/?(?:[?#].*)?$/.exec(String(v).trim());
    if (!m) throw new Error('not a page id or newspapers.com image link: ' + v);
    return m[1];
  };
  const list = v => (Array.isArray(v) ? v.join(',') : String(v));
  const DATE = /^\d{4}(-\d{2}-\d{2})?$/;
  const query = (words, opts, extra) => {
    if (!String(words ?? '').trim()) throw new Error('give words to search for');
    const q = new URLSearchParams({ keyword: String(words).trim(), 'entity-types': list(opts.kinds ?? 'page') });
    for (const [k, p] of [['from', 'date-start'], ['to', 'date-end']]) {
      if (opts[k] == null) continue;
      if (!DATE.test(String(opts[k]))) throw new Error(k + ' takes a year or YYYY-MM-DD');
      q.set(p, String(opts[k]));
    }
    if (opts.region) q.set('region', list(opts.region).toLowerCase());
    if (opts.papers) q.set('publication-ids', list(opts.papers));
    q.set('start', opts.next ?? '*');
    for (const [k, v] of Object.entries(extra)) q.set(k, String(v));
    return '/api/search/query?' + q;
  };
  // Indexed articles come in two shapes: { self: { givenName, surname, ... } } and, on a page's article list,
  // { self: { FullName: [...], GivenName: [...], DeathDates: [{ value }] }, children: [...] }.
  const NAME_PARTS = /^(fullname|givenname|middlename|surname|title|suffix)$/i;
  const SKIP = ['id', 'articleId', 'rectangle', 'polygon', 'page', 'extractionKey', 'excluded', 'version'];
  const first = v => (Array.isArray(v) ? v[0] : v);
  const isPerson = v => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).some(k => NAME_PARTS.test(k));
  const nameOf = p => {
    const full = first(p.fullName ?? p.FullName);
    if (full) return String(full).replace(/[\s,;:]+$/, '').trim();
    return [first(p.givenName ?? p.GivenName), first(p.middleName), first(p.surname ?? p.Surname)].filter(Boolean).join(' ');
  };
  const val = v => {
    if (v == null) return '';
    if (Array.isArray(v)) return [...new Set(v.map(val).filter(Boolean))].join('; ');
    if (typeof v === 'object') return isPerson(v) ? nameOf(v) : v.value != null ? String(v.value) : '';
    return String(v).replace(/&amp;/g, '&').trim();
  };
  // Flat fields: people as names, the main people's details as "self DeathDates", "spouse residencePlaces" ...
  const fieldsOf = o => {
    const body = o?.extraction ?? o?.marriage ?? o?.birth ?? o?.enslavement ?? o ?? {};
    const f = {};
    for (const [k, v] of Object.entries(body)) {
      if (SKIP.includes(k)) continue;
      const s = val(v);
      if (s) f[k] = s;
      if (!isPerson(v)) continue;
      for (const [d, x] of Object.entries(v)) {
        const t = NAME_PARTS.test(d) ? '' : val(x);
        if (t) f[k + ' ' + d] = t;
      }
    }
    return f;
  };
  const r4 = n => Math.round(n * 10000) / 10000;
  const boxOf = (o, w, h) => {
    if (o.polygon?.length) {
      const xs = o.polygon.map(p => p.x);
      const ys = o.polygon.map(p => p.y);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(r4).join(',');
    }
    const r = o.rectangle;
    return r && w && h ? [r.x / w, r.y / h, (r.x + r.width) / w, (r.y + r.height) / h].map(r4).join(',') : '';
  };
  // Page details, rights and the page's access token.
  const auth = id => get('/api/client/image/authorize/?id=' + id);
  // The user id inside the token (the image server wants both).
  const userOf = tok => {
    try { return JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).u; } catch { return 0; }
  };
  // The size the site's own "Save as JPG" asks for: full size up to about 10 megapixels, smaller above.
  const fit = (w, h) => {
    const a = w * h;
    if (a <= 10240000) return [w, h];
    const r = Math.sqrt(Math.min(Math.max(10240000, a / 4), 64000000) / a);
    return [Math.round(r * w), Math.round(r * h)];
  };
  const download = async (file, id, crop) => {
    const a = await auth(id);
    if (typeof a === 'string') return file + ':' + a.replace(/^HTTP (\d+).*/, '$1');
    if (!a.image?.canView) return file + ':not in the subscription';
    if (!a.rights?.Download?.allowed) return file + ':no download right';
    const tok = a.rights.Download.fcfToken || a.iat;
    const q = { institutionId: 0, id, user: userOf(tok), iat: tok, brightness: 0, contrast: 0, invert: 0 };
    let size;
    if (crop) {
      const [x0, y0, x1, y1] = crop;
      const x = Math.max(0, Math.floor(x0 * a.image.width));
      const y = Math.max(0, Math.floor(y0 * a.image.height));
      const w = Math.min(a.image.width - x, Math.ceil((x1 - x0) * a.image.width));
      const h = Math.min(a.image.height - y, Math.ceil((y1 - y0) * a.image.height));
      q.crop = `${x}_${y}_${w}_${h}`;
      size = [w, h];
    } else size = fit(a.image.width, a.image.height);
    Object.assign(q, { width: size[0], height: size[1], a: 'download', filename: file.replace(/\.jpg$/, ''), highlight: 'light', ts: Math.floor(Date.now() / 1000) });
    await sleep(1000);
    try {
      const r = await A.fetchT('/img/img?' + new URLSearchParams(q));
      if (!r.ok) return file + ':' + r.status;
      if (!/^image\//.test(r.headers.get('content-type') || '')) return file + ':not an image';
      A.save(file, await r.blob());
      return file + ':ok';
    } catch (e) {
      return file + ':' + (e.name === 'AbortError' ? 'timeout' : e.name);
    }
  };
  const boxNums = b => {
    const v = (Array.isArray(b) ? b : String(b).split(',')).map(Number);
    if (v.length !== 4 || v.some(n => !(n >= 0 && n <= 1)) || v[2] <= v[0] || v[3] <= v[1]) throw new Error('box takes x0,y0,x1,y1 fractions of the page: ' + b);
    return v;
  };

  A.news = {
    async search(words, opts = {}) {
      const j = await get(query(words, opts, { count: opts.count ?? 20 }));
      if (typeof j === 'string') return j;
      return {
        total: j.recordCount ?? 0,
        next: j.records?.length ? j.nextStart ?? null : null,
        hits: (j.records ?? []).map(rec => {
          const p = rec.page ?? {};
          return {
            kind: rec.type, page: p.id, date: p.date, paper: rec.publication?.name ?? '', paperId: rec.publication?.canonicalId ?? rec.publication?.id,
            place: rec.publication?.location ?? '', pageNumber: p.pageNumber ?? '', article: rec.articleId ?? null,
            fields: rec.type !== 'page' && rec[rec.type] ? fieldsOf(rec[rec.type]) : {},
            link: SITE + '/image/' + p.id + '/' + (rec.articleId ? '?article=' + rec.articleId : ''),
          };
        }),
      };
    },
    async facets(words, opts = {}) {
      const j = await get(query(words, opts, { count: 0, 'facet-publication': 20, 'include-publication-metadata': true, 'facet-region': 30, 'facet-entity': 10 }));
      if (typeof j === 'string') return j;
      const f = j.facets ?? {};
      return {
        papers: (f.publication ?? []).map(p => ({ id: p.value, title: p.title ?? '', place: p.location ?? '', count: p.count })),
        regions: (f.region ?? []).map(r => ({ code: r.value, count: r.count })),
        kinds: (f.entity ?? []).map(e => ({ kind: e.value, count: e.count })),
      };
    },
    async page(id) {
      const a = await auth(idOf(id));
      if (typeof a === 'string') return a;
      const i = a.image ?? {};
      return {
        id: i.imageId, paper: i.publicationTitle ?? '', paperId: i.publicationId, date: i.date ?? '', edition: i.edition ?? '',
        page: i.title ?? '', place: i.location ?? '', language: i.language ?? '', width: i.width, height: i.height,
        canView: !!i.canView, download: !!a.rights?.Download?.allowed, link: SITE + '/image/' + i.imageId + '/',
      };
    },
    async issue(paperId, date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('date takes YYYY-MM-DD');
      const j = await get('/api/browse/get-issue/' + encodeURIComponent(paperId) + '/' + date);
      if (typeof j === 'string') return j;
      if (!j.editions?.length) return 'no issue of paper ' + paperId + ' on ' + date;
      return {
        paperId: j.publicationId, date: j.date,
        editions: j.editions.map(e => ({ pages: (e.pages ?? []).map((p, k) => ({ n: k + 1, id: p.id, page: p.number ?? '' })) })),
      };
    },
    async hits(id, words) {
      const pid = idOf(id);
      if (!String(words ?? '').trim()) throw new Error('give words to find');
      const a = await auth(pid);
      if (typeof a === 'string') return a;
      await sleep(1000);
      const j = await get('/api/search/hits?' + new URLSearchParams({ images: pid, terms: String(words).trim().replace(/\s+/g, '|') }));
      if (typeof j === 'string') return j;
      const { width: w, height: h } = a.image;
      return (Array.isArray(j) && j[0] ? j[0] : [])
        .sort((x, y) => x.relevanceIndex - y.relevanceIndex)
        .map(b => boxOf({ rectangle: b }, w, h));
    },
    async articles(id) {
      const pid = idOf(id);
      const a = await auth(pid);
      if (typeof a === 'string') return a;
      await sleep(1000);
      const j = await get('/api/article/page/' + pid + '/articles', { headers: { Authorization: 'Bearer: ' + a.iat } });
      if (typeof j === 'string') return j;
      const { width: w, height: h } = a.image;
      const out = [];
      for (const [key, kind] of [['obituaries', 'obituary'], ['marriages', 'marriage'], ['births', 'birth'], ['enslavements', 'enslavement']]) {
        for (const o of j[key] ?? []) if (!o.excluded) out.push({ kind, article: o.articleId ?? o.id, box: boxOf(o, w, h), fields: fieldsOf(o) });
      }
      return { articles: out, otherStories: (j.everydayStories ?? []).length + (j.crimeArticles ?? []).length };
    },
    async text(id, article) {
      const pid = idOf(id);
      const a = await auth(pid);
      if (typeof a === 'string') return a;
      await sleep(1000);
      const j = await get('/api/client/image/ocr/?' + new URLSearchParams({ page: pid, type: 'article', objectId: String(article), iat: a.iat }));
      if (j === 'HTTP 404') return 'no text for article ' + article + ' on page ' + pid;
      if (typeof j === 'string') return j;
      return j.ocr ?? '';
    },
    tasks(prefix, pages) {
      return pages.map(p => () => download(prefix + '-' + p.n + '.jpg', idOf(p.id)));
    },
    clipTasks(prefix, clips) {
      return clips.map(c => {
        const box = boxNums(c.box);
        return () => download(prefix + '-' + c.n + '.jpg', idOf(c.id), box);
      });
    },
  };
})();
return 'agentree newspapers helpers ready';
