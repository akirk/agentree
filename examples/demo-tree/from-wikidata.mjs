// Builds the demo tree (the Roosevelts) from Wikidata, whose data is free to reuse (CC0).
// Usage, from the repo root: node examples/demo-tree/from-wikidata.mjs examples/demo-tree/tree.json
// Needs the network; not run by the tests.
// Ancestors of the seeds up to ALL generations; past that, only Roosevelt-surname people, up to DEEP.
// Children of the DOWN people. Only people who have died (or were born before 1880).
import { writeFileSync } from 'node:fs';

const SEEDS = ['Q8007', 'Q83396', 'Q33866'];           // FDR, Eleanor, Theodore
const ALL = 5, DEEP = 12;
const UA = { 'User-Agent': 'tree-demo-builder/0.1 (one-off script)', Accept: 'application/sparql-results+json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function sparql(q) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { headers: UA });
    if (r.status === 429) { await sleep(10000); continue; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return (await r.json()).results.bindings;
  }
  throw new Error('rate limited');
}
const qid = v => v && v.value.split('/').pop();
const people = new Map();
async function details(ids) {
  ids = ids.filter(x => !people.has(x));
  for (let i = 0; i < ids.length; i += 60) {
    const batch = ids.slice(i, i + 60);
    const rows = await sparql(`SELECT ?p ?pLabel ?sex ?b ?bp ?d ?dp ?bplLabel ?dplLabel ?f ?m ?c WHERE {
      VALUES ?p { ${batch.map(x => 'wd:' + x).join(' ')} }
      OPTIONAL { ?p wdt:P21 ?sex }
      OPTIONAL { ?p p:P569/psv:P569 [ wikibase:timeValue ?b; wikibase:timePrecision ?bp ] }
      OPTIONAL { ?p p:P570/psv:P570 [ wikibase:timeValue ?d; wikibase:timePrecision ?dp ] }
      OPTIONAL { ?p wdt:P19 ?bpl } OPTIONAL { ?p wdt:P20 ?dpl }
      OPTIONAL { ?p wdt:P22 ?f } OPTIONAL { ?p wdt:P25 ?m } OPTIONAL { ?p wdt:P40 ?c }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }`);
    for (const r of rows) {
      const id = qid(r.p);
      if (!people.has(id)) people.set(id, { q: id, name: r.pLabel.value, kids: new Set() });
      const n = people.get(id);
      if (r.sex) n.sex = qid(r.sex) === 'Q6581097' ? 'm' : qid(r.sex) === 'Q6581072' ? 'f' : 'u';
      if (r.b && !n.b) n.b = [r.b.value, +r.bp.value];
      if (r.d && !n.d) n.d = [r.d.value, +r.dp.value];
      if (r.bplLabel && !n.bpl) n.bpl = r.bplLabel.value;
      if (r.dplLabel && !n.dpl) n.dpl = r.dplLabel.value;
      if (r.f) n.f = qid(r.f);
      if (r.m) n.m = qid(r.m);
      if (r.c) n.kids.add(qid(r.c));
    }
    await sleep(1500);
  }
}

