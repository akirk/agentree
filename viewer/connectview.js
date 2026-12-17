// "How are they related?": any two people, and only the path between them, in a dialog over the tree. Each
// pair has its own link, #related/<id>/<id>. Runs after render.js and fanview.js; connect.js finds the path.

const relDlg = $('relDlg'), relResults = $('relResults'), relIn = [$('relA'), $('relB')], relLinkBtn = $('relLink');
const relWho = [null, null];
let relHits = [], relCur = -1, relAt = 1;
const relHash = () => '#related/' + relWho.filter(Boolean).map(n => encodeURIComponent(n.id)).join('/');
function openRelated(a, b) {
  relWho[0] = a; relWho[1] = b;
  if (!relDlg.open) relDlg.showModal();
  drawRelated();
  if (a && b) relLinkBtn.focus(); else relIn[a ? 1 : 0].focus();
}
function drawRelated() {
  const [a, b] = relWho, chart = $('relChart'), say = $('relSay');
  relWho.forEach((n, i) => { relIn[i].value = n ? n.n : ''; });
  relShow([]);
  relLinkBtn.hidden = !(a && b);
  relLinkBtn.textContent = 'Copy link';
  if (a || b) history.replaceState(null, '', relHash());
  chart.innerHTML = '';
  chart.removeAttribute('style');
  if (!a || !b) { say.innerHTML = '<p>Pick two people to see how they’re connected.</p>'; return; }
  const path = kinStretches(M, a, b);
  if (!path) { say.innerHTML = '<h3>No connection on the tree yet</h3>'; return; }
  const words = kinWords(M, a, b, path);
  say.innerHTML = '<h3>' + esc(words.head) + '</h3>' + (words.say ? '<p>' + esc(words.say) + '</p>' : '');
  // Narrower cards on a phone, so one shared couple and both lines fit.
  const small = innerWidth <= 720, W = small ? 150 : 180, H = 62, GAP = small ? 20 : 28, ROW = H + 30, WED = 76;
  const K = kinLayout(M, path);
  // A marriage needs a wider gap, for its label.
  const at = [0];
  for (let c = 1; c < K.cols; c++) at[c] = at[c - 1] + W + (K.weds.some(w => w.b.c === c) ? WED : GAP);
  const X = c => Number.isInteger(c) ? at[c] : (at[c - .5] + at[c + .5]) / 2, mid = k => X(k.c) + W / 2, Y = k => k.y * ROW;
  const d = K.lines.map(({ top, kid }) => {
    const y = Y(kid), x = mid(kid);
    const px = top.reduce((t, k) => t + mid(k), 0) / top.length;
    const py = top.length > 1 ? Y(top[0]) + H / 2 : Y(top[0]) + H;
    return "<path d='M" + px + ' ' + py + 'V' + (y - 15) + 'H' + x + 'V' + y + "'/>";
  });
  K.lines.filter(l => l.top.length > 1).forEach(({ top: [p, q] }) => d.push("<path d='M" + (X(p.c) + W) + ' ' + (Y(p) + H / 2) + 'H' + X(q.c) + "'/>"));
  K.weds.forEach(w => d.push("<path class='wed' d='M" + (X(w.a.c) + W) + ' ' + (Y(w.a) + H / 2) + 'H' + X(w.b.c) + "'/>"));
  chart.style.width = at[K.cols - 1] + W + 'px';
  chart.style.height = (K.rows - 1) * ROW + H + 'px';
  // Each family the path crosses into by marriage has its own colour.
  chart.innerHTML = "<svg aria-hidden='true'>" + d.join('') + '</svg>' +
    K.cards.map(k => "<button type='button' class='rel-card" + (k.n === a || k.n === b ? ' end' : '') + "' data-go='" + k.n.uid + "' title='" + esc(k.n.n).replace(/'/g, '&#39;') +
      "' style='--c:" + segColor(k.part) + ';left:' + X(k.c) + 'px;top:' + Y(k) + 'px;width:' + W + 'px;height:' + H + "px'><b>" + esc(k.n.n) +
      '</b><span>' + esc(lifeLine(k.n)) + '</span></button>').join('') +
    K.weds.map(w => "<span class='rel-wed' style='left:" + (X(w.a.c) + W + X(w.b.c)) / 2 + 'px;top:' + (Y(w.a) + H / 2) + "px'>" + (w.unwed ? 'partners' : 'married') + '</span>').join('');
  $('relBody').scrollTo(0, 0);
}
// Names under the two boxes. An empty box offers the person the tree is from.
function relShow(list) { relHits = list; relCur = list.length ? 0 : -1; relPaint(); }
function relPaint() {
  relResults.hidden = !relHits.length;
  relResults.innerHTML = relHits.map((n, i) => "<button type='button' data-i='" + i + "'" + (i === relCur ? " class='cur'" : '') + '>' + esc(n.n) +
    ' <span class="dim">' + esc(lifeLine(n)) + '</span></button>').join('');
  const cur = relResults.querySelector('.cur');
  if (cur) cur.scrollIntoView({ block: 'nearest' });
}
function relSearch(i) {
  relAt = i;
  const t = fold(relIn[i].value.trim());
  if (!t) return relShow(relWho.includes(S.base) ? [] : [S.base]);
  relShow(M.people.filter(p => fold(p.n).includes(t)).slice(0, 12));
  if (!relHits.length && t.length > 1) { relResults.hidden = false; relResults.innerHTML = "<div class='none'>No one by that name.</div>"; }
}
function relPick(i) {
  const n = relHits[i];
  if (!n) return;
  relWho[relAt] = n;
  drawRelated();
  const empty = relWho.indexOf(null);
  if (empty >= 0) relIn[empty].focus(); else relIn[relAt].blur();
}
relIn.forEach((box, i) => {
  box.addEventListener('focus', () => { relAt = i; if (relWho[i]) { box.select(); relShow([]); } else relSearch(i); });
  box.addEventListener('input', () => relSearch(i));
  // Leaving a box half typed puts back who was in it.
  box.addEventListener('blur', () => { box.value = relWho[i] ? relWho[i].n : ''; });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !relResults.hidden) { e.preventDefault(); box.value = relWho[i] ? relWho[i].n : ''; relShow([]); return; }
    if (!relHits.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); relCur = (relCur + 1) % relHits.length; relPaint(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); relCur = (relCur - 1 + relHits.length) % relHits.length; relPaint(); }
    if (e.key === 'Enter') { e.preventDefault(); relPick(relCur); }
  });
});
// Pressing a name keeps the typing box focused until the click picks it.
relResults.addEventListener('mousedown', e => e.preventDefault());
relResults.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) relPick(+b.dataset.i); });
$('relSwap').onclick = () => { relWho.reverse(); drawRelated(); };
$('relClose').onclick = () => relDlg.close();
relLinkBtn.onclick = () => {
  const url = location.href.split('#')[0] + relHash();
  navigator.clipboard.writeText(url).then(() => { relLinkBtn.textContent = 'Link copied'; }, () => prompt('Link to these two people:', url));
};
relDlg.addEventListener('click', e => {
  if (e.target === relDlg) { relDlg.close(); return; }
  const go = e.target.closest('[data-go]');
  if (go) { relDlg.close(); goTo(M.byUid.get(go.dataset.go)); return; }
  if (!e.target.closest('.rel-pick')) relShow([]);
});
// Closed, the link goes back to what's showing behind it.
relDlg.addEventListener('close', viewLink);
