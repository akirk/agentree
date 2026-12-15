// Compares two GEDCOM files (two exports of the same tree, e.g. from Ancestry) and lists one person's
// citations. Used by tree.mjs diff, keep and sources. Docs: skills/research-method/tree.md.
// No Node imports, like gedcom.mjs.
import { parseGedcom } from './gedcom.mjs';
import { fold } from './names.mjs';

const get = (n, tag) => n.children.find(c => c.tag === tag);
const tidy = s => String(s ?? '').replace(/\//g, ' ').replace(/\s+/g, ' ').trim();
const nameOf = r => tidy(get(r, 'NAME')?.value) || 'Unknown';
const ev = (r, ...tags) => {
  const e = tags.map(t => get(r, t)).find(Boolean);
  return e ? [get(e, 'DATE')?.value, get(e, 'PLAC')?.value].map(tidy).filter(Boolean).join(' ') : '';
};

// Every TITL under an OBJE (media) anywhere in the file: the titles of attached images.
function mediaTitles(roots) {
  const out = new Set();
  const walk = (n, inObje) => {
    if (inObje && n.tag === 'TITL' && n.value.trim()) out.add(n.value.trim());
    for (const c of n.children) walk(c, inObje || n.tag === 'OBJE');
  };
  for (const r of roots) walk(r, r.tag === 'OBJE');
  return out;
}

// One summary per person, keyed by name + birth year (xrefs change between exports).
function summarize(text) {
  const roots = parseGedcom(text);
  const indis = new Map(roots.filter(r => r.tag === 'INDI' && r.xref).map(r => [r.xref, r]));
  const fams = new Map(roots.filter(r => r.tag === 'FAM' && r.xref).map(r => [r.xref, r]));
  const ref = (n, tag) => n.children.filter(c => c.tag === tag).map(c => c.value.trim());
  const people = new Map();
  let count = 0;
  for (const [x, r] of indis) {
    const parents = ref(r, 'FAMC').map(f => fams.get(f)).filter(Boolean)
      .map(f => ['HUSB', 'WIFE'].map(t => indis.get(get(f, t)?.value.trim())).filter(Boolean).map(nameOf).join(' & '))
      .filter(Boolean).join('; ');
    const spouses = ref(r, 'FAMS').map(f => fams.get(f)).filter(Boolean).map(f => {
      const other = ['HUSB', 'WIFE'].map(t => get(f, t)?.value.trim()).find(y => y && y !== x);
      if (!indis.has(other)) return '';
      const m = ev(f, 'MARR');
      return nameOf(indis.get(other)) + (m ? ` m. ${m}` : '');
    }).filter(Boolean).join('; ');
    const born = ev(r, 'BIRT', 'CHR', 'BAPM');
    const p = { name: nameOf(r), born, died: ev(r, 'DEAT', 'BURI'), parents, spouses, sources: ref(r, 'SOUR').length };
    const key = `${fold(p.name)}|${/\d{4}/.exec(born)?.[0] ?? ''}`;
    if (!people.has(key)) people.set(key, []);
    people.get(key).push(p);
    count++;
  }
  return { people, count, media: mediaTitles(roots) };
}

const FIELDS = { born: 'b.', died: 'd.', parents: 'parents', spouses: 'spouse' };

// What changed from OLD to NEW. Returns { oldCount, newCount, added, changed: [{ person, was }], removed, media }.
export function diffGedcom(oldText, newText) {
  const a = summarize(oldText), b = summarize(newText);
  const surnameFirst = p => { const w = p.name.split(' '); return `${w.at(-1)} ${p.name}`.toLowerCase(); };
  const byName = (x, y) => surnameFirst(x).localeCompare(surnameFirst(y));
  const added = [], removed = [], changed = [];
  for (const [k, list] of b.people) {
    if (!a.people.has(k)) { added.push(...list); continue; }
    const [o, n] = [a.people.get(k)[0], list[0]];
    const was = {};
    for (const f of Object.keys(FIELDS)) if (o[f] !== n[f]) was[f] = o[f];
    if (Object.keys(was).length) changed.push({ person: n, was });
  }
  for (const [k, list] of a.people) if (!b.people.has(k)) removed.push(...list);
  return {
    oldCount: a.count, newCount: b.count,
    added: added.sort(byName), changed: changed.sort((x, y) => byName(x.person, y.person)), removed: removed.sort(byName),
    media: [...b.media].filter(t => !a.media.has(t)).sort(),
  };
}

export function formatPersonLine(p) {
  return [p.name, ...Object.entries(FIELDS).map(([f, label]) => p[f] && `${label} ${p[f]}`), `sources: ${p.sources}`]
    .filter(Boolean).join(' | ');
}

export function formatDiff(d) {
  const out = [`${d.oldCount} people before, ${d.newCount} now`];
  const section = (title, lines, n = lines.length) => out.push('', `== ${title} (${n}) ==`, ...lines);
  section('New people', d.added.map(formatPersonLine));
  section('Changed (same name and birth year)', d.changed.flatMap(({ person, was }) =>
    [formatPersonLine(person), ...Object.entries(was).map(([f, v]) => `    ${FIELDS[f]} was: ${v || '(none)'}`)]), d.changed.length);
  section('Removed', d.removed.map(formatPersonLine));
  section('New attached images (titles)', d.media);
  return out.join('\n') + '\n';
}

// Each person whose name holds every word of `query` (case, accents and spelling noise ignored):
// their citations (source title, the event it's on, PAGE, Ancestry's _APID) and attached-image titles.
// Returns [{ name, cites: [{ event, title, page, apid }], media: [title] }].
export function personSources(text, query) {
  const roots = parseGedcom(text);
  const title = (tag) => new Map(roots.filter(r => r.tag === tag && r.xref).map(r => {
    const t = get(r, 'TITL') ?? get(get(r, 'FILE') ?? { children: [] }, 'TITL');
    return [r.xref, tidy(t?.value) || r.xref];
  }));
  const sources = title('SOUR'), objects = title('OBJE');
  const words = fold(query).split(' ').filter(Boolean);
  const out = [];
  for (const r of roots.filter(r => r.tag === 'INDI')) {
    const name = nameOf(r);
    const f = ` ${fold(name)} `;
    if (!words.length || !words.every(w => f.includes(w))) continue;
    const person = { name, cites: [], media: [] };
    const take = (n, event) => {
      for (const c of n.children) {
        if (c.tag === 'SOUR') {
          const v = c.value.trim();
          person.cites.push({
            event, title: sources.get(v) ?? tidy(v),
            ...(get(c, 'PAGE') ? { page: tidy(get(c, 'PAGE').value) } : {}),
            ...(get(c, '_APID') ? { apid: c.children.find(x => x.tag === '_APID').value.trim() } : {}),
          });
        } else if (c.tag === 'OBJE') {
          const v = c.value.trim();
          const t = objects.get(v) ?? tidy(get(c, 'TITL')?.value ?? get(get(c, 'FILE') ?? { children: [] }, 'TITL')?.value);
          if (t) person.media.push(t);
        } else if (n === r && c.children.length) take(c, c.tag);
      }
    };
    take(r, '');
    out.push(person);
  }
  return out;
}

export function formatSources(list) {
  return list.map(p => [`== ${p.name}`,
    ...p.cites.map(c => `  ${c.event || '-'}: ${c.title}${c.page ? ` | page ${c.page}` : ''}${c.apid ? ` | _APID ${c.apid}` : ''}`),
    ...p.media.map(t => `  image: ${t}`)].join('\n')).join('\n') + (list.length ? '\n' : '');
}