// Up.
const gen = new Map(SEEDS.map(s => [s, 0]));
let front = SEEDS.slice();
while (front.length) {
  await details(front);
  const next = [];
  for (const id of front) {
    const n = people.get(id), g = gen.get(id);
    if (!n) continue;
    for (const p of [n.f, n.m].filter(Boolean)) {
      if (gen.has(p)) continue;
      if (g + 1 <= ALL) { gen.set(p, g + 1); next.push(p); }
      else if (g + 1 <= DEEP) next.push(p); // decided after its name is known
    }
  }
  await details(next);
  front = next.filter(p => {
    if (gen.has(p)) return true;
    const n = people.get(p);
    if (!n || !/roosevelt|rosenvelt/i.test(n.name)) return false;
    const child = [...people.values()].find(c => (c.f === p || c.m === p) && gen.has(c.q));
    gen.set(p, gen.get(child.q) + 1);
    return true;
  });
}
// The other parent of anyone with one parent in: their spouse on the Roosevelt line, as a leaf.
const half = [...gen.keys()].map(id => people.get(id)).filter(n => n && [n.f, n.m].filter(Boolean).length === 2 && (gen.has(n.f) !== gen.has(n.m)));
const others = half.map(n => gen.has(n.f) ? n.m : n.f);
await details(others);
others.forEach(o => { const c = half.find(n => n.f === o || n.m === o); gen.set(o, gen.get(c.q) + 1); });
// Down: children of these.
const DOWN = ['Q8007', 'Q83396', 'Q33866'];
const fdr = people.get('Q8007'), el = people.get('Q83396'), tr = people.get('Q33866');
DOWN.push(fdr.f, el.f, el.m, tr.f);
const kids = [...new Set(DOWN.flatMap(id => [...(people.get(id)?.kids || [])]))];
await details(kids);
// Other parent of those kids (spouses), when missing.
await details([...new Set(kids.flatMap(k => [people.get(k)?.f, people.get(k)?.m]).filter(Boolean))]);
const keep = new Set([...gen.keys(), ...kids]);
kids.forEach(k => { const n = people.get(k); if (n) [n.f, n.m].forEach(p => p && people.has(p) && keep.add(p)); });

// Write.
const yr = t => { const m = /^([+-]?)(\d+)/.exec(t[0]); return +m[2] * (m[1] === '-' ? -1 : 1); };
// Dead: a death date, born before 1880, or an ancestor of the seeds (all born 1858-1884).
const dead = n => n.d || (n.b && yr(n.b) < 1880) || gen.get(n.q) >= 1;
const fmt = t => { if (!t) return null; const [v, p] = t; const m = /^\+?(\d{4})-(\d\d)-(\d\d)/.exec(v); if (!m) return null; return p >= 11 ? `${m[1]}-${m[2]}-${m[3]}` : p === 10 ? `${m[1]}-${m[2]}` : p === 9 ? m[1] : p === 8 ? m[1].slice(0, 3) + '?' : null; };
const bad = n => !n || /^Q\d+$/.test(n.name) || /^NN\b/.test(n.name) || !dead(n);
const ids = new Map(), used = new Set();
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const out = [];
for (const id of keep) {
  const n = people.get(id);
  if (bad(n)) continue;
  let s = slug(n.name) + (n.b ? '-' + yr(n.b) : '');
  while (used.has(s)) s += 'x';
  used.add(s); ids.set(id, s);
}
for (const [q, s] of ids) {
  const n = people.get(q), p = { id: s, name: n.name, sex: n.sex || 'u' };
  const b = fmt(n.b), d = fmt(n.d);
  if (b || n.bpl) p.birth = { ...(b ? { date: b } : {}), ...(n.bpl ? { place: n.bpl } : {}) };
  if (d || n.dpl) p.death = { ...(d ? { date: d } : {}), ...(n.dpl ? { place: n.dpl } : {}) };
  if (!d) p.living = false;
  out.push(p);
}
const fams = new Map();
for (const [q, s] of ids) {
  const n = people.get(q), ps = [n.f, n.m].filter(x => ids.has(x));
  if (!ps.length) continue;
  const key = ps.slice().sort().join('+');
  if (!fams.has(key)) fams.set(key, { id: 'fam-' + ps.map(x => ids.get(x)).join('--'), partners: ps.map(x => ids.get(x)), children: [] });
  fams.get(key).children.push(s);
}
const sources = [...ids].map(([q, s]) => ({ id: 'wikidata-' + q, title: 'Wikidata: ' + people.get(q).name, url: 'https://www.wikidata.org/wiki/' + q, cites: [{ person: s }] }));
const tree = { title: 'Roosevelt family (from Wikidata)', people: out, families: [...fams.values()], sources };
writeFileSync(process.argv[2], JSON.stringify(tree, null, 1));
console.log(out.length, 'people', fams.size, 'families', 'gens', Math.max(...gen.values()));
console.log('dropped', [...keep].filter(x => !ids.has(x)).map(x => people.get(x)?.name || x).join(', '));
