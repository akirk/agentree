// The page: draws the layout as SVG, pans and zooms, and shows a person's facts with the records behind
// them. Runs after model.js and layout.js, with DATA = { title, tree, ledger, crops, from }.

const SVGNS = 'http://www.w3.org/2000/svg';
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const $ = id => document.getElementById(id);
const stage = $('stage');
const ctx = document.createElement('canvas').getContext('2d');
const measure = (s, size, weight) => { ctx.font = (weight || 400) + ' ' + size + 'px ' + FONT; return ctx.measureText(String(s)).width; };
function wrap(str, size, weight, maxW, maxLines) {
  const words = String(str).split(/\s+/), out = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (measure(t, size, weight) <= maxW || !cur) cur = t; else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = out[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
  return out;
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function el(name, attrs, parent) {
  const e = document.createElementNS(SVGNS, name);
  for (const k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

const M = buildModel(DATA.tree, DATA.ledger);
const L = createLayout(M, { measure });
const S = L.S;
S.base = (DATA.from && M.byId.get(DATA.from)) || defaultBase(M);
let selected = null;
let view = { x: 0, y: 0, k: 1 };
let gRoot = null;

// Colours: the tree is one family colour. Each time the climb turns onto the other parent's side, that
// branch, from there up, is the next family's colour (see seg in layout.js).
const FAMILY = ['#2f6f9f', '#b0573a', '#3d8a5a', '#8a5aa8', '#b08a2a', '#2f8f8f', '#a8455f', '#5f6f2f'];
const segColor = s => FAMILY[(s || 0) % FAMILY.length];

const pillW = L.pillW;
// Each line is tagged with whose it is, so following a line lights it (see lightLine):
//   of: the uids it belongs to (any one lit lights it; with `all`, every one must be)
//   need: one of these must be lit too        or: lit when one of `of` and one of these are lit
function path(layer, d, stroke, tag, dashed) {
  const p = el('path', { d, stroke, 'stroke-width': 1.5, fill: 'none', 'stroke-opacity': .8, 'stroke-dasharray': dashed ? '6 4' : null }, layer);
  for (const k in tag || {}) p.dataset[k] = tag[k];
  return p;
}
function lineLabel(layer, x, y, text) {
  const w = pillW(text) - 8;
  el('rect', { x: x - w / 2, y: y - 9, width: w, height: 18, rx: 3, fill: 'var(--ground)' }, layer);
  el('text', { x, y: y + 4, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, fill: 'var(--ink-2)', 'font-family': FONT }, layer).textContent = text;
}
// A button fades with the card or cards it belongs to (owners).
function pill(layer, x, y, text, color, key, title, owners) {
  const w = pillW(text);
  const g = el('g', { class: 'tpill' + (owners.some(c => S.lineSet.has(c)) ? '' : ' aside'), transform: 'translate(' + x + ',' + y + ')', tabindex: '0', role: 'button' }, layer);
  g.dataset.tp = key;
  g.dataset.of = owners.map(c => c.uid).join(' ');
  if (title) el('title', {}, g).textContent = title;
  el('rect', { x: -w / 2, y: -10, width: w, height: 20, rx: 10, fill: 'var(--surface)', stroke: color, 'stroke-width': 1.3 }, g);
  el('text', { y: 3, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, fill: color, 'font-family': FONT }, g).textContent = text;
}
const dropX = k => k.x + k.cards.indexOf(k.p) * (NC.W + NC.SP) + NC.W / 2;
function drawUnit(U, gLinks, gTop) {
  const SW = NC.W + NC.SP, X = c => U.x + U.cards.indexOf(c) * SW, stroke = segColor(U.seg);
  // Marriage lines between the cards, at the height of the portrait.
  U.fs.forEach(f => {
    if (!f.spouse || U.cards.indexOf(f.spouse) < 0) return;
    const a = Math.min(X(U.p), X(f.spouse)) + NC.W, b = Math.max(X(U.p), X(f.spouse));
    path(gLinks, 'M' + a + ' ' + (U.y + NC.MY) + ' H' + b, stroke, { of: U.p.uid + ' ' + f.spouse.uid, all: '' }, f.fam.unmarried);
  });
  // Each marriage's line and button get their own lane, so two marriages' buttons never sit on each other.
  U.groups.forEach((g, lane) => {
    const ax = U.x + g.ax, top = U.y + (g.hasSp ? NC.MY : NC.H);
    const pars = [U.p, g.hasSp ? g.f.spouse : null].filter(Boolean).map(c => c.uid).join(' ');
    const pillY = U.y + (g.kids.length ? NC.BUS : NC.H + 30) + NC.LANE * lane;
    if (g.kids.length) {
      const kTop = U.y + NC.ROW, ds = g.kids.map(dropX), kids = g.kids.map(k => k.p.uid).join(' ');
      if (ds.length === 1 && Math.abs(ds[0] - ax) < 1) path(gLinks, 'M' + ax + ' ' + top + ' V' + kTop, stroke, { of: pars, all: '', or: kids });
      else {
        path(gLinks, 'M' + ax + ' ' + top + ' V' + pillY, stroke, { of: pars, all: '', or: kids });
        // The level line in pieces between drops, each belonging to the children beyond it, so following a
        // line lights only the way to them.
        const pts = [...new Set([ax, ...ds])].sort((a, b) => a - b);
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i], b = pts[i + 1];
          const beyond = g.kids.filter((k, m) => b <= ax ? ds[m] <= a : ds[m] >= b).map(k => k.p.uid).join(' ');
          path(gLinks, 'M' + a + ' ' + pillY + ' H' + b, stroke, { of: beyond, need: pars });
        }
        g.kids.forEach((k, i) => path(gLinks, 'M' + ds[i] + ' ' + pillY + ' V' + kTop, stroke, { of: k.p.uid, need: pars }));
      }
    } else if (g.pill) path(gLinks, 'M' + ax + ' ' + top + ' V' + (pillY - 10), stroke, { of: pars, all: '' });
    if (g.label && g.kids.length) lineLabel(gTop, ax, pillY, g.label);
    if (g.pill) pill(gTop, ax, pillY, g.pill, stroke, g.key, g.closed ? 'Show them' : 'Hide them', [U.p, g.hasSp ? g.f.spouse : null].filter(Boolean));
  });
  if (U.sib) pill(gTop, U.x + U.sib.x, U.y + (U.sib.y ?? NC.H / 2), U.sib.text, stroke, U.sib.key, U.sib.title, [U.p]);
  U.spSibs.forEach(s => pill(gTop, U.x + s.x, U.y + NC.H / 2, s.text, segColor(U.cardSeg.get(s.c)), s.key, s.title, [s.c]));
  if (U.echo) {
    const cx = U.x + NC.W / 2;
    path(gLinks, 'M' + cx + ' ' + (U.y + NC.H) + ' V' + (U.y + NC.H + 20), stroke, { of: U.p.uid });
    pill(gTop, cx, U.y + NC.H + 30, U.echo.text, stroke, U.echo.key, 'Go to ' + M.shortName(U.p) + ' beside their spouse', [U.p]);
  }
  U.ups.forEach(u => {
    const nm = '↑ ' + M.shortName(u.c) + '’s parents', t = pillW(nm) <= NC.W + 40 ? nm : '↑ Parents';
    const cx = X(u.c) + NC.W / 2;
    path(gLinks, 'M' + cx + ' ' + (U.y - 22) + ' V' + U.y, segColor(U.cardSeg.get(u.c)), { of: u.c.uid });
    pill(gTop, cx, U.y - 32, t, segColor(U.cardSeg.get(u.c)), u.key,
      u.key[0] === 'b' ? 'Start the tree from ' + M.shortName(u.c) : u.key[0] === 'o' ? 'Show ' + M.shortName(u.c) + '’s parents'
        : 'Show ' + M.shortName(u.c) + '’s parents instead', [u.c]);
  });
}
function initials(n) {
  const w = String(n.n).replace(/“[^”]*”/g, '').replace(/\([^)]*\)/g, '').replace(/\*/g, '').trim().split(/\s+/);
  const last = w.length > 1 ? w[w.length - 1].replace(/^[a-z]+'/, '') : '';
  return ((w[0] || '?')[0] + (last[0] || '')).toUpperCase();
}
function drawCard(v, parent) {
  const n = v.n, W = NC.W, H = NC.H, stroke = segColor(v.seg), on = S.lineSet.has(n);
  const grp = el('g', { class: 'card' + (on ? '' : ' aside'), transform: 'translate(' + v.x + ',' + v.y + ')', tabindex: '0', role: 'button' }, parent);
  grp.dataset.uid = n.uid;
  grp.dataset.color = stroke;
  if (v.echo) grp.dataset.echo = '';
  el('title', {}, grp).textContent = n.n + (lifeLine(n) ? ', ' + lifeLine(n) : '');
  el('rect', { x: 0, y: 0, width: W, height: H, rx: 3, fill: 'var(--card)', filter: 'url(#shadow)' }, grp);
  el('rect', { x: 0, y: 0, width: W, height: on ? 5 : 3, fill: stroke }, grp);
  el('rect', { class: 'edge', x: 0, y: 0, width: W, height: H, rx: 3, fill: 'none', stroke, 'stroke-opacity': v.echo ? 1 : .3,
    'stroke-width': v.echo ? 1.4 : 1, 'stroke-dasharray': v.echo ? '5 4' : null }, grp);
  el('circle', { cx: W / 2, cy: NC.MY, r: 20, fill: stroke, 'fill-opacity': .14, stroke, 'stroke-opacity': .35 }, grp);
  el('text', { x: W / 2, y: NC.MY + 5, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 700, fill: stroke, 'font-family': FONT }, grp).textContent = initials(n);
  const lines = wrap(n.n, 12.5, 650, W - 14, 3);
  let y = 70;
  lines.forEach(t => { el('text', { x: W / 2, y, 'text-anchor': 'middle', 'font-size': 12.5, 'font-weight': 650, fill: 'var(--ink)', 'font-family': FONT }, grp).textContent = t; y += 15; });
  el('text', { x: W / 2, y: y + 1, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--ink-2)', 'font-family': FONT }, grp).textContent = lifeLine(n);
  const relLines = v.rel ? wrap(v.rel, 10, 650, W - 8, 2) : [];
  relLines.forEach((t, i) => el('text', { x: W / 2, y: H - 9 - (relLines.length - 1 - i) * 12.5, 'text-anchor': 'middle', 'font-size': 10,
    'font-weight': 650, fill: stroke, 'font-family': FONT }, grp).textContent = t);
  // Birth order among their brothers and sisters, in the top right corner.
  const rk = M.rankOf(n);
  if (rk) el('text', { x: W - 7, y: 17, 'text-anchor': 'end', 'font-size': 9.5, 'font-weight': 600, fill: 'var(--ink-3)', 'font-family': FONT }, grp)
    .textContent = ordinal(rk.i) + ' of ' + rk.of;
  // How many records back them, in the top left corner.
  const recs = new Set(n.src.map(s => s.source)).size;
  if (recs) {
    const t = el('text', { x: 7, y: 17, 'font-size': 9.5, 'font-weight': 600, fill: 'var(--ink-3)', 'font-family': FONT }, grp);
    t.textContent = recs + (recs === 1 ? ' record' : ' records');
  }
  if (n === S.base) {
    const b = el('g', { transform: 'translate(' + (W / 2 - 18) + ',' + (H - 22) + ')' }, grp);
    el('rect', { width: 36, height: 16, rx: 8, fill: stroke }, b);
    el('text', { x: 18, y: 11.5, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: '#fff', 'font-family': FONT }, b).textContent = 'From';
  }
}
function draw() {
  L.build();
  stage.textContent = '';
  const defs = el('defs', {}, stage);
  const f = el('filter', { id: 'shadow', x: '-10%', y: '-10%', width: '120%', height: '130%' }, defs);
  el('feDropShadow', { dx: 0, dy: 1, stdDeviation: 1.5, 'flood-opacity': .12 }, f);
  gRoot = el('g', {}, stage);
  const gLinks = el('g', {}, gRoot), gCards = el('g', {}, gRoot), gTop = el('g', {}, gRoot);
  S.units.forEach(U => drawUnit(U, gLinks, gTop));
  // Parents to a child drawn beside their spouse on the same row: down, across just above the row, into the card.
  S.units.forEach(U => U.groups.forEach(g => (g.links || []).forEach(k => {
    const home = S.vis.find(w => w.n === k && !w.echo);
    if (!home) return;
    const ax = U.x + g.ax, top = U.y + (g.hasSp ? NC.MY : NC.H), y = home.y - 22, hx = home.x + NC.W / 2;
    const pars = [U.p, g.hasSp ? g.f.spouse : null].filter(Boolean).map(c => c.uid).join(' ');
    path(gLinks, 'M' + ax + ' ' + top + ' V' + y + ' H' + hx + ' V' + home.y, segColor(U.seg), { of: k.uid, need: pars }, true);
  })));
  S.vis.forEach(v => drawCard(v, gCards));
  applyView();
  highlight();
  lineCache.clear();
  litFrom = undefined;
  lightLine(null);
  $('from').textContent = S.base.n;
  if (selected && !S.placed.includes(selected)) closePanel();
  syncCentred();
}
function highlight() {
  stage.querySelectorAll('.card').forEach(g => {
    const on = selected && g.dataset.uid === selected.uid, rect = g.querySelector('rect.edge');
    rect.setAttribute('stroke', on ? 'var(--ink)' : g.dataset.color);
    rect.setAttribute('stroke-opacity', on || 'echo' in g.dataset ? 1 : .3);
    rect.setAttribute('stroke-width', on ? 2.6 : 'echo' in g.dataset ? 1.4 : 1);
  });
}

// Following a bloodline: hovering a card (or selecting one) lights that person's line, the ancestors they
// descend through with both parents at each step, and every descendant with their spouses, and fades
// everyone else. Someone who married in, with no parents on the tree, lights their spouse's ancestors too.
function lineOf(n) {
  const set = new Set([n]);
  const ups = M.parentsOf(n).length ? [n] : [n, ...M.spousesOf(n)];
  ups.forEach(x => M.ancestors(x).forEach((d, a) => set.add(a)));
  const seen = new Set();
  (function down(x) {
    if (seen.has(x)) return;
    seen.add(x);
    set.add(x);
    M.fams(x).forEach(f => { if (f.spouse) set.add(f.spouse); f.kids.forEach(down); });
  })(n);
  return set;
}
// Each person's line is worked out once per drawing.
const lineCache = new Map();
let litFrom;
function lightLine(n) {
  const from = n || selected;
  if (from === litFrom) return;
  litFrom = from;
  if (from && !lineCache.has(from)) lineCache.set(from, lineOf(from));
  const lit = from ? lineCache.get(from) : null;
  stage.classList.toggle('lining', !!lit);
  if (!gRoot) return;
  const uids = lit ? new Set([...lit].map(x => x.uid)) : null;
  gRoot.querySelectorAll('.card').forEach(g => g.classList.toggle('lit', !!uids && uids.has(g.dataset.uid)));
  gRoot.querySelectorAll('[data-of]').forEach(e => {
    const of = e.dataset.of.split(' '), has = u => uids.has(u);
    const ok = uids && ('all' in e.dataset ? of.every(has) : of.some(has)) && (!e.dataset.need || e.dataset.need.split(' ').some(has));
    const viaKids = uids && e.dataset.or && of.some(has) && e.dataset.or.split(' ').some(has);
    e.classList.toggle('lit', !!(ok || viaKids));
  });
}
stage.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse' || drag && drag.moved > 5) return;
  const card = e.target.closest('.card');
  lightLine(card ? M.byUid.get(card.dataset.uid) : null);
});
stage.addEventListener('pointerleave', () => lightLine(null));

// Pan and zoom, as on the family-tree site the viewer came from.
const K_MIN = .05, K_MAX = 2.2;
function applyView() { if (gRoot) gRoot.setAttribute('transform', 'translate(' + view.x + ',' + view.y + ') scale(' + view.k + ')'); }
const panelW = () => $('panel').hidden || innerWidth < 700 ? 0 : $('panel').offsetWidth;
const topH = () => document.querySelector('header').offsetHeight;
function centerOn(v, k) {
  const r = stage.getBoundingClientRect();
  view.k = k ?? Math.max(view.k, .62);
  view.x = (r.width - panelW()) / 2 - (v.x + NC.W / 2) * view.k;
  view.y = (innerWidth >= 700 ? topH() + (r.height - topH()) / 2 : r.height * .3) - (v.y + NC.H / 2) * view.k;
  applyView();
}
function frameAll() {
  const r = stage.getBoundingClientRect(), top = topH();
  const xs = S.vis.map(v => v.x), ys = S.vis.map(v => v.y);
  const x0 = Math.min(...xs) - 46, x1 = Math.max(...xs) + NC.W + 46, y0 = Math.min(...ys) - 60, y1 = Math.max(...ys) + NC.H + 60;
  view.k = Math.max(K_MIN, Math.min(1, (r.width - panelW()) / (x1 - x0), (r.height - top) / (y1 - y0)));
  // Too small to read: start on the person the tree is from.
  if (view.k < .45) return centerOn(S.at.get(S.base), .8);
  view.x = (r.width - panelW() - (x1 - x0) * view.k) / 2 - x0 * view.k;
  view.y = top + (r.height - top - (y1 - y0) * view.k) / 2 - y0 * view.k;
  applyView();
}
function zoomAt(mx, my, f) {
  const k = Math.min(K_MAX, Math.max(K_MIN, view.k * f));
  view.x = mx - (mx - view.x) * (k / view.k);
  view.y = my - (my - view.y) * (k / view.k);
  view.k = k;
  applyView();
}
function zoomBy(f) { const r = stage.getBoundingClientRect(); zoomAt((r.width - panelW()) / 2, topH() + (r.height - topH()) / 2, f); }

// Glide: run a move (a jump, Reset, the zoom buttons), then ease the view from where it was to where the
// move put it. The zoom eases evenly and the middle of the screen travels in a straight line. Touching or
// scrolling the tree stops it where it is.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let glideFrame = 0;
function stopGlide() { cancelAnimationFrame(glideFrame); glideFrame = 0; }
function glide(move) {
  stopGlide();
  const from = { ...view };
  move();
  const to = { ...view };
  if (calm.matches || (from.x === to.x && from.y === to.y && from.k === to.k)) return;
  const r = stage.getBoundingClientRect(), mx = r.width / 2, my = r.height / 2;
  const c0 = { x: (mx - from.x) / from.k, y: (my - from.y) / from.k }, c1 = { x: (mx - to.x) / to.k, y: (my - to.y) / to.k };
  const t0 = performance.now(), dur = 450;
  const step = now => {
    const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
    view.k = from.k * Math.pow(to.k / from.k, e);
    view.x = mx - (c0.x + (c1.x - c0.x) * e) * view.k;
    view.y = my - (c0.y + (c1.y - c0.y) * e) * view.k;
    if (t === 1) Object.assign(view, to);
    applyView();
    glideFrame = t < 1 ? requestAnimationFrame(step) : 0;
  };
  Object.assign(view, from);
  applyView();
  glideFrame = requestAnimationFrame(step);
}
// Let go of a drag while moving and the tree keeps sliding, slowing to a stop.
function coast(trail, at) {
  const recent = (trail || []).filter(p => at - p.t < 90);
  if (calm.matches || recent.length < 2) return;
  const a = recent[0], b = recent[recent.length - 1], dt = Math.max(1, b.t - a.t);
  let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
  if (Math.hypot(vx, vy) < .15) return;
  stopGlide();
  let last = performance.now();
  const step = now => {
    const ms = Math.min(32, now - last);
    last = now;
    view.x += vx * ms;
    view.y += vy * ms;
    const f = Math.pow(.995, ms);
    vx *= f; vy *= f;
    applyView();
    glideFrame = Math.hypot(vx, vy) > .02 ? requestAnimationFrame(step) : 0;
  };
  glideFrame = requestAnimationFrame(step);
}

// Fingers on the tree: one drags, two pinch to zoom around the point between them. A pinch zooms further
// than the fingers spread, so one pinch covers more ground.
const PINCH_GAIN = 1.8;
// No text selection anywhere on the page till you let go, even if a drag crosses the header's words.
function noSelect(e) {
  if (e.button) return;
  document.documentElement.classList.add('no-select');
  getSelection().removeAllRanges();
}
const endNoSelect = () => document.documentElement.classList.remove('no-select');
addEventListener('pointerup', endNoSelect);
addEventListener('pointercancel', endNoSelect);
document.addEventListener('selectstart', e => { if (document.documentElement.classList.contains('no-select')) e.preventDefault(); });
const touches = new Map();
let drag = null, pinch = null, lastTap = null;
function startPinch() {
  const [a, b] = [...touches.values()], r = stage.getBoundingClientRect();
  pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, vx: view.x, vy: view.y, k: view.k };
}
stage.addEventListener('pointerdown', e => {
  stopGlide();
  // A button acts on pointerup without starting a drag.
  if (e.target.closest('.tpill')) return;
  noSelect(e);
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { stage.setPointerCapture(e.pointerId); } catch (err) { /* not a live pointer: drag without capture */ }
  if (touches.size === 2) { drag = null; startPinch(); return; }
  if (touches.size > 2) return;
  // Pointer capture retargets pointerup to the stage, so remember what was under the pointer when it went down.
  drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: 0, target: e.target };
  stage.classList.add('dragging');
});
stage.addEventListener('pointermove', e => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && touches.size === 2) {
    const [a, b] = [...touches.values()], r = stage.getBoundingClientRect();
    const k = Math.min(K_MAX, Math.max(K_MIN, pinch.k * Math.pow(Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, PINCH_GAIN)));
    const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
    view.k = k;
    view.x = mx - (pinch.mx - pinch.vx) * (k / pinch.k);
    view.y = my - (pinch.my - pinch.vy) * (k / pinch.k);
    applyView();
    return;
  }
  if (!drag) return;
  view.x = drag.vx + (e.clientX - drag.x);
  view.y = drag.vy + (e.clientY - drag.y);
  drag.moved = Math.max(drag.moved, Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y));
  (drag.trail = drag.trail || []).push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
  if (drag.trail.length > 6) drag.trail.shift();
  applyView();
});
stage.addEventListener('pointerup', e => {
  touches.delete(e.pointerId);
  // Lifting one finger of a pinch carries on as a drag, never a tap.
  if (pinch) {
    pinch = null;
    const [rest] = touches.entries();
    if (rest) drag = { x: rest[1].x, y: rest[1].y, vx: view.x, vy: view.y, moved: 99, target: null };
    return;
  }
  const d = drag;
  drag = null;
  stage.classList.remove('dragging');
  const hit = d ? d.target : e.target;
  if (d && d.moved > 5) { coast(d.trail, e.timeStamp); return; }
  if (!hit || !hit.closest) return;
  // Phones don't send a double-click, so two quick taps stand in for one.
  if (e.pointerType === 'touch') {
    const t = { at: e.timeStamp, x: e.clientX, y: e.clientY };
    if (lastTap && t.at - lastTap.at < 350 && Math.abs(t.x - lastTap.x) + Math.abs(t.y - lastTap.y) < 30) {
      lastTap = null;
      glide(() => dblZoom(hit, e.clientX, e.clientY, false));
      return;
    }
    lastTap = t;
  }
  activate(hit);
});
stage.addEventListener('pointercancel', e => { touches.delete(e.pointerId); pinch = null; drag = null; stage.classList.remove('dragging'); });
// Scrolling zooms around the pointer. A trackpad pinch arrives as a wheel with ctrlKey; it zooms faster.
stage.addEventListener('wheel', e => {
  e.preventDefault();
  stopGlide();
  const r = stage.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * .0014 * (e.ctrlKey ? 4.5 : 1)));
}, { passive: false });
// Double-click zooms: on a card it frames that person, on open canvas it zooms toward the pointer.
// Hold shift or alt to zoom back out.
stage.addEventListener('dblclick', e => { e.preventDefault(); glide(() => dblZoom(e.target, e.clientX, e.clientY, e.shiftKey || e.altKey)); });
function dblZoom(target, cx, cy, out) {
  const card = target.closest && target.closest('.card');
  if (card && !out) {
    const v = S.vis.find(v => v.n.uid === card.dataset.uid);
    if (v) { centerOn(v, Math.min(K_MAX, Math.max(view.k * 1.7, 1.1))); return; }
  }
  const r = stage.getBoundingClientRect();
  zoomAt(cx - r.left, cy - r.top, out ? 1 / 1.7 : 1.7);
}
// On the tree, a pinch moves the tree, never the whole page.
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
$('zin').onclick = () => fanOn ? fanZoom(1.25) : glide(() => zoomBy(1.25));
$('zout').onclick = () => fanOn ? fanZoom(.8) : glide(() => zoomBy(.8));
function activate(target) {
  const tp = target.closest('.tpill');
  if (tp) return press(tp.dataset.tp);
  const card = target.closest('.card');
  if (card) select(M.byUid.get(card.dataset.uid));
}
stage.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(e.target); } });
function press(key) {
  // flip changes the state only; S.at still has the old positions until the redraw.
  const r = L.flip(key);
  if (!r) return;
  if (r.goTo) {
    draw();
    const v = (r.echo && S.vis.find(v => v.n === r.goTo && v.echo)) || S.at.get(r.goTo);
    if (v) glide(() => centerOn(v));
    return;
  }
  // Redraw, holding the person still on screen.
  const n = r.hold, a = n && S.at.get(n);
  draw();
  const b = n && S.at.get(n);
  if (a && b) { view.x += (a.x - b.x) * view.k; view.y += (a.y - b.y) * view.k; applyView(); }
  if (selected) select(selected, true);
}

