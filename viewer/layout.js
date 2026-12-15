// The tree drawn from one person. It climbs one line of parents at a time: above each couple only one of
// the two has their parents drawn, and the other gets a button that moves the climb onto their side, so each
// generation stays one family wide. Brothers and sisters start shown for that person's own generation and
// their parents', and all the way up their surname line; further up, and for children off the line, a button
// shows them. Labels say how each parent on the line is related to the person the tree is from.
// No DOM: `measure(text, size, weight)` gives text widths (a canvas in the page, a guess in tests).

export const NC = { W: 132, H: 150, SP: 30, SIB: 40, FAM: 64, MY: 32 };
NC.ROW = NC.H + 140;   // one generation, top to top
NC.BUS = NC.H + 56;    // the level line to the children, from the parents' top
NC.LANE = 32;          // a second marriage's line and button go one lane lower

export function createLayout(M, { measure }) {
  const S = {
    base: null,              // who the tree is from
    chain: [],               // base, then one parent of each, up to the oldest
    climbPick: new Map(),    // which parent the climb takes from someone
    sibOpen: new Map(),      // a couple on the climb (by uid): their other children shown?
    kidsOpen: new Map(),     // anyone else (by uid): their children shown?
    openEverything: false,
    units: [], vis: [], placed: [], lineSet: new Set(),
    echoes: new Map(),       // person -> the spouse they're drawn beside; met among their parents' children, a dashed copy
    linked: new Set(),       // echoes on the same row as their real card: a dashed line to it instead
  };
  const pillW = t => measure(t, 11, 700) + 20;
  const sexOf = M.sexOf, shortName = M.shortName;

  // The climb: from the base up through the parent picked at each step, or by default the one whose own
  // parents are known, the father first.
  function defaultParent(n) {
    const ps = M.parentsOf(n), deep = ps.filter(x => M.parentsOf(x).length), pool = deep.length ? deep : ps;
    return pool.find(x => sexOf(x) === 'm') || pool[0];
  }
  function climb(from) {
    const out = from.slice();
    for (let i = 0; i < 200; i++) {
      const last = out[out.length - 1], ps = M.parentsOf(last);
      if (!ps.length) break;
      let nx = S.climbPick.get(last);
      if (!ps.includes(nx)) nx = defaultParent(last);
      if (out.includes(nx)) break;
      out.push(nx);
    }
    return out;
  }
  const baseSurname = () => M.surnameOf(S.base).toLowerCase();
  function sibsShown(p, ci) {
    if (S.sibOpen.has(p.uid)) return S.sibOpen.get(p.uid);
    const child = S.chain[ci - 1];
    return S.openEverything || ci <= 2 || (!!baseSurname() && M.surnameOf(child).toLowerCase() === baseSurname());
  }
  function kidsShown(p, ci) {
    return S.kidsOpen.has(p.uid) ? S.kidsOpen.get(p.uid) : S.openEverything || ci === 0 || M.parentsOf(p).includes(S.base);
  }

  // A unit is one person with their spouses beside them, and under each marriage the children shown.
  // `ci` is the person's place on the climb (0 is the base), or -1 off it.
  // Families, for colour: the tree starts as one family (0). Each time the climb turns onto the other
  // parent's side, that parent and everyone above them is the next family. seg(ci) is the chain person's.
  function seg(ci) {
    let s = 0;
    for (let i = 1; i <= ci; i++) if (S.chain[i] !== defaultParent(S.chain[i - 1])) s++;
    return s;
  }
  // Each card's family: a chain person's own; the parent the climb didn't take keeps the family below;
  // everyone else, the family of the unit they're drawn in.
  function buildUnit(p, row, ci, mine, useg) {
    const child = ci > 0 ? S.chain[ci - 1] : null;
    if (ci >= 0) useg = seg(ci);
    let fs = M.fams(p);
    const spouses = [...new Set(fs.map(f => f.spouse).filter(Boolean))];
    let cards;
    if (spouses.length === 1) cards = sexOf(p) === 'f' && sexOf(spouses[0]) !== 'f' ? [spouses[0], p] : [p, spouses[0]];
    else {
      // With two marriages or more, the spouse on the line stands on the right and the others on the left;
      // each marriage's children follow the same order.
      const line = child ? M.parentsOf(child) : [];
      const on = spouses.find(s => line.includes(s));
      if (on) {
        cards = [...spouses.filter(s => s !== on), p, on];
        fs = fs.slice().sort((a, c) => cards.indexOf(a.spouse) - cards.indexOf(c.spouse));
      } else cards = spouses.length ? [spouses[0], p, ...spouses.slice(1)] : [p];
    }
    const U = { p, row, ci, cards, fs, groups: [], ups: [], spSibs: [], seg: useg || 0, cardSeg: new Map() };
    cards.forEach(c => U.cardSeg.set(c, ci > 0 && c !== p && M.parentsOf(child).includes(c) ? seg(ci - 1) : U.seg));
    const open = ci > 0 ? sibsShown(p, ci) : kidsShown(p, ci);
    if (ci > 0) {
      S.lineSet.add(p);
      // Each parent on the line carries their relationship on their card.
      U.rel = new Map();
      cards.forEach(c => {
        if (!M.parentsOf(child).includes(c)) return;
        S.lineSet.add(c);
        U.rel.set(c, shortName(S.base) + '’s ' + kinTermUp(ci, sexOf(c)));
      });
    }
    if (ci === 0 || mine) cards.forEach(c => S.lineSet.add(c));
    fs.forEach(f => {
      if (!f.kids.length) return;
      const shown = open ? f.kids : f.kids.filter(k => k === child);
      const hidden = f.kids.filter(k => !shown.includes(k)), others = f.kids.filter(k => k !== child);
      const g = { f, key: (ci > 0 ? 's:' : 'k:') + p.uid, shown };
      // On the line, brothers and sisters open from a button on the side of the card; open, a label names them.
      if (ci > 0) {
        if (!hidden.length && others.length) g.label = shortName(child) + '’s' + (f.kids.includes(child) ? ' siblings' : ' half-siblings');
      } else if (others.length) {
        g.closed = hidden.length > 0;
        g.pill = shortName(p) + '’s' + (others.length === 1 ? ' child' : ' children') + (g.closed ? '  +' : '  −');
      }
      g.links = shown.filter(k => k !== child && S.linked.has(k));
      g.kids = row > 60 ? [] : shown.filter(k => !g.links.includes(k)).map(k => k !== child && S.echoes.has(k) ? echoUnit(k, row + 1, U.seg)
        : buildUnit(k, row + 1, k === child ? ci - 1 : -1, mine || ci === 0, U.seg));
      U.groups.push(g);
    });
    // The sibling button, on the side of the card of the child on the line.
    if (ci > 0) {
      const sibs = fs.flatMap(f => f.kids).filter(k => k !== child).length;
      const kc = U.groups.flatMap(g => g.kids).find(k => k.p === child);
      if (sibs && kc) kc.sib = { key: 's:' + p.uid, text: open ? '−' : '+' + sibs,
        title: (open ? 'Hide ' : 'Show ') + shortName(child) + '’s ' + sibs + (sibs === 1 ? ' brother or sister' : ' brothers and sisters') };
    }
    // The other parent on the climb, when their parents are known, gets a button to climb their side instead;
    // beside the base, it starts the tree from that spouse. That spouse also gets their own sibling button.
    const spSib = c => {
      let up = S.climbPick.get(c);
      if (!M.parentsOf(c).includes(up)) up = defaultParent(c);
      const n = M.fams(up).flatMap(f => f.kids).filter(k => k !== c).length;
      if (n) U.spSibs.push({ c, key: 'z:' + ci + ':' + c.uid, text: '+' + n,
        title: 'Show ' + shortName(c) + '’s ' + n + (n === 1 ? ' brother or sister' : ' brothers and sisters') });
    };
    cards.forEach(c => {
      if (c === p || !M.parentsOf(c).length) return;
      if (ci > 0 && M.parentsOf(child).includes(c)) { U.ups.push({ c, key: 'c:' + ci + ':' + c.uid }); spSib(c); }
      else if (ci === 0) { U.ups.push({ c, key: 'b:' + c.uid }); spSib(c); }
      // Anyone else's spouse whose parents are on the tree: the button opens their parents' children.
      else if (!S.linked.has(c)) U.ups.push({ c, key: 'o:' + c.uid });
    });
    return U;
  }
  const kinTermUp = (ci, sex) => {
    const g = ci <= 1 ? '' : ci === 2 ? 'grand' : ci === 3 ? 'great-grand' : ci === 4 ? 'great-great-grand' : ordinalNum(ci - 2) + '-great-grand';
    return g + (sex === 'f' ? 'mother' : sex === 'm' ? 'father' : 'parent');
  };
  const ordinalNum = i => i + ((i % 100 >= 11 && i % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[i % 10] || 'th'));
  // Someone drawn beside their spouse, met again among their own parents' children: a dashed card, with a
  // button back to the couple.
  function echoUnit(k, row, useg) {
    return { p: k, row, ci: -1, cards: [k], fs: [], groups: [], ups: [], spSibs: [], seg: useg, cardSeg: new Map([[k, useg]]), echo: { key: 'e:' + k.uid, text: 'Married to ' + shortName(S.echoes.get(k)) } };
  }

  // Each unit's children side by side, as close as their own families allow, and the unit centred over them.
  function measureUnit(U) {
    const SW = NC.W + NC.SP, pi = U.cards.indexOf(U.p);
    U.w = U.cards.length * SW - NC.SP;
    U.groups.forEach(g => {
      const si = g.f.spouse ? U.cards.indexOf(g.f.spouse) : -1;
      g.hasSp = si >= 0;
      g.ax = si < 0 ? pi * SW + NC.W / 2 : (si > pi ? si * SW : (si + 1) * SW) - NC.SP / 2;
    });
    let l0 = 0, r0 = U.w;
    const widen = (x, w) => { l0 = Math.min(l0, x - w / 2); r0 = Math.max(r0, x + w / 2); };
    // The sibling button goes on the side away from the spouse; with a spouse on each side, just above the
    // card. A spouse's own button goes on their far side.
    if (U.echo) widen(NC.W / 2, pillW(U.echo.text));
    if (U.sib) {
      const bw = pillW(U.sib.text) - 4, n = U.cards.length;
      if (pi > 0 && pi < n - 1) { U.sib.x = pi * SW + NC.W / 2; U.sib.y = -16; }
      else { U.sib.x = n > 1 && pi === 0 ? -6 - bw / 2 : pi * SW + NC.W + 6 + bw / 2; widen(U.sib.x, bw); }
    }
    U.spSibs.forEach(s => {
      const bw = pillW(s.text) - 4, i = U.cards.indexOf(s.c);
      s.x = i < pi ? i * SW - 6 - bw / 2 : i * SW + NC.W + 6 + bw / 2;
      widen(s.x, bw);
    });
    U.groups.forEach(g => { if (g.pill) widen(g.ax, pillW(g.pill)); if (g.label) widen(g.ax, pillW(g.label)); });
    const kids = U.groups.flatMap(g => g.kids.map(k => ({ k, g })));
    const acc = {};
    kids.forEach(({ k, g }, j) => {
      measureUnit(k);
      const gap = j && g !== kids[j - 1].g ? NC.FAM : NC.SIB;
      let off = 0;
      if (j) {
        off = -Infinity;
        for (const d in k.cont) if (d in acc) off = Math.max(off, acc[d] + gap - k.cont[d][0]);
        if (off === -Infinity) off = 0;
      }
      k.off = off;
      for (const d in k.cont) acc[d] = Math.max(d in acc ? acc[d] : -Infinity, k.cont[d][1] + off);
    });
    let uo = 0;
    const cont = {};
    if (kids.length) {
      const ds = kids.map(({ k }) => k.off + k.uo + k.cards.indexOf(k.p) * SW + NC.W / 2);
      const as = U.groups.filter(g => g.kids.length).map(g => g.ax);
      uo = (Math.min(...ds) + Math.max(...ds)) / 2 - (Math.min(...as) + Math.max(...as)) / 2;
      // On the line, the parent the climb takes by default stands straight above the child, so the trunk runs
      // straight up, even when the climb is turned onto the other side.
      const j = U.ci > 0 ? kids.findIndex(({ k }) => k.ci === U.ci - 1) : -1;
      if (j >= 0) {
        const a = U.cards.indexOf(defaultParent(S.chain[U.ci - 1]));
        uo = ds[j] - ((a >= 0 ? a : pi) * SW + NC.W / 2);
      }
      kids.forEach(({ k }) => {
        for (const d in k.cont) {
          const D = +d + 1, l = k.cont[d][0] + k.off, r = k.cont[d][1] + k.off;
          cont[D] = cont[D] ? [Math.min(cont[D][0], l), Math.max(cont[D][1], r)] : [l, r];
        }
      });
    }
    cont[0] = [uo + l0, uo + r0];
    const shift = -Math.min(...Object.values(cont).map(c => c[0]));
    for (const d in cont) { cont[d][0] += shift; cont[d][1] += shift; }
    U.uo = uo + shift;
    kids.forEach(({ k }) => k.off += shift);
    U.cont = cont;
  }
  function place(U, left) {
    U.x = left + U.uo;
    U.y = U.row * NC.ROW;
    S.units.push(U);
    U.cards.forEach((c, i) => S.vis.push({ n: c, x: U.x + i * (NC.W + NC.SP), y: U.y, rel: U.rel && U.rel.get(c), echo: !!U.echo, seg: U.cardSeg.get(c) }));
    U.groups.forEach(g => g.kids.forEach(k => place(k, left + k.off)));
  }
  function layoutPass() {
    S.lineSet = new Set();
    const top = buildUnit(S.chain[S.chain.length - 1], 0, S.chain.length - 1, false);
    measureUnit(top);
    S.vis = []; S.units = [];
    place(top, 0);
  }

  // Someone can turn up twice: beside their spouse, and among their own parents' children (cousins who
  // married, or a spouse whose parents are on the tree). One place is theirs, beside the spouse whose unit
  // comes first; the other becomes a dashed copy. If the copy is on the same row as the real card, the
  // parents' line runs to the real card instead.
  function findEchoes() {
    const owner = new Map(), asSpouse = new Map();
    S.units.forEach((U, i) => {
      if (U.echo) return;
      if (!owner.has(U.p)) owner.set(U.p, i);
      U.cards.forEach(c => { if (c !== U.p && !asSpouse.has(c)) asSpouse.set(c, { i, by: U.p }); });
    });
    let changed = false;
    asSpouse.forEach(({ i, by }, c) => {
      if (!owner.has(c) || S.echoes.has(c) || S.chain.includes(c)) return;
      // Both own a unit and each is the other's spouse card: the later unit gives way.
      if (owner.has(by) && asSpouse.get(by) && asSpouse.get(by).by === c && owner.get(c) < owner.get(by) && !S.chain.includes(by)) return;
      if (S.echoes.has(by)) return;
      S.echoes.set(c, by);
      changed = true;
    });
    return changed;
  }
  function build() {
    if (!S.base) S.base = M.people[0];
    S.chain = climb([S.base]);
    S.echoes = new Map();
    S.linked = new Set();
    layoutPass();
    for (let i = 0; i < 4 && findEchoes(); i++) layoutPass();
    const homeY = new Map();
    S.vis.forEach(v => { if (!v.echo) homeY.set(v.n, v.y); });
    S.vis.forEach(v => { if (v.echo && homeY.get(v.n) === v.y) S.linked.add(v.n); });
    if (S.linked.size) layoutPass();
    const first = new Map();
    // Where someone is drawn twice, their place beside their spouse is the one that counts.
    S.vis.forEach(v => { if (!first.has(v.n) || first.get(v.n).echo && !v.echo) first.set(v.n, v); });
    S.placed = [...first.keys()];
    S.at = first;
    return S;
  }

  // Ancestors of someone, the person first; including step through the chosen parents.
  function ancFull(n) { return M.ancestors(n); }
  function pathUp(from, to) {
    const prev = new Map([[from, null]]), q = [from];
    while (q.length && !prev.has(to)) { const x = q.shift(); M.parentsOf(x).forEach(p => { if (!prev.has(p)) { prev.set(p, x); q.push(p); } }); }
    if (!prev.has(to)) return null;
    const out = [];
    for (let x = to; x; x = prev.get(x)) out.unshift(x);
    return out;
  }
  // Turn the climb and open families so `n` is drawn: up from the base to the nearest shared ancestor,
  // then down to them. False when they share no ancestor with the base.
  function reveal(n) {
    const A = ancFull(S.base);
    let best = null;
    [n, ...M.spousesOf(n)].forEach(t => ancFull(t).forEach((d, x) => {
      if (A.has(x) && (!best || A.get(x) + d < best.d)) best = { d: A.get(x) + d, x, t };
    }));
    if (!best) return false;
    const up = pathUp(S.base, best.x);
    up.slice(0, -1).forEach((x, i) => S.climbPick.set(x, up[i + 1]));
    const down = pathUp(best.t, best.x).reverse();
    down.slice(0, -1).forEach((x, i) => {
      const ci = up.indexOf(x);
      if (ci > 0 && down[i + 1] === up[ci - 1]) return;
      if (ci > 0) S.sibOpen.set(x.uid, true); else S.kidsOpen.set(x.uid, true);
    });
    return true;
  }
  // Show `n` on the tree: reveal from the base, else from the base's spouse, else start the tree from them.
  function show(n) {
    build();
    if (S.vis.some(v => v.n === n && !v.echo)) return;
    if (!reveal(n)) {
      const b = S.base;
      const s = M.spousesOf(b).find(s => { S.base = s; if (reveal(n)) return true; S.base = b; return false; });
      if (!s) S.base = n;
    }
    build();
    if (!S.placed.includes(n)) { S.base = n; build(); }
  }

  // The buttons on the tree. Returns the person to hold still on screen, if any.
  //   s:<uid>      a couple's other children on the climb      k:<uid>   anyone else's children
  //   c:<i>:<uid>  climb the other parent's side from there    b:<uid>   start the tree from the base's spouse
  //   z:<i>:<uid>  climb a spouse's side with their brothers and sisters open
  //   o:<uid>      open this spouse's parents' children        e:<uid>   back to them beside their spouse
  function flip(key) {
    const [kind, a, b] = key.split(':');
    const node = uid => M.byUid.get(uid);
    if (kind === 's' || kind === 'k') {
      const n = node(a);
      if (!n) return null;
      const ci = S.chain.indexOf(n);
      if (kind === 's') S.sibOpen.set(n.uid, !sibsShown(n, ci)); else S.kidsOpen.set(n.uid, !kidsShown(n, ci));
      return { hold: kind === 's' && ci > 0 ? S.chain[ci - 1] : n };
    }
    if (kind === 'c') {
      const c = node(b), child = S.chain[+a - 1];
      if (c && child) S.climbPick.set(child, c);
      return { hold: c };
    }
    if (kind === 'b') { const c = node(a); if (c) S.base = c; return { hold: c }; }
    if (kind === 'z') {
      const c = node(b), ci = +a;
      if (!c) return null;
      if (ci > 0) S.climbPick.set(S.chain[ci - 1], c); else S.base = c;
      const up = climb([c])[1];
      if (up) S.sibOpen.set(up.uid, true);
      return { hold: c };
    }
    if (kind === 'o') {
      const c = node(a), par = c && M.parentsOf(c)[0];
      if (!par) return null;
      if (!S.placed.includes(par) && !reveal(par)) return null;
      build();
      const ci = S.chain.indexOf(par);
      (ci > 0 ? S.sibOpen : S.kidsOpen).set(par.uid, true);
      return { goTo: c, echo: true };
    }
    if (kind === 'e') return { goTo: node(a) };
    return null;
  }

  return { S, build, flip, reveal, show, climb, defaultParent, sibsShown, kidsShown, pillW, seg };
}

// The person to start from when none is given: the one with the most generations of ancestors above them,
// the youngest of those.
export function defaultBase(M) {
  let best = null, bestDepth = -1;
  for (const p of M.people) {
    const depth = Math.max(...M.ancestors(p).values());
    const y = M.yearOf(p.b) ?? -Infinity;
    if (depth > bestDepth || (depth === bestDepth && y > (M.yearOf(best.b) ?? -Infinity))) { best = p; bestDepth = depth; }
  }
  return best;
}
