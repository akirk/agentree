// agentree Fold3 helpers: search the index, read one hit, list the images in a roll, district or file,
// and download images at full size.
// Paste browser/page.js first, then this file, each as ONE evaluate call, in a tab on www.fold3.com where
// the user is signed in (directly or through Ancestry). Images need the user's own Fold3 subscription.
// It calls the site's own addresses.
//
// window.agentree.f3:
//   search(opts)            { total, hits: [{ ref, type, title, collection, fields, image, link }] }, 20 a page
//                           opts: { name ('Pietro Rossi': every word must match a name), keywords, collection
//                           (an id or a list, from facets()), born, died, year (with bornRange / diedRange /
//                           yearRange: +- years), page (default 1) }
//   facets(opts)            the collections the matches are in: { collections: [{ id, title, count }] }. Same opts
//   record(ref)             one hit: { ref, type, title, fields ({ label: value }), collection: { id, title },
//                           provider, image, images, link }. ref: a hit's ref ('SUB_IMAGE:123') or a Fold3 link
//   images(imageId, opts)   the images around one, in the same roll, district or file, in order:
//                           { group: { id, title, size }, images: [{ n, id, title }] }. opts: { before, after }
//                           (default 20 each). n is the image's number in the viewer
//   tasks(prefix, images, { full })
//                           download tasks for [{ id, n }], saved as <prefix>-<n>.jpg. full (default true): the
//                           original size, joined from pieces of up to 1600 px; false: one 1600 px picture
// One request per call (images: one per 60; a full-size download: one per piece plus one, 16 for a census sheet);
// pause between calls. A 429 comes back as a string: stop.
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const WWW = 'https://www.fold3.com';
  const IMG = 'https://img.fold3.com/img/img';
  const PIECE = 1600; // the site scales every picture so its longest side is 1600 px
  const sleep = ms => new Promise(res => setTimeout(res, ms));
  const SIGNED_OUT = 'signed out; ask the user to sign in at fold3.com in this tab';
  const NOT_DATA = 'the site answered a web page, not data (signed out, or a bot check): ask the user to look at their fold3 tab';
  const PATHS = { IMAGE: 'image', SUB_IMAGE: 'sub-image', INDEX_RECORD: 'record', FILE: 'file', STORY_PAGE: 'memorial' };
  const TYPES = Object.fromEntries(Object.entries(PATHS).map(([k, v]) => [v, k]));

  const status = r => {
    if (r.status === 429) return 'HTTP 429 (too many requests): stop and wait 30 minutes';
    if (r.status === 401) return 'HTTP 401: ' + SIGNED_OUT;
    return 'HTTP ' + r.status;
  };
  const json = async (url, opts = {}) => {
    const r = await A.fetchT(url, { credentials: 'include', ...opts, headers: { accept: 'application/json', ...opts.headers } });
    if (!r.ok) return status(r);
    const t = await r.text();
    try { return JSON.parse(t); } catch { return NOT_DATA; }
  };
  const docSearch = body => json(WWW + '/fold31-search/doc-search', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });

  const yearOf = (k, v) => {
    if (!/^\d{4}$/.test(String(v))) throw new Error(k + ' takes a year');
    return Number(v);
  };
  const query = opts => {
    const words = String(opts.name ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const keywords = String(opts.keywords ?? '').trim();
    if (!words.length && !keywords) throw new Error('give a name or keywords');
    const filters = [];
    for (const [k, type] of [['born', 'date.vital.birth'], ['died', 'date.vital.death'], ['year', 'date']]) {
      if (opts[k] == null) continue;
      const y = yearOf(k, opts[k]);
      const range = Math.max(0, Number(opts[k + 'Range'] ?? 0));
      filters.push({ type, values: [range ? (y - range) + '-' + (y + range) : String(y)] });
    }
    if (opts.collection != null) filters.push({ type: 'general.title.id', values: [].concat(opts.collection).map(String) });
    return {
      ...(keywords ? { keywords } : {}),
      fieldedKeywords: words.map(w => ({ type: 'full-name', texts: [w], exclude: false, strict: true })),
      filters,
    };
  };
  const fieldsOf = md => Object.fromEntries((md ?? []).filter(x => String(x.v ?? '').trim()).map(x => [x.l || x.n, x.v]));
  const linkOf = (type, id, slug) => WWW + '/' + (PATHS[type] ?? 'document') + '/' + id + (slug ? '/' + slug : '');

  // 'SUB_IMAGE:123', { ct, id }, or a link such as https://www.fold3.com/sub-image/123/some-slug.
  const refOf = v => {
    if (v && typeof v === 'object' && v.ct && v.id) return { ct: String(v.ct), id: String(v.id) };
    const s = String(v ?? '').trim();
    let m = /^([A-Z_]+):(\d+)$/.exec(s);
    if (m) return { ct: m[1], id: m[2] };
    m = /fold3\.com\/([a-z-]+)\/(\d+)/.exec(s);
    if (m && TYPES[m[1]]) return { ct: TYPES[m[1]], id: m[2] };
    throw new Error('not a fold3 ref or link: ' + v);
  };
  const imageIdOf = v => {
    const s = String(v ?? '').trim();
    if (/^\d+$/.test(s)) return s;
    const m = /fold3\.com\/image\/(\d+)/.exec(s);
    if (m) return m[1];
    throw new Error('not a fold3 image id or image link: ' + v + ' (for a hit, use record(ref).image)');
  };

  const hitOf = d => ({
    ref: d.id.ct + ':' + d.id.id, type: d.id.ct, title: d.t ?? '', collection: d.pid ?? null, fields: fieldsOf(d.md),
    image: d.im ? String(d.im) : null, link: linkOf(d.id.ct, d.id.id, d.sl),
  });

  // The token that opens one image, from the viewer's own call. No token: not in the subscription.
  const tokenOf = async id => {
    const d = await json(WWW + '/fold31-image-data/image/document/IMAGE/' + id + '?flag=TOKEN');
    if (typeof d === 'string') return { error: d };
    const token = d?.r?.o?.token;
    if (!token) return { error: 'not in the subscription (no image token): tell the user; do not buy it' };
    return { token, w: Number(d.d?.w), h: Number(d.d?.h) };
  };
  const picture = async (id, token, crop) => {
    const p = new URLSearchParams({ id, token, a: 'download' });
    if (crop) p.set('crop', crop.join(','));
    const r = await A.fetchT(IMG + '?' + p);
    if (!r.ok) return { error: r.status };
    if (!/^image\//.test(r.headers.get('content-type') || '')) return { error: 'not an image' };
    return { blob: await r.blob() };
  };
  // Full size: the site gives at most 1600 px per picture, but crops come at the original scale.
  // Fetch the image in pieces of up to 1600 px and draw them onto one canvas.
  const fullSize = async (id, token, w, h) => {
    const cols = Math.ceil(w / PIECE), rows = Math.ceil(h / PIECE);
    const pw = Math.ceil(w / cols), ph = Math.ceil(h / rows);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    for (let y = 0; y < h; y += ph) {
      for (let x = 0; x < w; x += pw) {
        if (x || y) await sleep(1000);
        const cw = Math.min(pw, w - x), ch = Math.min(ph, h - y);
        const p = await picture(id, token, [x, y, cw, ch]);
        if (p.error) return p;
        g.drawImage(await window.createImageBitmap(p.blob), x, y, cw, ch);
      }
    }
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.92));
    return blob ? { blob } : { error: 'too big for the canvas' };
  };
  const download = async (file, id, full) => {
    try {
      const t = await tokenOf(id);
      if (t.error) return file + ':' + (/^HTTP 429/.test(t.error) ? '429' : t.error);
      await sleep(1000);
      const p = full && t.w > 0 && t.h > 0 ? await fullSize(id, t.token, t.w, t.h) : await picture(id, t.token);
      if (p.error) return file + ':' + p.error;
      A.save(file, p.blob);
      return file + ':ok';
    } catch (e) {
      return file + ':' + (e.name === 'AbortError' ? 'timeout' : e.name);
    }
  };

  A.f3 = {
    async search(opts = {}) {
      const page = Math.max(1, Number(opts.page ?? 1));
      const d = await docSearch({ ...query(opts), offset: (page - 1) * 20, maxCount: 20 });
      if (typeof d === 'string') return d;
      return { total: Number(d.total ?? 0), hits: (d.hits ?? []).map(x => hitOf(x.doc)) };
    },
    async facets(opts = {}) {
      const d = await docSearch({ ...query(opts), maxCount: 0, facetRequests: [{ type: 'general.title.id', mode: 'NONE', maxCount: 50 }] });
      if (typeof d === 'string') return d;
      const f = (d.facets ?? []).find(x => x.type === 'general.title.id');
      return { collections: (f?.facets ?? []).map(x => ({ id: Number(x.v), title: x.l ?? '', count: Number(x.c) })) };
    },
    async record(ref) {
      const r = refOf(ref);
      const d = await json(WWW + '/fold31/api/obj-ref/content/' + r.ct + '/' + r.id);
      if (typeof d === 'string') return d;
      return {
        ref: r.ct + ':' + r.id, type: r.ct, title: d.t ?? '', fields: fieldsOf(d.md),
        collection: d.p ? { id: d.p.id, title: d.p.t ?? '' } : null, provider: d.p?.cp?.n ?? '',
        image: d.im ? String(d.im) : r.ct === 'IMAGE' ? r.id : null, images: d.ic ?? null,
        link: linkOf(r.ct, r.id, d.sl),
      };
    },
    async images(imageId, opts = {}) {
      const id = imageIdOf(imageId);
      const want = { before: Math.max(0, Number(opts.before ?? 20)), after: Math.max(0, Number(opts.after ?? 20)) };
      const strip = async (path, params) => json(WWW + '/fold31-search/filmstrip' + path + '?' + new URLSearchParams(params));
      const first = await strip('/' + id, { count: Math.min(60, want.after), 'prev-count': Math.min(60, want.before) });
      if (typeof first === 'string') return first;
      const anchor = (first.n ?? []).find(x => String(x.i) === id);
      if (!anchor) return 'image ' + id + ' not found';
      const g = (first.c ?? []).find(c => c.i === anchor.c) ?? {};
      const inGroup = list => (list ?? []).filter(x => x.c === anchor.c);
      const k = (first.n ?? []).indexOf(anchor);
      let before = inGroup(first.n.slice(0, k)).reverse(), after = inGroup(first.n.slice(k + 1));
      // At most 60 each way per call: step from the ends for more, until the group ends.
      for (const [side, path] of [['before', '/previous/'], ['after', '/next/']]) {
        let list = side === 'before' ? before : after;
        while (list.length < want[side] && list.length && list.length % 60 === 0) {
          await sleep(1000);
          const more = await strip(path + list.at(-1).i, { count: Math.min(60, want[side] - list.length) });
          if (typeof more === 'string') return more;
          let add = inGroup(more.n);
          if (side === 'before') add = add.reverse();
          if (!add.length) break;
          list = list.concat(add);
        }
        if (side === 'before') before = list; else after = list;
      }
      const all = [...before.slice(0, want.before).reverse(), anchor, ...after.slice(0, want.after)];
      return {
        group: { id: anchor.c, title: g.t ?? '', size: g.z ?? null },
        images: all.map(x => ({ n: Number(x.o) + 1, id: String(x.i), title: x.t ?? '' })),
      };
    },
    tasks(prefix, images, { full = true } = {}) {
      return images.map(x => () => download(prefix + '-' + x.n + '.jpg', imageIdOf(x.id), full));
    },
  };
})();
return 'agentree fold3 helpers ready';
