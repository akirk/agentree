// What waits on the user after an unattended run, and what was built on a link found wrong.
// Fields: skills/research-method/ledger.md ("Unattended runs").

const oldestFirst = (a, b) => String(a.date_logged).localeCompare(String(b.date_logged)) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true });

// { reviews, judgements, readings }, each oldest first.
export function reviewQueue(entries) {
  return {
    reviews: entries.filter(e => e.review === 'pending').sort(oldestFirst),
    judgements: entries.filter(e => e.needs_user === 'judgement').sort(oldestFirst),
    readings: entries.filter(e => e.needs_user === 'reading').sort(oldestFirst),
  };
}

// Ledger ids that rest on ledger line `id`: lines cited by tree sources about the ancestors of the
// people `id`'s sources cite, logged on or after `id`. If `id` was wrong, these need another look.
export function builtOn(tree, entries, id) {
  const sources = tree.sources ?? [];
  const parentsOf = new Map();
  for (const f of tree.families ?? []) for (const c of f.children ?? []) parentsOf.set(c, f.partners ?? []);

  const start = new Set(sources.filter(s => (s.ledger ?? []).includes(id)).flatMap(s => (s.cites ?? []).map(c => c.person)));
  const ancestors = new Set();
  const todo = [...start];
  while (todo.length) {
    for (const p of parentsOf.get(todo.pop()) ?? []) if (!ancestors.has(p)) { ancestors.add(p); todo.push(p); }
  }

  const since = String(entries.find(e => e.id === id)?.date_logged ?? '');
  const dated = new Map(entries.map(e => [e.id, String(e.date_logged ?? '')]));
  const out = new Set();
  for (const s of sources) {
    if (!(s.cites ?? []).some(c => ancestors.has(c.person))) continue;
    for (const l of s.ledger ?? []) if (l !== id && dated.has(l) && dated.get(l) >= since) out.add(l);
  }
  return [...out].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
