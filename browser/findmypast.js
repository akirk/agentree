// agentree Findmypast helpers: search the record index, read a record's full transcript and household,
// list the images around a record's image, and download images at full size.
// Paste browser/page.js first, then this file, each as ONE evaluate call, in a tab on www.findmypast.com
// (or search.findmypast.com) where the user is signed in. Records and images need their own subscription.
// It calls the site's own addresses.
//
// window.agentree.fmp:
//   search(opts)            { total, pages, hits: [{ id, set, dataset, category, year, name, place, image, link }] }
//                           opts: { last, first, variants (name variants, default false), year, born, died
//                           (with yearRange / bornRange / diedRange: +- years), place, keywords, others (other
//                           first names on the record), category ('parish baptisms'), collection, country,
//                           set (a record set id from a hit, e.g. '1891gbc'), page (default 1, 20 hits a page) }
//   facets(opts)            how the matches split: { categories: [{ value, count }], collections: [...] }. Same opts
//   record(id)              one record's transcript, only when the subscription covers it: { id, set, dataset,
//                           fields ({ label: value }, in the site's order), image: { id, set }, household, link }
//   images(imageId, opts)   the images around one, in order: [{ n, id }]. opts: { before, after } (default 20 each)
//   tasks(prefix, images, { parent, set })
//                           download tasks for [{ id, n }], saved as <prefix>-<n>.jpg at full size. parent: a record
//                           id from the same record set; set: the image's set (record(...).image.set)
// One request per call (record: two; images: one per 20); pause between calls. A 429 comes back as a string: stop.
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const WWW = 'https://www.findmypast.com';
  const VIEWER = 'https://search.findmypast.com';
  const GATEWAY = '/titan/marshal/record-gateway/image/';
  const sleep = ms => new Promise(res => setTimeout(res, ms));
  const SIGNED_OUT = 'signed out; ask the user to sign in at findmypast.com in this tab';
  const NOT_DATA = 'the site answered a web page, not data (signed out, or a bot check): ask the user to look at their findmypast tab';

  const status = r => {
    if (r.status === 429) return 'HTTP 429 (too many requests): stop and wait 30 minutes';
    if (r.status === 401) return 'HTTP 401: ' + SIGNED_OUT;
    return 'HTTP ' + r.status;
  };
  const json = async (url, opts) => {
    const r = await A.fetchT(url, { credentials: 'include', ...opts });
    if (!r.ok) return status(r);
    const t = await r.text();
    try { return JSON.parse(t); } catch { return NOT_DATA; }
  };
  const gql = async (query, variables) => {
    const j = await json(WWW + '/titan/marshal/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }),
    });
    if (typeof j === 'string') return j;
    if (j.errors?.length) return 'the site said: ' + j.errors.map(e => e.message).join('; ');
    return j.data;
  };

  const yearOf = (k, v) => {
    if (!/^\d{4}$/.test(String(v))) throw new Error(k + ' takes a year');
    return String(v);
  };
  const filters = opts => {
    const f = [];
    const add = (field, v, extra = {}) => { if (v != null && String(v).trim()) f.push({ field, values: [String(v).trim().toLowerCase()], ...extra }); };
    add('LastName', opts.last, { variants: !!opts.variants });
    add('FirstName', opts.first, { variants: !!opts.variants });
    for (const [k, field] of [['year', 'EventYear'], ['born', 'YearOfBirth'], ['died', 'YearOfDeath']]) {
      if (opts[k] == null) continue;
      const range = opts[k + 'Range'];
      f.push({ field, values: [yearOf(k, opts[k])], ...(range ? { offset: Number(range) } : {}) });
    }
    add('KeywordsPlace', opts.place);
    add('Keywords', opts.keywords);
    add('FirstNamesOther', opts.others);
    add('SourceCategory', opts.category);
    add('SourceCollection', opts.collection);
    add('SourceCountry', opts.country);
    add('RecordMetadataId', opts.set);
    if (!f.some(x => /Name|Keywords/.test(x.field))) throw new Error('give a name (last or first) or keywords');
    return f;
  };
  const fieldMap = fields => Object.fromEntries((fields ?? []).map(x => [x.fieldId, x.value]));
  const transcriptLink = id => WWW + '/transcript?id=' + encodeURIComponent(id);

  // Findmypast ids have slashes (GBC/1891/0000000001); accept a transcript or viewer link too.
  const idOf = v => {
    const s = String(v ?? '').trim();
    const m = /[?&]id=([^&#]+)/.exec(s);
    const id = m ? decodeURIComponent(m[1]) : s;
    if (!id || /\s/.test(id)) throw new Error('not a findmypast record id or link: ' + v);
    return id;
  };
  // n: the number at the end of the image id (GBC/1891/0001/0304 is 304), so names stay the same between calls.
  const numOf = (id, k) => {
    const m = /(\d+)$/.exec(id);
    return m ? Number(m[1]) : k + 1;
  };

  const download = async (file, id, parent, set) => {
    const base = GATEWAY + encodeURIComponent(id);
    try {
      // The info call opens the image for this session; the image itself has no parameters.
      const i = await A.fetchT(base + '/info.json?' + new URLSearchParams({ parentRecordId: parent, recordMetadataId: set, untiled: 'true' }));
      if (!i.ok) return file + ':' + (i.status === 403 ? 'not in the subscription, or parent/set wrong' : i.status);
      await sleep(1000);
      const r = await A.fetchT(base + '/full/full/0/default.jpg');
      if (!r.ok) return file + ':' + r.status;
      if (!/^image\//.test(r.headers.get('content-type') || '')) return file + ':not an image';
      A.save(file, await r.blob());
      return file + ':ok';
    } catch (e) {
      return file + ':' + (e.name === 'AbortError' ? 'timeout' : e.name);
    }
  };

  A.fmp = {
    async search(opts = {}) {
      const d = await gql(`query s($filters: [Filter!]!, $pageNumber: Int) {
        recordSearchResults(filters: $filters, pageNumber: $pageNumber) {
          numberOfRecords numberOfNextPages
          records { id fields { fieldId value } image { id recordMetadataId } } } }`,
      { filters: filters(opts), pageNumber: Number(opts.page ?? 1) });
      if (typeof d === 'string') return d;
      const r = d.recordSearchResults ?? {};
      return {
        total: Number(r.numberOfRecords ?? 0),
        pages: Number(opts.page ?? 1) + Number(r.numberOfNextPages ?? 0),
        hits: (r.records ?? []).map(rec => {
          const f = fieldMap(rec.fields);
          return {
            id: rec.id, set: f.RecordMetadataId ?? '', dataset: f.DatasetName ?? '', category: f.SourceCategory ?? '',
            year: f.EventYear ?? '', name: [f.FirstName, f.LastName].filter(Boolean).join(' '), place: f.DisplayAddress ?? '',
            image: rec.image ? { id: rec.image.id, set: rec.image.recordMetadataId } : null, link: transcriptLink(rec.id),
          };
        }),
      };
    },
    async facets(opts = {}) {
      const d = await gql(`query f($filters: [Filter!]!) { recordSearchCategoryFacets(filters: $filters) { field counts { value numberOfRecords } } }`,
        { filters: filters(opts) });
      if (typeof d === 'string') return d;
      const out = {};
      for (const g of d.recordSearchCategoryFacets ?? []) {
        const key = g.field === 'SourceCategory' ? 'categories' : g.field === 'SourceCollection' ? 'collections' : g.field;
        out[key] = (g.counts ?? []).map(c => ({ value: c.value, count: Number(c.numberOfRecords) }));
      }
      return out;
    },
    async record(id) {
      const rid = idOf(id);
      const e = await gql(`query e($recordId: ID!) { result: getTranscriptEntitlement(recordId: $recordId) { decision reason } }`, { recordId: rid });
      if (typeof e === 'string') return e;
      // Only a subscription: never spend credits or free views without the user.
      if (!e.result?.decision || e.result.reason !== 'Subscriber') {
        return 'not in the subscription (' + (e.result?.reason ?? 'no answer') + '): tell the user; do not buy it';
      }
      await sleep(1000);
      const d = await gql(`mutation t($recordId: String!, $confirmedPurchase: Boolean) {
        fulfillTranscript(recordId: $recordId, confirmedPurchase: $confirmedPurchase) {
          action
          transcript { id fields { fieldId value }
            recordSet { id fields { fieldId displayLabel displayOnSite transcriptionDisplayOrder } }
            imageFulfillableItem { id recordMetadataId }
            otherPeopleRelatedRecords { title records { id fields { fieldId value } } } } } }`,
      { recordId: rid, confirmedPurchase: false });
      if (typeof d === 'string') return d;
      const t = d.fulfillTranscript;
      if (t?.action !== 'SUCCESS_USING_SUBSCRIPTION' || !t.transcript) return 'not shown: ' + (t?.action ?? 'no answer');
      const all = fieldMap(t.transcript.fields);
      const fields = {};
      const shown = (t.transcript.recordSet?.fields ?? [])
        .filter(x => x.displayOnSite && x.transcriptionDisplayOrder != null && String(all[x.fieldId] ?? '').trim() && all[x.fieldId] !== '-')
        .sort((a, b) => a.transcriptionDisplayOrder - b.transcriptionDisplayOrder);
      for (const x of shown) fields[x.displayLabel] = all[x.fieldId];
      const rel = t.transcript.otherPeopleRelatedRecords;
      const groups = rel == null ? [] : Array.isArray(rel) ? rel : [rel];
      const img = t.transcript.imageFulfillableItem;
      return {
        id: t.transcript.id, set: all.RecordMetadataId ?? '', dataset: all.DatasetName ?? '', fields,
        image: img ? { id: img.id, set: img.recordMetadataId } : null,
        household: groups.flatMap(g => (g.records ?? []).map(r => {
          const f = fieldMap(r.fields);
          delete f.Id;
          for (const k of Object.keys(f)) if (f[k] === '-' || f[k] == null || f[k] === '') delete f[k];
          return { id: r.id, group: g.title ?? '', ...f };
        })),
        link: transcriptLink(t.transcript.id),
      };
    },
    async images(imageId, opts = {}) {
      const id = idOf(imageId);
      const want = { before: Math.max(0, Number(opts.before ?? 20)), after: Math.max(0, Number(opts.after ?? 20)) };
      const nav = async (from, prev, next) => json(VIEWER + '/record/GetImageNavigation?' + new URLSearchParams({ ImageId: from, PreviousNumber: prev, NextNumber: next }));
      const first = await nav(id, Math.min(20, want.before), Math.min(20, want.after));
      if (typeof first === 'string') return first;
      let before = (first.Filmstrip?.Previous ?? []).map(x => x.ImageUppId);
      let after = (first.Filmstrip?.Next ?? []).map(x => x.ImageUppId);
      // The site gives at most 20 each way: step from the ends for more.
      for (const [side, key] of [['before', 'Previous'], ['after', 'Next']]) {
        let list = side === 'before' ? before : after;
        while (list.length < want[side] && list.length && list.length % 20 === 0) {
          await sleep(1000);
          const from = list[list.length - 1];
          const more = await nav(from, side === 'before' ? Math.min(20, want[side] - list.length) : 0, side === 'after' ? Math.min(20, want[side] - list.length) : 0);
          if (typeof more === 'string') return more;
          const add = (more.Filmstrip?.[key] ?? []).map(x => x.ImageUppId);
          if (!add.length) break;
          list = list.concat(add);
        }
        if (side === 'before') before = list; else after = list;
      }
      return [...before.reverse(), id, ...after].map((x, k) => ({ n: numOf(x, k), id: x }));
    },
    tasks(prefix, images, { parent, set } = {}) {
      if (!parent || !set) throw new Error('tasks needs { parent, set }: a record id from the same record set, and the image set from record(...).image.set');
      const p = idOf(parent);
      return images.map(x => () => download(prefix + '-' + x.n + '.jpg', idOf(x.id), p, String(set)));
    },
  };
})();
return 'agentree findmypast helpers ready';
