// The fan on the page: switching between the tree and the fan, pan and zoom, clicking someone to put them in
// the middle, Back, and the key that lights a generation. Runs after render.js (uses select, esc, glide's
// calm, PINCH_GAIN, FAMILY); fan.js draws.

const fanEl = $('fan');
let fanOn = false, fanRoot = null, fanView = { x: 0, y: 0, k: 1 }, F = null, fanGlide = 0;
const fanUndos = [];           // who was in the middle before, and the view, for Back
let fanHover = null, fanPinned = null, fanKeyOpen = false;
try { fanKeyOpen = localStorage.getItem('agentree-fan-key') === '1'; } catch (e) { /* no storage: start closed */ }
// The fan's colours are the tree's family colours.
FAMILY.forEach((c, i) => fanEl.style.setProperty('--s' + i, c));
fanEl.innerHTML = "<svg class='fan-svg' role='img' aria-label='Fan chart of ancestors'><g class='fan-g'></g></svg><div class='fan-key'></div>" +
  "<div class='fan-hint'>Click anyone to put them in the middle and see their records. Drag to move; scroll to zoom.</div>";
const fanSvg = fanEl.querySelector('.fan-svg'), fanG = fanEl.querySelector('.fan-g'), fanKey = fanEl.querySelector('.fan-key');
const fanBox = () => ({ w: fanEl.clientWidth - panelW(), h: fanEl.clientHeight });

// The link for what's showing: the fan says who's in its middle; the tree says whose details are open, and
// who it's centred on (#centered/<id>[/<open person>]). While the "How are they related?" chart is open, it
// keeps its own link.
function viewLink() {
  if ($('relDlg').open) return;
  const open = selected ? encodeURIComponent(selected.id) : '';
  const h = fanOn ? '#fan/' + encodeURIComponent(fanRoot.id)
    : centred ? '#centered/' + encodeURIComponent(centred.id) + (open ? '/' + open : '') : open ? '#' + open : '';
  history.replaceState(null, '', h || location.pathname + location.search);
}

// The fan opens on `root`: whoever's details are open, else the person the tree is from.
function showView(fan, root = selected || S.base) {
  fanOn = fan;
  document.body.classList.toggle('fan-on', fan);
  fanEl.hidden = !fan;
  $('vTree').setAttribute('aria-pressed', !fan);
  $('vFan').setAttribute('aria-pressed', fan);
  if (fan) {
    if (root !== fanRoot || !F) { fanRoot = root; fanDraw(); fanFitView(); } else fanDraw();
  } else {
    // Back on the tree, open the line to whoever is in the fan's middle.
    if (fanRoot && fanRoot !== S.base && !S.placed.includes(fanRoot)) { L.show(fanRoot); draw(); }
  }
  backUI();
  viewLink();
}
$('vTree').onclick = () => fanOn && showView(false);
$('vFan').onclick = () => !fanOn && showView(true);

