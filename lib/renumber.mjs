// Renumber this branch's ledger lines that clash with lines already on the base branch (another
// session landed the same new ids first). Rules: skills/research-method/ledger.md ("Parallel sessions").
//
// A line counts as the base's when its text is exactly as on the base branch; any other line is ours.
// When an id is used twice, the base's line keeps it and ours gets the next free id. The new ids are
// then swapped in, as whole words, on our lines only: in the ledger, the tree, the log and coverage.
// Nothing else in any file changes, so a file's layout stays as it was.

const ID = /^([A-Za-z]*)(\d+)$/;

// Lines of `text` that aren't on the base, as a list of booleans. Repeated lines count:
// a line the base has twice is the base's only for its first two copies. A trailing comma doesn't
// count: in JSON, the base's last item gains one when an item is added after it.
const key = l => l.replace(/,?\s*$/, '');
export function ownLines(text, baseText) {
  const left = new Map();
  for (const l of (baseText ?? '').split('\n')) left.set(key(l), (left.get(key(l)) ?? 0) + 1);
  return text.split('\n').map(l => {
    const n = left.get(key(l)) ?? 0;
    if (n > 0) { left.set(key(l), n - 1); return false; }
    return true;
  });
}

const idOf = line => {
  if (!line.trim()) return null;
  try { const e = JSON.parse(line); return typeof e?.id === 'string' ? e.id : null; } catch { return null; }
};

const parse = line => { try { return JSON.parse(line); } catch { return null; } };

// Ledger ids on the base whose line a merge dropped: the id is gone, or only a line with a
// different `source` (a different find) still has it. A line edited in place keeps its source.
export function lostIds(ledgerText, baseLedgerText) {
  const sources = new Map();
  for (const l of ledgerText.split('\n')) {
    const e = l.trim() ? parse(l) : null;
    if (typeof e?.id === 'string') sources.set(e.id, [...(sources.get(e.id) ?? []), e.source]);
  }
  const lost = [];
  for (const l of (baseLedgerText ?? '').split('\n')) {
    const e = l.trim() ? parse(l) : null;
    if (typeof e?.id !== 'string') continue;
    if (!(sources.get(e.id) ?? []).includes(e.source)) lost.push(e.id);
  }
  return lost;
}

// Returns { map: {old: new}, problems: [] }. `map` holds only our lines whose id clashes.
export function clashes(ledgerText, baseLedgerText) {
  const lines = ledgerText.split('\n');
  const own = ownLines(ledgerText, baseLedgerText);
  const baseIds = new Set((baseLedgerText ?? '').split('\n').map(idOf).filter(Boolean));
  const byId = new Map();
  lines.forEach((l, i) => {
    const id = idOf(l);
    if (id) byId.set(id, [...(byId.get(id) ?? []), i]);
  });
  const problems = [];
  const moving = [];
  for (const [id, at] of byId) {
    if (at.length < 2) continue;
    const ours = at.filter(i => own[i]);
    const theirs = at.filter(i => !own[i]);
    if (!baseIds.has(id) || theirs.length !== 1 || ours.length !== at.length - 1) {
      problems.push(`${id} is used ${at.length} times and it isn't clear which line is the base's. Fix it by hand.`);
      continue;
    }
    if (ours.length > 1) { problems.push(`${id} is used by more than one of this branch's lines. Fix it by hand.`); continue; }
    if (!ID.test(id)) { problems.push(`${id}: can't renumber an id that isn't letters then digits. Fix it by hand.`); continue; }
    moving.push({ id, line: ours[0] });
  }
  // Next free number per prefix, above every id in use on either side.
  const top = new Map();
  for (const id of [...byId.keys(), ...baseIds]) {
    const m = id.match(ID);
    if (m) top.set(m[1], Math.max(top.get(m[1]) ?? 0, Number(m[2])));
  }
  const map = {};
  for (const { id } of moving.sort((a, b) => a.line - b.line)) {
    const [, prefix, digits] = id.match(ID);
    const n = (top.get(prefix) ?? 0) + 1;
    top.set(prefix, n);
    map[id] = prefix + String(n).padStart(digits.length, '0');
  }
  return { map, problems };
}

// Swap old ids for new, as whole words, on our lines of `text` only. Returns { text, changed }.
export function swapIds(text, baseText, map) {
  const olds = Object.keys(map);
  if (!olds.length) return { text, changed: 0 };
  const re = new RegExp(`\\b(${olds.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'g');
  const own = ownLines(text, baseText);
  let changed = 0;
  const out = text.split('\n').map((l, i) => {
    if (!own[i]) return l;
    const next = l.replace(re, m => map[m]);
    if (next !== l) changed++;
    return next;
  });
  return { text: out.join('\n'), changed };
}
