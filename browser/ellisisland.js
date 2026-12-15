// agentree Ellis Island helpers (Statue of Liberty & Ellis Island Foundation, www.statueofliberty.org): search
// arrival records, read one passenger, list everyone on the same manifest page, list a film's images and download
// them. The records and images come from FamilySearch through the Foundation's site; no account needed.
// Paste browser/page.js first, then this file, each as ONE evaluate call, in a tab on www.statueofliberty.org.
// It calls the site's own addresses.
//
// window.agentree.ei:
//   search(opts)          { total, page, hits: [{ id, name, arrived, residence, collection, location, link }] }.
//                         opts: { first, last (required), exactFirst, exactLast, sex ('Male'/'Female'), bornFrom,
//                         bornTo, arrivedFrom, arrivedTo (years), state (where they arrived: 'New York'), residence,
//                         ship, filters ({ field: value or [values] } from facets()), page (default 1), count
//                         (default 20, at most 100) }. The site shows the first 2000
//   facets(opts)          the filters the matches can be narrowed by: [{ field, name, values: [{ label, value,
//                         count }] }] (birthplace and residence regions, collection, sex, ...). Same opts
//   passenger(id)         { id, name, given, surname, sex, age, born, arrived, location, residence, nationality,
//                         marital, ship, departure, line, frame, imageRef, collection, image (the manifest page's
//                         FamilySearch id), record, link, other }. id: a hit's id or an arrival-details link
//   page(image)           everyone indexed on one manifest page: [{ id, name, arrived, residence }]
//   images(image, opts)   the film's images: { total, images: [{ n, image }] }, n as in the site's viewer. opts:
//                         { from, to } (image numbers; default the 7 around the given image)
//   tasks(prefix, images, { full })
//                         download tasks for [{ n, image }], saved as <prefix>-<n>.jpg. full (default true): the
//                         original from FamilySearch, using the key the site puts in its own thumbnail links; if
//                         that fails, the site's own image. false: the site's image (1600 px wide or 1200 px high)
// One request per call (images: one per 7 images); pause between calls. A 429 comes back as a string: stop.
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const WWW = 'https://www.statueofliberty.org';
  const AJAX = WWW + '/wp-admin/admin-ajax.php';
  const FS = 'https://www.familysearch.org/ark:/61903/';
  const NOT_DATA = 'the site answered a web page, not data (a bot check or an error): ask the user to look at their statueofliberty.org tab';
  const DAS = 'https://sg30p0.familysearch.org/service/records/storage/dascloud/das/v2/';
  const sleep = ms => new Promise(res => setTimeout(res, ms));
  let nonce = null;
  // The FamilySearch key the site puts in its own thumbnail links; kept here, never returned.
  let fsKey = null;
  const keep = list => {
    for (const x of list ?? []) {
      const k = /[?&]access_token=([^&]+)/.exec(x.thumbnailUrl ?? '')?.[1];
      if (k) { fsKey = decodeURIComponent(k); return; }
    }
  };

  const status = r => (r.status === 429 ? 'HTTP 429 (too many requests): stop and wait 30 minutes' : 'HTTP ' + r.status);
  const form = data => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(data)) for (const x of [].concat(v)) p.append(k, x);
    return p;
  };
  const call = async (data, { html = false } = {}) => {
    const r = await A.fetchT(AJAX, { method: 'POST', credentials: 'include', body: form(data) });
    if (!r.ok) return status(r);
    const t = await r.text();
    if (html) return t;
    try { return JSON.parse(t); } catch { return NOT_DATA; }
  };
  // The site's security token: fetched once, fetched again when the site says it is stale.
  const fresh = async () => {
    const d = await call({ action: 'passenger_refresh_nonce' });
    if (typeof d === 'string') return d;
    nonce = d?.data?.nonce ?? null;
    return nonce ? null : NOT_DATA;
  };
  const ajax = async (data, opts) => {
    if (!nonce) { const e = await fresh(); if (e) return e; }
    let d = await call({ ...data, nonce }, opts);
    const stale = x => x && typeof x === 'object' && !x.success && /invalid security token|nonce expired/i.test(JSON.stringify(x.data ?? ''));
    if (stale(d)) {
      const e = await fresh();
      if (e) return e;
      d = await call({ ...data, nonce }, opts);
    }
    return d;
  };
  const failed = d => (typeof d === 'string' ? d : d?.success ? null : d?.data?.message || String(d?.data || 'the site could not answer'));

  const idOf = v => {
    const s = String(v ?? '').trim();
    const m = /^[A-Z0-9]{4}-[A-Z0-9]{2,4}$/i.exec(s) ? [, s] : /[?&]id=([A-Z0-9-]+)/i.exec(s) || /ark:\/61903\/1:1:([A-Z0-9-]+)/i.exec(s);
    if (!m) throw new Error('not a passenger id or arrival-details link: ' + v);
    return m[1].toUpperCase();
  };
  const imageOf = v => {
    const m = /3:1:([A-Z0-9-]+)/i.exec(String(v ?? ''));
    if (!m) throw new Error('not a manifest image id (3:1:...) or link: ' + v);
    return '3:1:' + m[1].toUpperCase();
  };
  const year = (k, v) => {
    if (!/^\d{4}$/.test(String(v))) throw new Error(k + ' takes a year');
    return String(v);
  };
  const link = id => WWW + '/arrival-details/?id=' + id;
  const hitOf = x => ({
    id: x.id, name: x.name ?? '', arrived: x.formatted_arrival_date || x.arrival_date || '', residence: x.residence_place ?? '',
    collection: x.arrival_collection ?? '', location: x.arrival_location ?? '', link: link(x.id),
  });

  // The search form's fields, and filters from facets(): { birthplace: [value, ...], collection: value }.
  const query = (opts, page, count) => {
    const last = String(opts.last ?? '').trim();
    if (last.length < 2) throw new Error('give a last name (2 letters or more)');
    const q = { action: 'passenger_search_api', search_type: 'passenger', page, page_size: count, last_name: last };
    if (opts.first) q.first_name = String(opts.first).trim();
    if (opts.exactFirst) q.exact_match_first = 'on';
    if (opts.exactLast) q.exact_match_last = 'on';
    if (opts.sex != null) {
      if (!['Male', 'Female'].includes(opts.sex)) throw new Error("sex takes 'Male' or 'Female'");
      q.sex = opts.sex;
    }
    for (const [k, p] of [['bornFrom', 'birth_year_from'], ['bornTo', 'birth_year_to'], ['arrivedFrom', 'arrival_year_from'], ['arrivedTo', 'arrival_year_to']]) {
      if (opts[k] != null) q[p] = year(k, opts[k]);
    }
    if (q.birth_year_from && !q.birth_year_to) q.birth_year_to = '1974';
    if (q.birth_year_to && !q.birth_year_from) q.birth_year_from = '1720';
    if (q.arrival_year_from && !q.arrival_year_to) q.arrival_year_to = '1974';
    if (q.arrival_year_to && !q.arrival_year_from) q.arrival_year_from = '1790';
    for (const [k, p] of [['state', 'arrival_location_us'], ['residence', 'residence_place'], ['ship', 'ship_name']]) {
      if (opts[k]) q[p] = String(opts[k]).trim();
    }
    for (const [field, v] of Object.entries(opts.filters ?? {})) {
      if (!/^[\w()]+$/.test(field)) throw new Error('filters take facet fields from facets(), such as birthplace: ' + field);
      q['facets[' + field + '][]'] = [].concat(v).map(String);
    }
    return q;
  };

  A.ei = {
    async search(opts = {}) {
      const page = Math.max(1, Number(opts.page ?? 1));
      const count = Math.min(100, Math.max(1, Number(opts.count ?? 20)));
      const d = await ajax(query(opts, page, count));
      const e = failed(d);
      if (e) return e;
      const list = d.data.results || d.data.passengers || [];
      return { total: Number(d.data.total ?? 0), page, hits: list.map(hitOf) };
    },
    async facets(opts = {}) {
      const d = await ajax(query(opts, 1, 1));
      const e = failed(d);
      if (e) return e;
      // Two shapes: { label, value, count }, and the collection list's { displayName, params, count, facets: [...] },
      // a type of record with its collections under it. Flattened; a collection names its type as group.
      const flat = (list, group) => (list ?? []).flatMap(v => {
        const label = v.label ?? v.displayName ?? '';
        const one = { label, value: v.value ?? v.query ?? v.params ?? '', count: Number(v.count ?? 0), ...(group ? { group } : {}) };
        return [one, ...flat(v.facets, label)];
      }).filter(v => v.count > 0);
      return (d.data.facets ?? []).map(f => ({ field: f.field, name: f.name ?? '', values: flat(f.values) }));
    },
    async passenger(v) {
      const id = idOf(v);
      const d = await ajax({ action: 'passenger_details_page', passenger_id: id });
      if (d?.data?.response_code === 404 || d?.data?.response_code === 400) return 'passenger ' + id + ' not found';
      const e = failed(d);
      if (e) return e;
      const p = d.data.data ?? {};
      const known = {
        name: 'full_name', given: 'given_name', surname: 'surname', sex: 'sex', age: 'age', born: 'birth_year',
        arrived: 'arrival_date', location: 'arrival_location', residence: 'residence_place', nationality: 'nationality',
        marital: 'marital_status', ship: 'ship_name', departure: 'departure_port', line: 'line_number', frame: 'frame',
        imageRef: 'image_reference', collection: 'arrival_collection',
      };
      const out = { id };
      for (const [k, f] of Object.entries(known)) out[k] = String(p[f] ?? '').trim();
      const used = new Set([...Object.values(known), 'id', 'passenger_id', 'image_ark_url', 'formatted_arrival_date', 'certificate_arrival_date', 'film_number']);
      out.image = p.image_ark_url ? imageOf(p.image_ark_url) : null;
      out.record = FS + '1:1:' + id;
      out.link = link(id);
      out.other = Object.fromEntries(Object.entries(p).filter(([k, x]) => !used.has(k) && String(x ?? '').trim()));
      return out;
    },
    async page(image) {
      const img = imageOf(image);
      const t = await ajax({ action: 'get_arrival_records_text_version', records_ark_url: 'https://www.familysearch.org/platform/records/images/' + img + '/records' }, { html: true });
      if (/^HTTP \d+/.test(t)) return t;
      const doc = new DOMParser().parseFromString(t, 'text/html');
      return [...doc.querySelectorAll('tbody tr')].map(tr => {
        const a = tr.querySelector('a[href]');
        const cell = c => tr.querySelector(c)?.textContent.replace(/\s+/g, ' ').trim() ?? '';
        const id = /[?&]id=([A-Z0-9-]+)/i.exec(a?.getAttribute('href') ?? '')?.[1] ?? null;
        return { id, name: cell('.passenger-name'), arrived: cell('.arrival-year'), residence: cell('.residence-place') };
      });
    },
    async images(image, opts = {}) {
      const img = imageOf(image);
      const fetch7 = async offset => {
        const d = await ajax({ action: 'get_passenger_images', passenger_data: FS + img, ...(offset == null ? { initial_load: true } : { offset }) });
        const e = failed(d);
        if (e) return e;
        keep(d.data.images);
        return {
          total: Number(d.data.total_results ?? 0),
          images: (d.data.images ?? []).map(x => ({ n: Number(x.image_number), image: imageOf(x.arkUrl) })),
        };
      };
      if (opts.from == null && opts.to == null) return fetch7(null);
      const from = Math.max(1, Number(opts.from ?? 1));
      const to = Number(opts.to ?? from + 6);
      if (!(to >= from)) throw new Error('to must be at least from');
      const got = new Map();
      let total = 0;
      for (let n = from; n <= to;) {
        if (got.size) await sleep(1000);
        // The site returns the 7 images centred on offset + 1.
        const r = await fetch7(n - 1 + 3);
        if (typeof r === 'string') return r;
        total = r.total;
        for (const x of r.images) if (x.n >= from && x.n <= to) got.set(x.n, x);
        const last = Math.max(0, ...r.images.map(x => x.n));
        if (last < n || (total && last >= total)) break;
        n = last + 1;
      }
      return { total, images: [...got.values()].sort((a, b) => a.n - b.n) };
    },
    tasks(prefix, images, { full = true } = {}) {
      return images.map(x => async () => {
        const file = prefix + '-' + x.n + '.jpg';
        const img = imageOf(x.image);
        try {
          if (full) {
            if (!fsKey) {
              const d = await ajax({ action: 'get_passenger_images', passenger_data: FS + img, initial_load: true });
              if (typeof d === 'string' && /^HTTP 429/.test(d)) return file + ':429';
              if (d?.success) keep(d.data.images);
              await sleep(1000);
            }
            if (fsKey) {
              const r = await A.fetchT(DAS + img + '/dist.jpg?access_token=' + encodeURIComponent(fsKey));
              if (r.status === 429) return file + ':429';
              if (r.ok && /^image\//.test(r.headers.get('content-type') || '')) {
                A.save(file, await r.blob());
                return file + ':ok';
              }
              // Key expired or refused: forget it and fall back to the site's own image.
              fsKey = null;
            }
          }
          const d = await ajax({ action: 'get_full_image_url', ark_url: FS + img });
          if (typeof d === 'string') return file + ':' + (/^HTTP 429/.test(d) ? '429' : d);
          const url = d?.data?.full_image_url;
          if (!d.success || !url) return file + ':no image';
          const r = await A.fetchT(url);
          const blob = await r.blob();
          if (!/^image\//.test(blob.type)) return file + ':not an image';
          A.save(file, blob);
          return file + ':ok';
        } catch (e) {
          return file + ':' + (e.name === 'AbortError' ? 'timeout' : e.name);
        }
      });
    },
  };
})();
return 'agentree ellisisland helpers ready';
