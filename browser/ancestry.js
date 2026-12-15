// agentree Ancestry helpers. Paste browser/page.js first, then this file, each as ONE evaluate call,
// in a tab on www.ancestry.com where the user is signed in (records and images need a subscription).
// Everything is read from the site's own pages, the way the tab would load them.
//
// window.agentree.anc:
//   search(params, where)         search results: { total, hits: [{ collection, record, title, category, images, fields, photo? }] }
//                                 photo: { tree, media } on a photo or story from a member's tree (no record page; use photo())
//                                 params are Ancestry's own: { name: 'Given_Surname', birth: '1880', death, count (10-50), pg }
//                                 where: omitted (all), 'cat:34' (a category), or a collection id like 1121
//   record(collection, record)    one record page: { fields, tables, citation, images }
//   image(collection, imageId)    one image in the viewer: { id, n, count, next, prev, path, url }
//                                 (n is the image number within its browse path; url downloads the full image)
//   browse(collection, path)      the collection's browse list, one level below path: [{ name, image }]
//                                 path: [] for the top level, then the names chosen, e.g. ['State X', 'Town X', '1910']
//                                 image is the first image id under that name; at the last level names are image numbers
//   tasks(prefix, collection, imageId, count)
//                                 download tasks for `count` images from imageId on, saved as <prefix>-<n>.jpg
//   exportTasks(tree, name)       one task: Ancestry's own GEDCOM export of a tree the user owns, saved as <name>.zip
// Hints (save or ignore one only when the user asks):
//   trees()                       the user's trees: [{ id, name, owner }]
//   hintCounts(tree)              { all, record, photo, tree, story }
//   hints(tree, kind, opts)       one page of hints, grouped by person in the user's tree. kind: all, record, photo,
//                                 tree (other members' trees) or story. opts: { page, size (max 25), given, surname, skip }
//                                 skip: hint ids to leave out (bin/ledger.mjs hints); then returns { skipped, people }
//   allHints(tree, kind, opts)    every hint of a kind (pages at two sizes, merged): { total, listed, skipped, people }
//   saveHint(tree, person, hint, opts)
//                                 save one photo hint to the user's tree, or a record hint as a source only (no facts,
//                                 no relatives); checks the person's name first. opts: { dryRun }
//   saveTasks(tree, [{ person, hint }], opts)
//                                 saveHint tasks for agentree.start()
//   ignoreHint(tree, person, hint, opts)
//                                 ignore one photo or record hint that is about someone else. opts: { dryRun }
//   ignoreTasks(tree, [{ person, hint }], opts)
//                                 ignoreHint tasks for agentree.start()
//   photo(tree, media)            a hinted photo or document: details, who shared it, where from, full-size url
//   person(tree, person)          a person in another member's tree: facts, family, the sources they cite
//   photoTasks(prefix, [{ tree, media }], from)
//                                 download hinted photos as <prefix>-<from>.jpg, <prefix>-<from+1>.jpg ...
// Keep batches small (10 or so) with a pause: agentree.start(agentree.anc.tasks('nc1940aug', 1121, 'ID', 5), 5000).
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const ent = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", nbsp: ' ', ndash: '–', mdash: '—' };
  // Inline tags (bold search terms, <em> in citations) vanish; other tags become spaces.
  const text = h => String(h ?? '').replace(/<\/?(span|em|strong|b|i|a|abbr|sup|sub)\b[^>]*>/gi, '')
    .replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39|#x27|nbsp|ndash|mdash);/g, (_, e) => ent[e])
    .replace(/\s+/g, ' ').trim();
  // The JSON object assigned to window.__PRELOADED_STATE__ in a page, or null.
  const state = html => {
    const i = html.indexOf('window.__PRELOADED_STATE__');
    const j = i < 0 ? -1 : html.indexOf('{', i);
    if (j < 0) return null;
    let d = 0;
    for (let k = j; k < html.length; k++) {
      const c = html[k];
      if (c === '"') { for (k++; k < html.length && html[k] !== '"'; k++) if (html[k] === '\\') k++; }
      else if (c === '{') d++;
      else if (c === '}' && --d === 0) {
        try { return JSON.parse(html.slice(j, k + 1)); } catch { return null; }
      }
    }
    return null;
  };
  const page = async url => {
    const r = await A.fetchT(url);
    if (!r.ok) return 'HTTP ' + r.status;
    const html = await r.text();
    if (/\/account\/signin/.test(r.url || '')) return 'signed out: ask the user to sign in at ancestry.com in this tab';
    return html;
  };
  const sleep = ms => new Promise(res => setTimeout(res, ms));
  // p, or false if it takes longer than ms.
  const within = (p, ms) => Promise.race([p, sleep(ms).then(() => false)]);
  // Record the requests a frame's page starts from now on: [{ url, done }]. done is true when the request answered ok.
  const watch = win => {
    const sent = [];
    const fetch0 = win.fetch;
    if (fetch0) {
      win.fetch = function (input, init) {
        const p = fetch0.call(this, input, init);
        sent.push({ url: String(input?.url ?? input), done: p.then(r => !!r.ok, () => false) });
        return p;
      };
    }
    const X = win.XMLHttpRequest?.prototype;
    if (X) {
      const open = X.open;
      const send = X.send;
      X.open = function (method, url, ...rest) { this.agentreeUrl = String(url); return open.call(this, method, url, ...rest); };
      X.send = function (...args) {
        sent.push({ url: this.agentreeUrl || '', done: new Promise(res => this.addEventListener('loadend', () => res(this.status >= 200 && this.status < 300))) });
        return send.apply(this, args);
      };
    }
    return sent;
  };
  // Open a photo hint's review page in a hidden frame, find the Save or Ignore button and the person the page
  // names, and call act() only if that is exactly person.name. The frame stays until act() returns.
  const review = async (tree, person, hint, opts, verb, act) => {
    const id = String(hint.id);
    const Verb = verb === 'save' ? 'Save' : 'Ignore';
    if (hint.kind !== 'photo') return id + ':only photo and record hints can be ' + verb + 'd';
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-3000px;top:0;width:1000px;height:800px';
    document.body.appendChild(f);
    const loaded = ms => new Promise(res => {
      const t = setTimeout(() => res(false), ms);
      f.addEventListener('load', () => { clearTimeout(t); res(true); }, { once: true });
    });
    try {
      const first = loaded(30000);
      f.src = '/mediaui-viewer/tree/' + hint.tree + '/person/' + hint.person + '/media/' + encodeURIComponent(hint.media)
        + '?destTreeId=' + tree + '&destPersonId=' + person.id + '&hid=' + id + '&usePUBJs=true';
      if (!await first) return id + ':review page did not load';
      const label = verb === 'save' ? /^Save(Save to tree)?$/ : /^Ignore$/;
      let btn = null;
      let name = '';
      for (let i = 0; i < 40 && !(btn && name); i++) {
        await sleep(500);
        const d = f.contentDocument;
        if (!d?.body) continue;
        btn = [...d.querySelectorAll('button')].find(b => label.test(b.textContent.trim())) || null;
        name = /Save to (.+?) in your tree\?/.exec(d.body.innerText || '')?.[1]?.trim() || '';
      }
      if (!btn || !name) return id + ':no ' + Verb + ' button (already saved or ignored, or signed out?)';
      if (name !== person.name) return id + ':the page offers to save to ' + name + ', not ' + person.name;
      if (opts.dryRun) return id + (verb === 'save' ? ':would save to ' : ':would ignore for ') + name;
      return await act({ id, f, btn, loaded, sent: watch(f.contentWindow) });
    } finally {
      f.remove();
    }
  };
  // Why a record-hint save would add more than the source, or '' if it adds only the source. body is the
  // merge upload the site sends. Source only means: one node, the tree person; names and events only as
  // references to facts already on the tree (an AssertionId, no new date or place); gender as the tree has it
  // (treeGender: 'm', 'f' or ''); no relatives.
  const notSourceOnly = (body, tree, person, hint, treeGender) => {
    let j;
    try { j = JSON.parse(body); } catch { return 'upload is not JSON'; }
    const nodes = Object.values(j?.Nodes || {});
    if (nodes.length !== 1) return nodes.length + ' people in the upload';
    const n = nodes[0];
    if (n.EvidencePointers?.[0] !== person.id + ':1030:' + tree) return 'upload is for another person';
    if (String(n.HintId) !== String(hint.id)) return 'upload is for another hint';
    const extra = Object.keys(n).filter(k => !['EvidencePointers', 'HintId', 'HintType', 'Names', 'Events', 'Gender', 'Family', 'IsLiving'].includes(k));
    if (extra.length) return 'upload adds ' + extra.join(', ');
    if ((n.Names || []).some(x => !x.AssertionId)) return 'upload adds a name';
    const ref = x => x.AssertionId && Object.keys(x).every(k => ['AssertionId', 'CiteSource', 'Type'].includes(k));
    const ev = (n.Events || []).find(x => !ref(x));
    if (ev) return 'upload adds or changes ' + (ev.Type || 'an event');
    if (n.Gender != null && n.Gender !== treeGender) return 'upload sets gender ' + n.Gender;
    const fam = n.Family || {};
    const empty = u => !u.Husband && !u.Wife && !(u.Children || []).length;
    if (fam.Father || fam.Mother || (fam.Siblings || []).length || !(fam.FamilyUnits || []).every(empty)) return 'upload adds family';
    return '';
  };
  // Save one record hint as a source only: open its merge page in a hidden frame, check the tree person's name,
  // untick every fact and relative, and let the upload through only if notSourceOnly finds nothing.
  const saveRecord = async (tree, person, hint, opts) => {
    const id = String(hint.id);
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-3000px;top:0;width:1300px;height:1000px';
    document.body.appendChild(f);
    const loaded = ms => new Promise(res => {
      const t = setTimeout(() => res(false), ms);
      f.addEventListener('load', () => { clearTimeout(t); res(true); }, { once: true });
    });
    try {
      const first = loaded(30000);
      f.src = '/merge/tree/' + tree + '/person/' + person.id + '?sourceGid=' + hint.record + ':' + hint.collection
        + '&hid=' + id + '&usePUBJs=true';
      if (!await first) return id + ':merge page did not load';
      let btn = null;
      let name = '';
      for (let i = 0; i < 40 && !(btn && name); i++) {
        await sleep(500);
        const d = f.contentDocument;
        if (!d?.body) continue;
        btn = [...d.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save to tree') || null;
        // "Mario Rossi ( - 1949)\nin your tree: ...": the name, without the years.
        name = /([^\n]+)\n\s*in your tree:/.exec(d.body.innerText || '')?.[1]?.replace(/\s*\([^)]*\)\s*$/, '').trim() || '';
      }
      if (!btn || !name) return id + ':no Save to tree button (already saved or ignored, or signed out?)';
      if (name !== person.name) return id + ':the page offers to merge into ' + name + ', not ' + person.name;
      const d = f.contentDocument;
      const g = /in your tree:[^\n]*\n\s*Gender: (\w+)/.exec(d.body.innerText || '')?.[1] || '';
      const treeGender = { Male: 'm', Female: 'f' }[g] || '';
      for (const b of d.querySelectorAll('input[type=checkbox]')) if (b.checked && b.id !== 'compare-switch') b.click();
      await sleep(500);
      if ([...d.querySelectorAll('input[type=checkbox]')].some(b => b.checked && b.id !== 'compare-switch')) return id + ':could not untick every fact';
      // Hold the upload until it is checked, by fetch or XHR. A dry run or a failed check never sends it.
      const w = f.contentWindow;
      let upload = null;
      let confirmed = null;
      const held = (url, body) => {
        if (!/\/merge\/job\/upload/.test(url)) return false;
        upload = { why: notSourceOnly(String(body ?? ''), tree, person, hint, treeGender) };
        return !!(upload.why || opts.dryRun);
      };
      const fetch0 = w.fetch;
      w.fetch = function (input, init) {
        const url = String(input?.url ?? input);
        if (held(url, init?.body)) return Promise.reject(new Error('held by agentree'));
        const p = fetch0.call(this, input, init);
        if (/\/merge\/job\/post\/confirmation/.test(url)) confirmed = p.then(r => !!r.ok, () => false);
        return p;
      };
      const X = w.XMLHttpRequest?.prototype;
      if (X) {
        const open = X.open;
        const send = X.send;
        X.open = function (method, url, ...rest) { this.agentreeUrl = String(url); return open.call(this, method, url, ...rest); };
        X.send = function (body) {
          if (held(this.agentreeUrl || '', body)) { this.abort(); return; }
          if (/\/merge\/job\/post\/confirmation/.test(this.agentreeUrl || '')) {
            confirmed = new Promise(res => this.addEventListener('loadend', () => res(this.status >= 200 && this.status < 300)));
          }
          return send.call(this, body);
        };
      }
      btn.click();
      for (let i = 0; i < 20 && !upload; i++) await sleep(250);
      if (!upload) return id + ':no upload after Save to tree';
      if (upload.why) return id + ':not saved: ' + upload.why;
      if (opts.dryRun) return id + ':would save as a source for ' + name;
      for (let i = 0; i < 80 && !confirmed; i++) await sleep(250);
      const ok = confirmed ? await within(confirmed, 15000) : false;
      return id + (ok ? ':ok' : ':save not confirmed');
    } finally {
      f.remove();
    }
  };
  // Ignore one record hint: the same request the record page's "No" button sends.
  const ignoreRecord = async (tree, person, hint, opts) => {
    const id = String(hint.id);
    if (opts.dryRun) return id + ':would ignore for ' + person.name;
    const r = await A.fetchT('/hintsui-personhints/api/ignorehint?treeid=' + tree + '&personid=' + person.id + '&hintid=' + id,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (r.status === 429) return id + ':429';
    return id + (r.ok ? ':ok' : ':HTTP ' + r.status);
  };
  A.anc = {
    async search(params = {}, where) {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v != null && v !== '') q.set(k, String(v));
      const w = where == null ? '' : String(where);
      const path = w.startsWith('cat:') ? '/search/categories/' + w.slice(4) + '/' : w ? '/search/collections/' + w + '/' : '/search/';
      const html = await page(path + '?' + q);
      if (html.startsWith('HTTP') || html.startsWith('signed out')) return html;
      const res = state(html)?.results?.results;
      if (!res) return 'no results data on the page (site changed?)';
      return {
        total: res.hitCount ?? 0,
        hits: (res.items || []).map(i => {
          const h = {
            collection: String(i.collectionId), record: String(i.recordId), title: i.collectionTitle || i.title || '',
            category: i.primaryCategory || '', images: i.imageIds || [],
            fields: Object.fromEntries((i.fields || []).map(f => [f.label, text(f.text)]).filter(([k, v]) => v && v !== k)),
          };
          // A photo or story in a member's tree has no record page: read it with photo(tree, media).
          const m = /\/tree\/(\d+)\/person\/-?\d+\/media\/([^/?#]+)/.exec(i.recordUrl || '');
          if (m) h.photo = { tree: m[1], media: decodeURIComponent(m[2]) };
          return h;
        }),
      };
    },
    async record(collection, record) {
      const html = await page('/search/collections/' + collection + '/records/' + record);
      if (html === 'HTTP 404') return 'HTTP 404: no record page. A search hit with a photo field is a photo or story in a member\'s tree: use photo(tree, media)';
      if (html.startsWith('HTTP') || html.startsWith('signed out')) return html;
      const fields = {};
      for (const m of html.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)) {
        // A label can repeat (two "Residence" fields): keep both, the second as "Label (2)".
        let k = text(m[1]);
        if (!k) continue;
        for (let n = 2; k in fields; n++) k = text(m[1]) + ' (' + n + ')';
        fields[k] = text(m[2]);
      }
      const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map(t =>
        [...t[0].matchAll(/<tr[\s\S]*?<\/tr>/g)].map(r => [...r[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(c => text(c[1]))))
        .filter(rows => rows.length);
      const cite = /id="sourceCitation"[\s\S]*?class="[^"]*sourceText[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(html);
      const images = [...new Set([...html.matchAll(/"images":\[\{"id":"([^"]+)"/g), ...html.matchAll(/imageId: "([^"]+)"/g)].map(m => m[1]))];
      return { fields, tables, citation: cite ? text(cite[1]) : '', images };
    },
    async image(collection, imageId) {
      const html = await page('/imageviewer/collections/' + collection + '/images/' + encodeURIComponent(imageId));
      if (html.startsWith('HTTP') || html.startsWith('signed out')) return html;
      const v = state(html)?.viewer?.imageInfo;
      if (!v || v.error === true || v.error === 'true') return 'no image data on the page';
      if (!v.imageDownloadUrl) return 'no download for this image (no rights, or the collection forbids saving)';
      return {
        id: v.imageId, n: Number(v.imageNumber), count: Number(v.imageCount), next: v.nextImageId || null,
        prev: v.previousImageId || null, path: v.browsePath || [], url: v.imageDownloadUrl,
      };
    },
    // The collection's browse list (the drop-downs on its search page), one level at a time.
    // path: the choices so far, e.g. [] for the top level, ['State X', 'Town X'] for that town's years.
    // Each entry has the id of its first image; at the last level the names are image numbers.
    async browse(collection, path = []) {
      const p = path.map(v => encodeURIComponent(String(v))).join('|');
      const r = await A.fetchT('/api/browse-collection/' + collection + '/hierarchy?' + (p ? 'path=' + p + '&' : '') + 'getImageIds=true');
      if (!r.ok) return 'HTTP ' + r.status;
      if (/\/account\/signin/.test(r.url || '')) return 'signed out: ask the user to sign in at ancestry.com in this tab';
      let list;
      try { list = await r.json(); } catch { return 'no browse list (not JSON)'; }
      if (!Array.isArray(list)) return 'no browse list';
      return list.map(e => ({ name: String(e.value), image: e.imageId == null ? null : String(e.imageId) }));
    },
    // --- Hints. Save (accept) or ignore one only when the user asks. ---
    async trees() {
      const r = await A.fetchT('/api/person-picker/trees?rights=all');
      if (!r.ok) return 'HTTP ' + r.status;
      return ((await r.json()).AllTrees || []).map(t => ({ id: String(t.TreeId), name: t.Name || '', owner: !!t.IsOwner }));
    },
    async hintCounts(tree) {
      const r = await A.fetchT('/hints/api/tree/' + tree + '/summary');
      if (!r.ok) return 'HTTP ' + r.status;
      const s = await r.json();
      return { all: s.TotalPendingHintsCount, record: s.RecordHintsCount, photo: s.ImageHintsCount, tree: s.PersonHintsCount, story: s.StoryHintsCount };
    },
    // kind: all, record, photo, tree or story. opts: { page (from 1), size (up to 25), given, surname }.
    async hints(tree, kind = 'all', opts = {}) {
      const ep = { all: 'allhints', record: 'record', photo: 'photo', tree: 'mtree', story: 'story' }[kind];
      if (!ep) return 'kind must be all, record, photo, tree or story';
      const q = new URLSearchParams({
        pn: String(opts.page || 1), ps: String(Math.min(opts.size || 20, 25)),
        fn: opts.given || '', ln: opts.surname || '', sortType: 'recent',
      });
      const r = await A.fetchT('/hints/api/tree/' + tree + '/' + ep + '?' + q);
      if (!r.ok) return 'HTTP ' + r.status;
      const j = await r.json();
      if (j.error) return 'error: ' + j.error;
      const one = h => {
        const base = { id: String(h.Id), score: h.Score };
        if (h.Type === 4) {
          return {
            ...base, kind: 'record', collection: String(h.RecordDatabaseId), record: String(h.RecordId),
            image: h.RecordImageId || null, title: h.RecordDatabaseTitle || '',
            // How the record compares with the tree: name, events, family, each Same / Different / New.
            compare: [
              h.RecordFields?.Name && 'Name ' + h.RecordFields.Name.Status,
              ...(h.RecordFields?.Events || []).map(e => e.Type + ' ' + e.Status + (e.Record ? ': ' + [e.Record.Date, e.Record.Place].filter(Boolean).join(', ') : '')),
              ...Object.entries(h.RecordFields?.Family || {}).map(([k, f]) => k + ' ' + (f.Nodes || []).map(n => n.Status).join('/')),
            ].filter(Boolean),
          };
        }
        if (h.Type === 3) {
          return {
            ...base, kind: 'photo', tree: String(h.TargetTreeId), person: String(h.TargetPersonId), media: h.MediaId,
            title: h.MediaName || '', date: h.MediaEventDate || '', place: h.MediaPlace || '', category: h.MediaCategory || '',
          };
        }
        if (h.Type === 2) {
          return {
            ...base, kind: 'tree', tree: String(h.TreeInfo?.treeId), person: String(h.TreeInfo?.personId),
            name: h.personName || '', treeName: h.treeName || '',
          };
        }
        return { ...base, kind: 'other', type: h.Type };
      };
      // opts.skip: hint ids already in the ledger. They are dropped here so they never reach the agent.
      const skip = opts.skip ? new Set(opts.skip.map(String)) : null;
      let skipped = 0;
      const people = (j.groups || []).flatMap(g => g.persons || []).map(p => ({
        person: {
          id: String(p.Id), name: [p.FirstName, p.LastName].filter(Boolean).join(' '),
          birth: [p.BirthDate, p.BirthLocation].filter(Boolean).join(', '), death: [p.DeathDate, p.DeathLocation].filter(Boolean).join(', '),
        },
        hints: (p.hints || []).filter(h => !(skip && skip.has(String(h.Id)) && ++skipped)).map(one),
      }));
      return skip ? { skipped, people: people.filter(p => p.hints.length) } : people;
    },
    // Every hint of one kind that the list gives. The site's paging skips rows, and which ones depends on the
    // page size, so this reads every page at two sizes and merges them by hint id. Some rows may still never
    // come back: compare `listed` with `total` (the site's own count). opts: { given, surname, skip, pauseMs (default 3000) }.
    async allHints(tree, kind = 'all', opts = {}) {
      const counts = await A.anc.hintCounts(tree);
      if (typeof counts === 'string') return counts;
      const byPerson = new Map();
      const seen = new Set();
      for (const size of [25, 10]) {
        for (let page = 1; page <= 200; page++) {
          const r = await A.anc.hints(tree, kind, { page, size, given: opts.given, surname: opts.surname });
          if (typeof r === 'string') return r;
          if (!r.length) break;
          for (const p of r) {
            if (!byPerson.has(p.person.id)) byPerson.set(p.person.id, { person: p.person, hints: [] });
            for (const h of p.hints) if (!seen.has(h.id)) { seen.add(h.id); byPerson.get(p.person.id).hints.push(h); }
          }
          await new Promise(res => setTimeout(res, opts.pauseMs ?? 3000));
        }
      }
      const skip = new Set((opts.skip || []).map(String));
      let skipped = 0;
      const people = [...byPerson.values()]
        .map(p => ({ person: p.person, hints: p.hints.filter(h => !(skip.has(h.id) && ++skipped)) }))
        .filter(p => p.hints.length);
      return { total: counts[kind], listed: seen.size, skipped, people };
    },
    // Save one photo hint to the user's tree, only when the user asks for it. `person` and `hint` come from
    // hints() or allHints(). It opens the hint's review page in a hidden frame of this tab and clicks Save
    // only if the page offers to save to a person of exactly that name. opts.dryRun: check, don't click.
    saveHint(tree, person, hint, opts = {}) {
      if (hint.kind === 'record') return saveRecord(tree, person, hint, opts);
      return review(tree, person, hint, opts, 'save', async ({ id, f, btn, loaded, sent }) => {
        const n = sent.length;
        const done = loaded(20000);
        btn.click();
        if (!await done) return id + ':no answer after Save';
        // The page moves on once the save answers; still let any request it started finish before the frame goes.
        await within(Promise.all(sent.slice(n).map(r => r.done)), 5000);
        return /successSource=Hint/.test(f.contentWindow?.location?.href || '') ? id + ':ok' : id + ':unexpected page after Save';
      });
    },
    // Ignore one photo hint, only when the user asks and the record is clearly about someone else. Same checks
    // as saveHint, then clicks Ignore and waits for the site's IgnoreHint request before removing the frame.
    ignoreHint(tree, person, hint, opts = {}) {
      if (hint.kind === 'record') return ignoreRecord(tree, person, hint, opts);
      return review(tree, person, hint, opts, 'ignore', async ({ id, btn, sent }) => {
        const n = sent.length;
        btn.click();
        let req = null;
        for (let i = 0; i < 40 && !(req = sent.slice(n).find(r => /\/IgnoreHint\?/.test(r.url))); i++) await sleep(250);
        const ok = req ? await within(req.done, 15000) : false;
        if (!ok) await sleep(5000); // removing the frame early can lose the request
        return id + (ok ? ':ok' : ':ignore not confirmed');
      });
    },
    // Tasks for start(): save each [{ person, hint }] in turn. start() refuses a second batch while one runs.
    saveTasks(tree, list, opts = {}) {
      return list.map(({ person, hint }) => () => A.anc.saveHint(tree, person, hint, opts));
    },
    // Tasks for start(): ignore each [{ person, hint }] in turn.
    ignoreTasks(tree, list, opts = {}) {
      return list.map(({ person, hint }) => () => A.anc.ignoreHint(tree, person, hint, opts));
    },
    // A photo or document from someone else's tree (a photo hint): details and the full-size image address.
    async photo(tree, media) {
      const r = await A.fetchT('/api/media/viewer/v2/trees/' + tree + '/media?id=' + encodeURIComponent(media) + '&identifyFaces=disabled');
      if (!r.ok) return 'HTTP ' + r.status;
      const m = await r.json();
      return {
        title: m.title || '', date: m.date || '', place: m.location || '', description: m.description || '',
        category: [m.category, m.subcategory].filter(Boolean).join('/'), sharedBy: m.owner?.displayName || '',
        origin: m.originWebAddress || '', ext: m.ext || 'jpg',
        // A photo copied from another member's tree keeps its image under the original's id (ms_lookup_id).
        url: '/api/media/retrieval/v2/image/namespaces/' + (m.collectionId || 1093) + '/media/' + encodeURIComponent(m.ms_lookup_id || media) + '?client=trees-mediaservice&imageQuality=hq',
      };
    },
    // A person in someone else's tree (a member-tree hint): facts, family, and the sources they cite.
    async person(tree, person) {
      const html = await page('/family-tree/person/tree/' + tree + '/person/' + person + '/facts');
      if (html.startsWith('HTTP') || html.startsWith('signed out')) return html;
      const m = /<script[^>]*id="person-data"[^>]*>([\s\S]*?)<\/script>/.exec(html);
      let pr;
      try { pr = JSON.parse(m[1]).person.PersonResearch; } catch { return 'no person data on the page (private tree, or site changed?)'; }
      const str = v => (typeof v === 'string' ? text(v) : '');
      const kin = l => (l || []).flat().filter(Boolean).map(x => ({ name: x.FullName || '', life: text(x.LifeRange), id: String(x.Id) }));
      const f = pr.PersonFamily || {};
      return {
        name: pr.PersonFullName || '',
        facts: (pr.PersonFacts || []).map(x => ({
          what: str(x.TypeString) || str(x.Title), date: str(x.Date), place: str(x.Place), value: str(x.Value),
          sources: x.SourceCitationIDs || [],
        })),
        family: { fathers: kin(f.Fathers), mothers: kin(f.Mothers), spouses: kin(f.Spouses), children: kin(f.Children), siblings: kin(f.Siblings) },
        sources: [...(pr.PersonSources || []), ...(pr.UGCPersonSources || [])].map(s => ({
          citation: s.CitationId, title: s.Title || '', detail: text(s.Detail),
          collection: s.DatabaseId || null, record: s.RecordId || null, image: s.RecordImageId || null,
        })),
      };
    },
    // Download photos found through hints, saved as <prefix>-1.<ext>, -2 ... in list order: [{ tree, media }].
    photoTasks(prefix, list, from = 1) {
      return list.map((p, i) => async () => {
        const v = await A.anc.photo(p.tree, p.media);
        if (typeof v === 'string') return prefix + '-' + (from + i) + ':' + v.replace(/^HTTP /, '');
        return A.get(prefix + '-' + (from + i) + '.' + v.ext, v.url);
      });
    },
    // Ancestry's own export (Tree settings > Export tree): start it, check every few seconds until it is
    // FINISHED, then save the file (a .zip holding one .ged) as <name>.zip. Only the tree's owner can export.
    // opts: { pollMs (default 5000), maxPolls (default 180, 15 minutes) }.
    exportTasks(tree, name = 'ancestry-tree-' + tree, opts = {}) {
      const base = '/api/treesui-list/trees/' + tree + '/export';
      const status = async url => {
        const r = await A.fetchT(url);
        if (!r.ok) return 'HTTP ' + r.status;
        return r.json();
      };
      return [async () => {
        const first = await status(base + '?start=true');
        if (typeof first === 'string') return name + ':' + first.replace(/^HTTP /, '');
        for (let i = 0; i < (opts.maxPolls ?? 180); i++) {
          await sleep(opts.pollMs ?? 5000);
          const s = await status(base);
          if (typeof s === 'string') return name + ':' + s.replace(/^HTTP /, '');
          if (s.id !== first.id) return name + ':another export started meanwhile';
          if (s.status === 'FINISHED') {
            // The address the export page's own Download button uses.
            return A.get(name + '.zip', '/api/media/retrieval/v2/stream/namespaces/61515/media/' + s.id
              + '.ged?Client=Ancestry.Trees&filename=' + encodeURIComponent(name));
          }
          if (!['WAITING', 'RUNNING'].includes(s.status)) return name + ':export ' + String(s.status).toLowerCase();
        }
        return name + ':export not finished; try again later';
      }];
    },
    // Tasks run one after another, so each one starts from the image the previous one found next.
    tasks(prefix, collection, imageId, count = 1) {
      let id = imageId;
      const out = [];
      for (let i = 0; i < count; i++) {
        out.push(async () => {
          if (!id) return prefix + '-?:end of the set';
          const v = await A.anc.image(collection, id);
          if (typeof v === 'string') { id = null; return prefix + '-?:' + v.replace(/^HTTP /, ''); }
          id = v.next;
          return A.get(prefix + '-' + v.n + '.jpg', v.url);
        });
      }
      return out;
    },
  };
})();
return 'agentree ancestry helpers ready';
