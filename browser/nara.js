// agentree National Archives helpers (catalog.archives.gov): search the catalog, read a record's
// description and image list, and download its images. Freedmen's Bureau field offices, USCT and other
// service records, Southern Claims, provost marshal files, slave manifests on microfilm. Paste
// browser/page.js first, then this file, each as ONE evaluate call, in a tab on catalog.archives.gov
// (any page). No sign-in needed. It calls the same addresses the catalog's own pages call.
//
// window.agentree.nara:
//   search(words, opts)    { total, page, hits: [{ naId, level, title, images, series, recordGroup, microfilm, link }] }
//                          opts: { online (default true: only records with images), level ('series' | 'fileUnit'
//                          | 'item'), within (an naId: only records inside that series or file unit),
//                          recordGroup (a number), years ([from, to]), page, size (10, 20, 50 or 100; default 20) }
//   record(naId)           one record: title, dates, scope note, where it sits (record group, series), microfilm,
//                          restrictions, image count, link and a citation
//   images(naId)           its image URLs in viewer order: index n-1 is image n (the viewer's ?objectPage=n)
//   tasks(prefix, urls, a, b)
//                          download tasks for images a..b, saved as <prefix>-<n>.jpg, for agentree.start
// One request per call; pause a couple of seconds between calls. The catalog answers an error page instead of
// data when it is busy or a page size isn't allowed: that comes back as a string. Wait a minute, then try once.
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const SIZES = [10, 20, 50, 100];
  const LEVELS = ['series', 'fileUnit', 'item'];
  const SITE = 'https://catalog.archives.gov';
  const BUSY = 'the catalog answered an error page, not data (busy, or a page size it does not allow): wait a minute, then try once';

  const get = async path => {
    const r = await A.fetchT(path, { headers: { 'Content-Type': 'application/json' } });
    if (r.status === 429) return 'HTTP 429 (too many requests): stop and wait 30 minutes';
    if (!r.ok) return 'HTTP ' + r.status;
    const t = await r.text();
    let j;
    try { j = JSON.parse(t); } catch { return BUSY; }
    if (j.statusCode && j.statusCode >= 400) return 'HTTP ' + j.statusCode;
    return j.body ?? j;
  };
  const naIdOf = id => {
    const m = /(?:^|\/id\/)(\d+)\/?(?:[?#].*)?$/.exec(String(id).trim());
    if (!m) throw new Error('not an naId or catalog link: ' + id);
    return m[1];
  };
  const year = d => d?.year ?? (d?.logicalDate ? Number(d.logicalDate.slice(0, 4)) : null);
  const span = (a, b) => {
    const x = year(a);
    const y = year(b);
    if (!x && !y) return '';
    return x && y && x !== y ? `${x}-${y}` : String(x || y);
  };
  // Ancestors from the top (record group) down to the nearest.
  const places = rec => [...(rec.ancestors ?? [])].sort((a, b) => b.distance - a.distance);
  const rgOf = rec => {
    const g = places(rec).find(a => a.levelOfDescription === 'recordGroup');
    return g ? `RG ${g.recordGroupNumber}: ${g.title}` : '';
  };
  const seriesOf = rec => places(rec).find(a => a.levelOfDescription === 'series')?.title ?? '';
  const microfilm = rec => (rec.microformPublications ?? []).map(m => ({ id: m.identifier, title: m.title, note: m.note ?? '' }));
  const link = id => `${SITE}/id/${id}`;

  A.nara = {
    async search(words, opts = {}) {
      const size = Number(opts.size ?? 20);
      if (!SIZES.includes(size)) throw new Error('size takes 10, 20, 50 or 100 (the catalog refuses other sizes)');
      const page = Number(opts.page ?? 1);
      if (!(page >= 1)) throw new Error('page takes a number from 1');
      const q = new URLSearchParams({ page: String(page), limit: String(size) });
      if (words) q.set('q', String(words));
      q.set('abbreviated', 'true');
      if (opts.online ?? true) q.set('availableOnline', 'true');
      if (opts.level) {
        if (!LEVELS.includes(opts.level)) throw new Error('level takes ' + LEVELS.join(', '));
        q.set('levelOfDescription', opts.level);
      }
      if (opts.within) q.set('ancestorNaId', naIdOf(opts.within));
      if (opts.recordGroup) q.set('recordGroupNumber', String(Number(opts.recordGroup)));
      if (opts.years) {
        const [a, b = a] = [opts.years].flat().map(Number);
        if (!(a > 1000 && b >= a)) throw new Error('years takes [from, to], like [1865, 1869]');
        q.set('startDate', String(a));
        q.set('endDate', String(b));
      }
      if (!words && !opts.within) throw new Error('give words to search for, or within');
      const j = await get('/proxy/records/search?' + q);
      if (typeof j === 'string') return j;
      return {
        total: j.hits?.total?.value ?? 0,
        page,
        hits: (j.hits?.hits ?? []).map(h => {
          const rec = h._source?.record ?? {};
          return {
            naId: rec.naId,
            level: rec.levelOfDescription ?? '',
            title: rec.title ?? '',
            images: h.fields?.totalDigitalObjects?.[0] ?? 0,
            series: seriesOf(rec),
            recordGroup: rgOf(rec),
            microfilm: microfilm(rec).map(m => m.id).join(', '),
            link: link(rec.naId),
          };
        }),
      };
    },
    async record(id) {
      const n = naIdOf(id);
      const j = await get('/proxy/v3/records/search?naId_is=' + n + '&allowLegacyOrgNames=true');
      if (typeof j === 'string') return j;
      const rec = j.hits?.hits?.[0]?._source?.record;
      if (!rec) return 'no record ' + n;
      const dates = span(rec.coverageStartDate ?? rec.inclusiveStartDate, rec.coverageEndDate ?? rec.inclusiveEndDate);
      const objs = rec.digitalObjects ?? [];
      const out = {
        naId: Number(rec.naId),
        level: rec.levelOfDescription ?? '',
        title: rec.title ?? '',
        dates,
        scope: String(rec.scopeAndContentNote ?? '').trim(),
        within: places(rec).map(a => ({ naId: a.naId, level: a.levelOfDescription, title: a.recordGroupNumber ? `RG ${a.recordGroupNumber}: ${a.title}` : a.title })),
        microfilm: microfilm(rec),
        access: rec.accessRestriction?.status ?? '',
        use: rec.useRestriction?.status ?? '',
        heldAt: rec.physicalOccurrences?.[0]?.referenceUnits?.[0]?.name ?? '',
        otherCopies: (rec.onlineResources ?? []).map(o => `${o.description}: ${o.url}`),
        images: objs.length,
        imageTypes: [...new Set(objs.map(o => o.objectType))],
        link: link(rec.naId),
      };
      const series = seriesOf(rec);
      const rg = rgOf(rec);
      out.citation = [`"${out.title}"${dates ? ', ' + dates : ''}`, series, rg, `National Archives Catalog, NAID ${out.naId}`, out.link].filter(Boolean).join('; ');
      return out;
    },
    async images(id) {
      const n = naIdOf(id);
      const j = await get('/proxy/v3/records/search?naId_is=' + n + '&allowLegacyOrgNames=true');
      if (typeof j === 'string') return j;
      const rec = j.hits?.hits?.[0]?._source?.record;
      if (!rec) return 'no record ' + n;
      return (rec.digitalObjects ?? []).map(o => o.objectUrl);
    },
    tasks(prefix, urls, a, b) {
      const out = [];
      for (let n = a; n <= b; n++) {
        const u = urls[n - 1];
        const ext = /\.(jpe?g|pdf|png|tiff?)$/i.exec(u ?? '')?.[1]?.toLowerCase().replace('jpeg', 'jpg') ?? 'jpg';
        const name = prefix + '-' + n + '.' + ext;
        out.push(async () => u ? A.get(name, u) : name + ':no such image');
      }
      return out;
    },
  };
})();
return 'agentree nara helpers ready';