function fanDraw() {
  F = drawFan(M, fanRoot, { home: S.base, selected });
  fanG.innerHTML = F.svg;
  fanKey.innerHTML = "<button type='button' class='fan-key-btn' aria-expanded='" + fanKeyOpen + "'>" + esc(F.summary) + '</button><ol>' +
    F.key.map(r => "<li data-g='" + r.g + "'" + (String(r.g) === fanPinned ? " class='pinned'" : '') + '><span>' + esc(r.label) + '</span><b>' + r.found + ' of ' + r.of + '</b></li>').join('') + '</ol>';
  fanApply();
  fanLight();
}
function fanApply() {
  fanG.setAttribute('transform', 'translate(' + fanView.x + ' ' + fanView.y + ') scale(' + fanView.k + ')');
  fanG.querySelectorAll('.fan-ring, .fan-t').forEach(l => {
    const names = l.classList.contains('fan-t'), o = fanFade(+l.dataset.fs || 0, fanView.k, names);
    l.style.opacity = o;
    if (names) l.style.visibility = o ? '' : 'hidden';
  });
  const { w, h } = fanBox();
  fanG.querySelector('.fan-deeps').innerHTML = fanDeeps(F, fanView, w, h);
  // A pinned generation stays lit, its dots kept to size, as you zoom.
  if (fanPinned && !fanHover) fanLight();
}
function fanFitView() { fanStop(); const { w, h } = fanBox(); fanView = fanFit(F, w, h); fanApply(); }
function fanCenter(n, keepView) {
  if (!n || n === fanRoot) return;
  fanUndos.push({ root: fanRoot, view: { ...fanView } });
  if (fanUndos.length > 60) fanUndos.shift();
  fanRoot = n;
  fanPinned = null;
  fanDraw();
  if (!keepView) fanFitView();
  backUI();
  viewLink();
}
function fanBack() {
  const u = fanUndos.pop();
  if (!u) return;
  fanStop();
  fanRoot = u.root;
  fanPinned = null;
  fanView = u.view;
  fanDraw();
  backUI();
  viewLink();
}
function backUI() { const b = $('fanBack'); b.hidden = !fanOn; b.disabled = !fanUndos.length; }
$('fanBack').onclick = fanBack;
function fanReset() { fanCenter(S.base); fanFitView(); }
// From search or the details' family links: open them and put them in the middle.
function fanGoTo(n) { select(n); fanCenter(n); fanPaint(); }
// Whoever's details are open is outlined.
function fanPaint() { fanEl.querySelectorAll('.fan-p').forEach(g => g.classList.toggle('on', !!selected && g.dataset.uid === selected.uid)); }
// The tree was started from someone else: the thread down now goes to them.
function fanRebase() { if (fanOn) fanDraw(); }

// The key: hover a generation to light it; click to keep it lit while you zoom and move, again to let go.
function fanLight() {
  const g = fanHover || fanPinned, spots = fanG.querySelector('.fan-spots');
  if (!spots || !F) return;
  fanG.classList.toggle('hl', g != null);
  const { lit, ends } = g != null ? fanLit(F, +g) : { lit: new Set(), ends: [] };
  fanG.querySelectorAll('.fan-p[data-s], .fan-t text').forEach(p => p.classList.toggle('lit', lit.has(p.dataset.s)));
  spots.innerHTML = fanSpots(F, ends, fanView.k);
}
fanKey.addEventListener('click', e => {
  if (e.target.closest('.fan-key-btn')) {
    fanKeyOpen = !fanKeyOpen;
    e.target.closest('.fan-key-btn').setAttribute('aria-expanded', fanKeyOpen);
    try { localStorage.setItem('agentree-fan-key', fanKeyOpen ? '1' : ''); } catch (err) { /* not remembered */ }
    return;
  }
  const li = e.target.closest('li[data-g]');
  if (!li) return;
  fanPinned = fanPinned === li.dataset.g ? null : li.dataset.g;
  fanKey.querySelectorAll('li[data-g]').forEach(x => x.classList.toggle('pinned', x.dataset.g === fanPinned));
  fanLight();
});
fanKey.addEventListener('mouseover', e => { const li = e.target.closest('li[data-g]'); fanHover = li ? li.dataset.g : null; fanLight(); });
fanKey.addEventListener('mouseleave', () => { fanHover = null; fanLight(); });
// Escape lets go of a pinned generation first, before it closes the details.
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !fanOn || !fanPinned || $('relDlg').open) return;
  e.stopPropagation();
  fanPinned = null;
  fanKey.querySelectorAll('li.pinned').forEach(x => x.classList.remove('pinned'));
  fanLight();
}, true);