// The panel: facts, family and the records behind them.
const TYPE = { residence: 'Residence', census: 'Census', occupation: 'Occupation', immigration: 'Immigration', emigration: 'Emigration',
  naturalization: 'Naturalization', military: 'Military', other: '' };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(s) {
  if (!s) return '';
  let m;
  if ((m = /^(\d{4})\/(\d{4})$/.exec(s))) return m[1] + ' or ' + m[2];
  if ((m = /^(\d{1,3})(\?+)$/.exec(s))) return m[1] + '0'.repeat(m[2].length) + 's';
  const q = { '~': 'about ', '<': 'before ', '>': 'after ' }[s[0]] || '';
  if (q) s = s.slice(1);
  if (!(m = /^(\d{4})(?:-(\d\d)(?:-(\d\d))?)?$/.exec(s))) return q + s;
  return q + [m[3] && +m[3], m[2] && MON[+m[2] - 1], m[1]].filter(Boolean).join(' ');
}
const placeName = p => p ? M.places[p] || p : '';
const when = e => e ? [fmtDate(e.date), placeName(e.place)].filter(Boolean).join(', ') : '';
const link = n => n ? '<a href="#" data-go="' + n.uid + '">' + esc(n.n) + '</a>' + (lifeLine(n) ? ' <span class="dim">' + esc(lifeLine(n)) + '</span>' : '') : '';
function factRow(label, text, cites) {
  return text ? '<tr><th>' + esc(label) + '</th><td>' + esc(text) + (cites ? ' <span class="cite">' + cites + '</span>' : '') + '</td></tr>' : '';
}
function select(n, keep) {
  selected = n;
  highlight();
  lightLine(null);
  if (!n) return;
  // Records numbered as in the list at the end; each fact links to its own.
  const recs = [...new Set(n.src.map(s => s.source))];
  const srcFor = ev => [...new Set(n.src.filter(s => s.event === ev).map(s => s.source))]
    .map(s => '<a href="#rec-' + esc(s.id) + '">' + (recs.indexOf(s) + 1) + '</a>').join(' ');
  const rel = relationTo(M, S.base, n);
  let h = '<button class="x" id="p-close" aria-label="Close">×</button>';
  h += '<h2>' + esc(n.n) + '</h2>' + (lifeLine(n) ? '<p class="dim">' + esc(lifeLine(n)) + '</p>' : '');
  // How they're related to the person the tree is from: the label opens the chart of the path between them.
  // With no label, a link opens the chart to pick someone.
  h += rel ? '<button class="p-rel" id="p-rel" type="button">' + esc(rel) + ' <span class="how">How?</span></button>'
    : '<button class="p-how" id="p-rel" type="button">How are they related?</button>';
  if (n !== S.base) h += '<button class="act" id="p-from">Center the tree on ' + esc(M.shortName(n)) + '</button>';
  h += '<table class="facts">' + factRow('Born', when(n.birth), srcFor('birth')) + factRow('Died', when(n.death), srcFor('death'));
  for (const e of n.events || []) {
    const label = e.type === 'other' ? (e.text || 'Event') : TYPE[e.type] || e.type;
    const text = [when(e), e.type === 'other' ? '' : e.text].filter(Boolean).join(' · ');
    h += factRow(label, text || '—', srcFor(e.type));
  }
  h += '</table>';
  const ps = M.parentsOf(n), fs = M.fams(n);
  if (ps.length) h += '<h3>Parents</h3><p>' + ps.map(link).join('<br>') + '</p>';
  fs.forEach(f => {
    h += '<h3>' + (f.fam.unmarried ? 'Partner' : 'Married') + (f.fam.marriage ? ' <span class="dim">' + esc(when(f.fam.marriage)) + '</span>' : '') + '</h3>';
    h += '<p>' + (f.spouse ? link(f.spouse) : '<span class="dim">Spouse unknown</span>') + '</p>';
    if (f.kids.length) h += '<p class="kids">' + f.kids.map(link).join('<br>') + '</p>';
  });
  if (n.note) h += '<h3>Note</h3><p class="note">' + esc(n.note) + '</p>';
  if (recs.length) {
    h += '<h3>Records</h3><ol class="recs">';
    recs.forEach(s => {
      const evs = n.src.filter(x => x.source === s).map(x => x.event ? (TYPE[x.event] ?? x.event) || x.event : '').filter(Boolean);
      h += '<li id="rec-' + esc(s.id) + '"><b>' + (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.title) + '</a>' : esc(s.title)) + '</b>';
      if (evs.length) h += ' <span class="dim">(' + esc(evs.join(', ').replace(/^birth|^death/, w => w[0].toUpperCase() + w.slice(1))) + ')</span>';
      s.entries.forEach(e => {
        h += '<div class="ev"><div class="dim">' + esc(e.id) + (e.status ? ' · ' + esc(e.status) : '') + (e.proof ? ' · ' + esc(e.proof) : '') + '</div>';
        if (e.verbatim) h += '<blockquote>' + esc(e.verbatim) + '</blockquote>';
        if (e.crop && DATA.crops) h += '<img loading="lazy" src="' + esc(DATA.crops + e.crop) + '" alt="The entry in the record">';
        if (e.source) h += '<div class="dim">' + esc(e.source) + '</div>';
        if (e.skeptic) h += '<div class="sk">' + esc(e.skeptic) + '</div>';
        h += '</div>';
      });
      h += '</li>';
    });
    h += '</ol>';
  } else h += '<p class="dim">No records listed for this person yet.</p>';
  const p = $('panel');
  p.innerHTML = h;
  p.hidden = false;
  if (!keep) p.scrollTop = 0;
  $('p-close').onclick = closePanel;
  const fb = $('p-from');
  if (fb) fb.onclick = () => { centreTree(n); select(n); fanRebase(); };
  $('p-rel').onclick = () => rel ? openRelated(S.base, n) : openRelated(n, null);
  viewLink();
}
function closePanel() { selected = null; $('panel').hidden = true; highlight(); lightLine(null); if (fanOn) fanPaint(); viewLink(); }
$('panel').addEventListener('click', e => {
  const a = e.target.closest('[data-go]');
  if (!a) return;
  e.preventDefault();
  goTo(M.byUid.get(a.dataset.go));
});
// The tree centred on someone, from the panel or a #centered link: the header says so, and its × goes back to
// the starting view. Any other move that starts the tree from someone else drops it.
let centred = null;
function centreTree(n) {
  centred = n;
  S.base = n;
  draw();
  glide(() => centerOn(S.at.get(n)));
}
function syncCentred() {
  if (centred && S.base !== centred) centred = null;
  $('centred').hidden = !centred;
  $('fromWrap').hidden = !!centred;
  if (centred) $('centredName').textContent = M.shortName(centred);
  viewLink();
}
$('centred').onclick = () => $('reset').onclick();
function goTo(n) {
  if (!n) return;
  if (fanOn) return fanGoTo(n);
  L.show(n);
  draw();
  select(n);
  glide(() => centerOn(S.at.get(n), Math.max(view.k, .8)));
}

