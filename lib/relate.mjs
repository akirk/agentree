// How two people on the tree are related, and the line that joins them. For tree.mjs relate.
// Uses the viewer's model, so the kin words match the tree viewer.
import { buildModel, relationTo } from '../viewer/model.js';
import { fold } from './names.mjs';

// A person by id, or by name: every word given must be a word of the name (case and accents ignored).
// Returns { person } or { matches } (none, or more than one).
export function pickPerson(tree, q) {
  const people = tree.people || [];
  const byId = people.find(p => p.id === q);
  if (byId) return { person: byId };
  const words = fold(q).split(' ').filter(Boolean);
  const matches = people.filter(p => {
    const name = ` ${fold(String(p.name || '').replace(/[“”"()*]/g, ' '))} `;
    return words.length && words.every(w => name.includes(` ${w} `));
  });
  return matches.length === 1 ? { person: matches[0] } : { matches };
}

const label = n => `${n.name} (${n.id})`;

// The relationship of b to a, the shared ancestors, and the line from a to b.
// Returns { relation, shared, line } with strings; relation is null when the tree doesn't join them.
export function relate(tree, aId, bId) {
  const M = buildModel(tree);
  const a = M.byId.get(aId), b = M.byId.get(bId);
  const relation = relationTo(M, a, b);
  if (!relation) return { relation: null, shared: [], line: '' };

  // Up from x to the ancestor, one generation at a time, keeping to people who lead to it.
  const up = (x, anc, gens) => {
    const out = [x];
    for (let g = gens; g > 0; g--) {
      x = M.parentsOf(x).find(p => M.ancestors(p).get(anc) === g - 1);
      out.push(x);
    }
    return out;
  };
  const blood = (x, y, r) => {
    const anc = r.ancs[0];
    return [...up(x, anc, r.a), ...up(y, anc, r.b).reverse().slice(1)];
  };
  const join = (path, at) => path.map((n, i) => (i === 0 ? '' : i <= at ? ' → ' : ' ← ') + label(n)).join('');
  // The same order relationTo tries: blood, spouse, through b's spouse, through a's spouse.
  let line = '', ancs = [];
  const r = M.blood(a, b);
  if (r) { line = join(blood(a, b, r), r.a); ancs = r.ancs; }
  else if (M.spousesOf(a).includes(b)) line = `${label(a)} × ${label(b)}`;
  else {
    const s = M.spousesOf(b).find(s => M.blood(a, s));
    if (s) { const rs = M.blood(a, s); line = `${join(blood(a, s, rs), rs.a)} × ${label(b)}`; ancs = rs.ancs; }
    else {
      const s2 = M.spousesOf(a).find(s => M.blood(s, b));
      const rt = M.blood(s2, b);
      line = `${label(a)} × ${join(blood(s2, b, rt), rt.a)}`;
      ancs = rt.ancs;
    }
  }
  // A person is their own "shared ancestor" for a parent or child: say nothing then.
  const shared = ancs.filter(n => n !== a && n !== b).map(label);
  return { relation, shared, line };
}