// Pan and zoom, as on the tree.
function fanStop() { cancelAnimationFrame(fanGlide); fanGlide = 0; }
function fanZoomAt(px, py, f) {
  const k = Math.min(F.kMax, Math.max(.05, fanView.k * f));
  fanView = { x: px - (px - fanView.x) * k / fanView.k, y: py - (py - fanView.y) * k / fanView.k, k };
  fanApply();
}
function fanZoom(f) { fanStop(); const { w, h } = fanBox(); fanZoomAt(w / 2, h / 2, f); }
// Let go of a drag while moving and the fan keeps sliding, slowing to a stop.
function fanCoast(trail, at) {
  const recent = trail.filter(p => at - p.t < 90);
  if (calm.matches || recent.length < 2) return;
  const a = recent[0], b = recent[recent.length - 1], dt = Math.max(1, b.t - a.t);
  let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
  if (Math.hypot(vx, vy) < .15) return;
  let last = performance.now();
  const step = now => {
    const ms = Math.min(32, now - last);
    last = now;
    fanView.x += vx * ms;
    fanView.y += vy * ms;
    const f = Math.pow(.995, ms);
    vx *= f; vy *= f;
    fanApply();
    fanGlide = Math.hypot(vx, vy) > .02 ? requestAnimationFrame(step) : 0;
  };
  fanGlide = requestAnimationFrame(step);
}
{
  // One finger drags; two pinch to zoom around the point between them.
  const fingers = new Map();
  let fdrag = null, fpinch = null;
  fanSvg.addEventListener('pointerdown', e => {
    fanStop();
    if (e.button) return;
    noSelect(e);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], r = fanSvg.getBoundingClientRect();
      try { fanSvg.setPointerCapture(e.pointerId); } catch (err) { /* not a live pointer */ }
      fdrag = null;
      fpinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, vx: fanView.x, vy: fanView.y, k: fanView.k };
      return;
    }
    if (fingers.size > 2) return;
    fdrag = { x: e.clientX, y: e.clientY, vx: fanView.x, vy: fanView.y, moved: false, trail: [] };
  });
  fanSvg.addEventListener('pointermove', e => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fpinch && fingers.size === 2) {
      const [a, b] = [...fingers.values()], r = fanSvg.getBoundingClientRect();
      const k = Math.min(F.kMax, Math.max(.05, fpinch.k * Math.pow(Math.hypot(a.x - b.x, a.y - b.y) / fpinch.d, PINCH_GAIN)));
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      fanView = { x: mx - (fpinch.mx - fpinch.vx) * (k / fpinch.k), y: my - (fpinch.my - fpinch.vy) * (k / fpinch.k), k };
      fanApply();
      return;
    }
    if (!fdrag) return;
    const dx = e.clientX - fdrag.x, dy = e.clientY - fdrag.y;
    if (!fdrag.moved && Math.hypot(dx, dy) < 4) return;
    if (!fdrag.moved) try { fanSvg.setPointerCapture(e.pointerId); } catch (err) { /* not a live pointer */ }
    fdrag.moved = true;
    fdrag.trail.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    if (fdrag.trail.length > 6) fdrag.trail.shift();
    fanView.x = fdrag.vx + dx;
    fanView.y = fdrag.vy + dy;
    fanApply();
  });
  const end = e => {
    fingers.delete(e.pointerId);
    // Lifting one finger of a pinch carries on as a drag, never a tap or a glide.
    if (fpinch) {
      fpinch = null;
      const [rest] = fingers.values();
      fdrag = rest && e.type === 'pointerup' ? { x: rest.x, y: rest.y, vx: fanView.x, vy: fanView.y, moved: true, trail: [] } : null;
      return;
    }
    const d = fdrag;
    fdrag = null;
    if (d && d.moved && e.type === 'pointerup') fanCoast(d.trail, e.timeStamp);
    if (!d || d.moved || e.type !== 'pointerup') return;
    const g = e.target.closest('.fan-p');
    if (g) fanPick(g);
  };
  fanSvg.addEventListener('pointerup', end);
  fanSvg.addEventListener('pointercancel', end);
  fanSvg.addEventListener('wheel', e => {
    e.preventDefault();
    fanStop();
    const r = fanSvg.getBoundingClientRect();
    fanZoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015) * (e.deltaMode ? 30 : 1)));
  }, { passive: false });
  fanSvg.addEventListener('keydown', e => {
    const g = e.target.closest('.fan-p');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fanPick(g); }
  });
}
// Someone further out comes to the middle, and their details follow along if they're open; clicking the one
// already in the middle opens them.
function fanPick(g) {
  const n = M.byUid.get(g.dataset.uid);
  if (!n) return;
  if (n === fanRoot || !$('panel').hidden) select(n);
  if (n !== fanRoot) fanCenter(n);
  fanPaint();
}
addEventListener('resize', () => { if (fanOn) fanApply(); });
