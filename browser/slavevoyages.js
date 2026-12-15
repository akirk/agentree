// agentree SlaveVoyages helpers (slavevoyages.org): named enslaved people, enslavers and voyages.
// People of African Origins (Africans freed from slave ships, with their African names) and the
// intra-American records (mostly US coastwise slave manifests, 1807-1860: each person shipped, often
// with age, height and the shipper). Paste browser/page.js first, then this file, each as ONE evaluate
// call, in a tab on www.slavevoyages.org (any page). No sign-in needed. It calls the site's own API with
// the token the site gives every visitor's page.
//
// window.agentree.sv:
//   people(name, opts)     search named enslaved people: { total, page, people: [...] }
//                          opts: { dataset: 'african' | 'us', gender: 'male' | 'female', years: [from, to]
//                          (year of arrival), page, size (max 50, default 20) }
//   person(id)             one person in full, with the voyage, enslavers and sources
//   enslavers(name, opts)  search enslavers (captains, owners, shippers): { total, page, enslavers: [...] }
//                          opts: { page, size }
//   enslaver(id, opts)     one enslaver in full: every voyage, the sources, and named people 100 at a time
//                          (opts: { from, count }; peopleCount says how many there are)
//   voyage(id)             one voyage: ship, dates, places, enslavers, every named person on it, sources,
//                          and its page link (people and enslavers have no page of their own)
// Each call is one request. Pause about a second between calls. An HTTP error comes back as a string
// ('HTTP 429 ...'): on a 429 stop and wait 30 minutes.
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const DATASETS = { african: 0, us: 1 };
  const DATASET_NAMES = ['African Origins (trans-Atlantic)', 'Intra-American (mostly US coastwise manifests)'];
  const GENDERS = { male: 1, female: 2 };
  const MAX = 50;
  const ent = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
  const text = h => String(h ?? '').replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ent[e])
    .replace(/\s+/g, ' ').trim();
  const token = () => window.__VOYAGES_RUNTIME_CONFIG__?.apiAuthToken;

  const post = async (path, body) => {
    const t = token();
    if (!t) return 'no API token on this page: open a page on www.slavevoyages.org, re-paste page.js and this file';
    const r = await A.fetchT(path, { method: 'POST', headers: { Authorization: t, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 429) return 'HTTP 429 (too many requests): stop and wait 30 minutes';
    if (!r.ok) return 'HTTP ' + r.status;
    return r.json();
  };
  const paging = (opts = {}) => {
    const size = Math.min(Number(opts.size ?? 20), MAX);
    const page = Number(opts.page ?? 1);
    if (!(size >= 1) || !(page >= 1)) throw new Error('page and size take numbers from 1');
    return { page, page_size: size };
  };
  const byId = id => {
    const n = Number(String(id).replace(/^#/, ''));
    if (!Number.isInteger(n) || n < 1) throw new Error('not an id: ' + id);
    return [{ varName: 'id', searchTerm: [n], op: 'in' }];
  };
  const source = s => ({
    title: text(s.title) || s.short_ref?.name || '',
    ref: s.short_ref?.name || '',
    bib: text(s.bib),
    notes: text(String(s.notes ?? '').replace(/\\/g, ' ')),
    link: s.item_url || s.zotero_url || '',
  });
  const sources = list => (list ?? []).map(source).filter(s => s.title || s.bib);

  const personOf = (p, full) => {
    const v = p.voyages ?? {};
    const out = {
      id: p.id,
      name: p.documented_name || '',
      modernName: p.modern_name || '',
      gender: p.gender || '',
      age: p.age ?? null,
      heightInches: p.height ?? null,
      skinColor: p.skin_color || '',
      dataset: DATASET_NAMES[p.dataset] ?? String(p.dataset ?? ''),
      voyage: v.voyage_id ? { id: v.voyage_id, ship: v.ship_name || '', from: v.embarkation || '', to: v.disembarkation || '', year: v.year ?? null, outcome: v.outcomes?.particular_outcome || '' } : null,
      fate: p.captive_fate?.name || '',
      status: p.captive_status?.name || '',
      laterPlace: p.post_disembark_location?.name || '',
      languageGroup: p.language_group?.name || '',
      enslavers: (p.enslavers ?? []).map(e => ({ id: e.id, name: e.name_and_role })),
    };
    if (full) return { ...out, notes: text(p.notes), sources: sources(p.sources) };
    return { ...out, sources: sources(p.sources).map(s => s.title) };
  };

  // full: { from, count } picks which named people to list (a ship captain can have thousands).
  const enslaverOf = (e, full) => {
    const people = (e.named_enslaved_people ?? []).map(p => ({ id: p.id, name: p.documented_name }));
    const out = {
      id: e.id,
      names: e.names ?? [],
      birth: e.birth || '',
      death: e.death || '',
      place: e.principal_location?.name || '',
      voyages: e.voyages ?? [],
      peopleCount: people.length,
    };
    if (!full) return { ...out, people: people.slice(0, 5) };
    const from = Math.max(1, Number(full.from ?? 1));
    const count = Math.max(1, Number(full.count ?? 100));
    return { ...out, peopleShown: people.length ? `${from}-${Math.min(from + count - 1, people.length)}` : 'none', people: people.slice(from - 1, from - 1 + count), sources: sources(e.sources) };
  };

  // "9,1,1835" (month, day, year) -> "1835-09-01"; "1835" stays.
  const date = d => {
    const s = d?.date_str || (d?.year ? String(d.year) : '');
    const m = /^(\d{1,2})?,(\d{1,2})?,(\d{4})$/.exec(s);
    if (!m) return s;
    return [m[3], m[1]?.padStart(2, '0'), m[1] && m[2]?.padStart(2, '0')].filter(Boolean).join('-');
  };
  const voyageOf = v => {
    const it = v.voyage_itinerary ?? {};
    const name = x => x?.name || '';
    return {
      id: v.voyage_id,
      dataset: v.dataset_label || DATASET_NAMES[v.dataset] || '',
      ship: v.voyage_ship?.ship_name || '',
      rig: name(v.voyage_ship?.rig_of_vessel),
      departed: date(v.voyage_dates?.vessel_left_port_sparsedate) || date(v.voyage_dates?.date_departed_africa_sparsedate),
      landed: date(v.voyage_dates?.first_dis_of_slaves_sparsedate) || date(v.voyage_dates?.imp_arrival_at_port_of_dis_sparsedate),
      from: [it.first_place_slave_purchase, it.second_place_slave_purchase, it.third_place_slave_purchase].map(name).filter(Boolean),
      to: [it.first_landing_place, it.second_landing_place, it.third_landing_place].map(name).filter(Boolean),
      outcome: name(v.voyage_outcome?.particular_outcome),
      enslavers: (v.enslavers ?? []).map(e => ({ id: e.id, name: e.name_and_role })),
      people: (v.named_enslaved_people ?? []).map(p => ({ id: p.enslaved_id ?? p.id, name: p.documented_name })),
      comments: text(v.comments),
      sources: sources(v.sources),
      link: 'https://www.slavevoyages.org/voyage/' + v.voyage_id,
    };
  };

  A.sv = {
    async people(name, opts = {}) {
      const filter = [];
      if (name) filter.push({ varName: 'documented_name', searchTerm: String(name), op: 'icontains' });
      if (opts.dataset != null) {
        if (!(opts.dataset in DATASETS)) throw new Error('dataset takes african or us');
        filter.push({ varName: 'dataset', searchTerm: [DATASETS[opts.dataset]], op: 'in' });
      }
      if (opts.gender) {
        const g = GENDERS[String(opts.gender).toLowerCase()];
        if (!g) throw new Error('gender takes male or female');
        filter.push({ varName: 'gender', searchTerm: [g], op: 'in' });
      }
      if (opts.years) {
        const [a, b = a] = [opts.years].flat().map(Number);
        if (!(a > 1000 && b >= a)) throw new Error('years takes [from, to], like [1830, 1840]');
        filter.push({ varName: 'enslaved_relations__relation__voyage__voyage_dates__imp_arrival_at_port_of_dis_sparsedate__year', searchTerm: [a, b], op: 'btw' });
      }
      if (!filter.length) throw new Error('give a name, or at least one filter');
      const p = paging(opts);
      const j = await post('/api/past/enslaved/', { filter, ...p });
      if (typeof j === 'string') return j;
      return { total: j.count, page: p.page, people: (j.results ?? []).map(x => personOf(x, false)) };
    },
    async person(id) {
      const j = await post('/api/past/enslaved/', { filter: byId(id), page: 1, page_size: 1 });
      if (typeof j === 'string') return j;
      return j.results?.[0] ? personOf(j.results[0], true) : 'no person ' + id;
    },
    async enslavers(name, opts = {}) {
      if (!name) throw new Error('give a name');
      const p = paging(opts);
      const j = await post('/api/past/enslaver/', { filter: [{ varName: 'principal_alias', searchTerm: String(name), op: 'icontains' }], ...p });
      if (typeof j === 'string') return j;
      return { total: j.count, page: p.page, enslavers: (j.results ?? []).map(x => enslaverOf(x, false)) };
    },
    async enslaver(id, opts = {}) {
      const j = await post('/api/past/enslaver/', { filter: byId(id), page: 1, page_size: 1 });
      if (typeof j === 'string') return j;
      return j.results?.[0] ? enslaverOf(j.results[0], opts) : 'no enslaver ' + id;
    },
    async voyage(id) {
      const n = Number(String(id).replace(/^#/, ''));
      if (!Number.isInteger(n) || n < 1) throw new Error('not an id: ' + id);
      const j = await post('/api/voyage/', { filter: [{ varName: 'voyage_id', searchTerm: [n], op: 'in' }], page: 1, page_size: 1 });
      if (typeof j === 'string') return j;
      return j.results?.[0] ? voyageOf(j.results[0]) : 'no voyage ' + id;
    },
  };
})();
return 'agentree slavevoyages helpers ready';