// Search.
const q = $('q'), hits = $('hits');
let found = [];
const fold = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
q.addEventListener('input', () => {
  const t = fold(q.value.trim());
  found = t ? M.people.filter(p => fold(p.n).includes(t)).slice(0, 12) : [];
  hits.innerHTML = found.map((p, i) => '<li><a href="#" data-i="' + i + '">' + esc(p.n) + ' <span class="dim">' + esc(lifeLine(p)) + '</span></a></li>').join('');
  hits.hidden = !found.length;
});
q.addEventListener('keydown', e => { if (e.key === 'Enter' && found[0]) { goTo(found[0]); hits.hidden = true; q.blur(); } if (e.key === 'Escape') { q.value = ''; hits.hidden = true; } });
hits.addEventListener('click', e => { const a = e.target.closest('[data-i]'); if (!a) return; e.preventDefault(); goTo(found[+a.dataset.i]); hits.hidden = true; });

$('open').onclick = () => { S.openEverything = !S.openEverything; S.sibOpen.clear(); S.kidsOpen.clear(); $('open').textContent = S.openEverything ? 'Close families' : 'Open all families'; draw(); };
$('reset').onclick = () => { if (fanOn) return fanReset(); S.base = (DATA.from && M.byId.get(DATA.from)) || defaultBase(M); S.climbPick.clear(); S.sibOpen.clear(); S.kidsOpen.clear(); S.openEverything = false; $('open').textContent = 'Open all families'; closePanel(); draw(); glide(frameAll); };
addEventListener('keydown', e => { if ($('relDlg').open) return; if (e.key === 'Escape' && !$('panel').hidden) closePanel(); if (e.key === '/' && document.activeElement !== q) { e.preventDefault(); q.focus(); } });

// The panel opens below the header, which wraps on narrow screens.
const fitHeader = () => document.documentElement.style.setProperty('--hdr', document.querySelector('header').offsetHeight + 'px');
addEventListener('resize', fitHeader);
document.title = DATA.title;
$('title').textContent = DATA.title;
$('count').textContent = M.people.length + ' people · ' + M.sources.length + ' records';
