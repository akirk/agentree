// The Document Reviewer: the queue, one item at a time, its record image with adjustments and a loupe,
// and the answer. Answers are posted to the local server (lib/reviewserver.mjs); the agent applies them.
import { defaultAdjust, cleanAdjust, isDefault, buildLUT, applyLUT, histogram, autoLevels, curveTable, CHANNELS } from './adjust.js';
import { Viewer, clampLoupe, boxPixels, lineAt } from './view.js';
import { esc, markUnclear, renderNotes, CHOICES, KIND_LABEL } from './text.js';

const $ = sel => document.querySelector(sel);
const TOKEN = new URLSearchParams(location.hash.slice(1)).get('t') || '';
const SMALL = 2048; // long side of the quick copy used while dragging sliders and when zoomed out

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
};

const S = {
  items: [], idx: 0, settings: { books: {}, presets: {} },
  adjust: defaultAdjust(), original: false, compare: false,
  loupe: { on: false, held: false, ...clampLoupe(store.get('agentree.loupe', {})) },
  panels: [], // { viewer, key, box, host }
  actions: [], // what keys 1–9 do for the item shown
  hover: -1, stuck: new Set(), // lines lit from the line-by-line list or the image
  missing: [], // waiting lines with no question yet
  showBox: true, showWord: true, // entry box and word box on the scan
  examples: false, // the handwriting contact sheet is showing
  view: 'close',
};

async function api(path, body) {
  const r = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-token': TOKEN, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = bad ? 'bad' : '';
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, bad ? 6000 : 1800);
}

// ---------- Images: load once, keep a small and a full copy, re-colour on every adjustment ----------

const cache = new Map(); // key -> { w, h, small, full, smallData, fullData, outSmall, outFull, sig, fullSig, ready }

function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

async function decode(blob) {
  if (window.createImageBitmap) { try { return await createImageBitmap(blob); } catch { /* fall back */ } }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}

function loadImage(key) {
  if (cache.has(key)) return cache.get(key).ready;
  const entry = {};
  entry.ready = (async () => {
    const r = await fetch(`/file/${key}?t=${encodeURIComponent(TOKEN)}`);
    if (!r.ok) throw new Error(`image: HTTP ${r.status}`);
    const bmp = await decode(await r.blob());
    const w = bmp.naturalWidth || bmp.width, h = bmp.naturalHeight || bmp.height;
    const k = Math.min(1, SMALL / Math.max(w, h));
    const small = canvasOf(Math.round(w * k), Math.round(h * k));
    small.getContext('2d').drawImage(bmp, 0, 0, small.width, small.height);
    const full = k < 1 ? canvasOf(w, h) : small;
    if (k < 1) full.getContext('2d').drawImage(bmp, 0, 0);
    Object.assign(entry, { w, h, small, full, outSmall: canvasOf(small.width, small.height), outFull: null, sig: '', fullSig: '' });
    entry.smallData = small.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, small.width, small.height);
    return entry;
  })();
  cache.set(key, entry);
  return entry.ready;
}

const sigOf = a => JSON.stringify(cleanAdjust(a));

// The canvases to show for an image under the current adjustment: { small, full }.
// The small copy is re-coloured at once; the full one a moment after the sliders stop.
function processed(e) {
  if (S.original || isDefault(S.adjust)) return { small: e.small, full: e.full };
  const sig = sigOf(S.adjust);
  const lut = buildLUT(S.adjust);
  if (e.sig !== sig) {
    const out = e.outSmall.getContext('2d');
    const id = out.createImageData(e.small.width, e.small.height);
    applyLUT(e.smallData.data, id.data, lut, S.adjust.channel);
    out.putImageData(id, 0, 0);
    e.sig = sig;
  }
  if (e.full === e.small) return { small: e.outSmall, full: e.outSmall };
  return { small: e.outSmall, full: e.fullSig === sig ? e.outFull : null };
}

function processFull(e) {
  const sig = sigOf(S.adjust);
  if (e.full === e.small || e.fullSig === sig || S.original || isDefault(S.adjust)) return false;
  if (!e.fullData) e.fullData = e.full.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, e.w, e.h);
  if (!e.outFull) e.outFull = canvasOf(e.w, e.h);
  const ctx = e.outFull.getContext('2d');
  const id = ctx.createImageData(e.w, e.h);
  applyLUT(e.fullData.data, id.data, buildLUT(S.adjust), S.adjust.channel);
  ctx.putImageData(id, 0, 0);
  e.fullSig = sig;
  return true;
}

let fullTimer = null;
function refreshPanels() {
  for (const p of S.panels) {
    const e = cache.get(p.key);
    if (!e || !e.w) continue;
    const { small, full } = processed(e);
    p.viewer.setSources(small, full);
  }
  clearTimeout(fullTimer);
  fullTimer = setTimeout(() => {
    for (const p of S.panels) {
      const e = cache.get(p.key);
      if (e && e.w && processFull(e)) p.viewer.setSources(e.outSmall, e.outFull);
    }
  }, 180);
  drawCurve();
}

// ---------- Panels: one viewer, or a grid to compare records ----------

function clearPanels() {
  for (const p of S.panels) p.viewer.destroy();
  S.panels = [];
  $('#views').innerHTML = '';
}

function onLoupe(l) { store.set('agentree.loupe', { zoom: l.zoom, size: l.size }); }

// Light the lines that are stuck, plus the one under the mouse, on the image and in the list.
function updateLit() {
  const lit = new Set(S.stuck);
  if (S.hover >= 0) lit.add(S.hover);
  const v = S.panels[0]?.viewer;
  if (v) { v.marks.lit = lit; v.draw(); }
  document.querySelectorAll('#lines li').forEach(li => {
    const i = Number(li.dataset.l);
    li.classList.toggle('hot', i === S.hover);
    li.classList.toggle('stuck', S.stuck.has(i));
  });
}
function setHover(i) { if (i !== S.hover) { S.hover = i; updateLit(); } }
function toggleStuck(i) {
  if (i < 0) return;
  if (S.stuck.has(i)) S.stuck.delete(i); else S.stuck.add(i);
  updateLit();
  document.querySelector(`#lines li[data-l="${i}"]`)?.scrollIntoView({ block: 'nearest' });
}
const lineBoxes = it => (it.ask && it.image ? it.ask.lines.map(l => l.box) : []);

async function addPanel(rec, label, main = false) {
  const key = rec.image || rec.crop;
  const wrap = document.createElement('div');
  wrap.className = 'panel';
  if (label) wrap.innerHTML = `<div class="plabel">${label}</div>`;
  const host = document.createElement('div');
  host.className = 'pview';
  wrap.appendChild(host);
  $('#views').appendChild(wrap);
  if (!key) {
    host.insertAdjacentHTML('beforeend', `<div class="noimg"><p><b>No image on disk for ${esc(rec.id)}.</b></p><p class="dim">The ledger says: ${esc(rec.imageField || '(no image field)')}</p></div>`);
    return;
  }
  const boxes = main ? lineBoxes(rec) : [];
  const viewer = new Viewer(host, main ? {
    loupe: S.loupe, onLoupe,
    onHover: p => setHover(lineAt(boxes, p)),
    onClick: p => toggleStuck(lineAt(boxes, p)),
  } : { loupe: S.loupe, onLoupe, tight: !!rec.tight });
  viewer.showBox = S.showBox;
  viewer.showWord = S.showWord;
  if (main && rec.ask && rec.image) viewer.marks ={ word: rec.ask.box, lines: boxes, lit: new Set(S.stuck) };
  const panel = { viewer, key, box: rec.image ? rec.box : null, host };
  S.panels.push(panel);
  host.classList.add('loading');
  try {
    const e = await loadImage(key);
    if (!S.panels.includes(panel)) return;
    const { small, full } = processed(e);
    viewer.setImage({ small, full, w: e.w, h: e.h, box: panel.box });
    refreshPanels();
  } catch (err) {
    host.insertAdjacentHTML('beforeend', `<div class="noimg"><p><b>Couldn't load the image.</b></p><p class="dim">${esc(err.message)}</p></div>`);
  } finally { host.classList.remove('loading'); }
}

function showItem() {
  clearPanels();
  const it = S.items[S.idx];
  document.body.classList.toggle('comparing', S.compare || S.examples);
  if (!it) return;
  if (S.examples && it.ask.examples.length) {
    // Contact sheet: the word in question, then the same hand writing other words.
    addPanel({ ...it, box: it.ask.box || it.box, tight: !!it.ask.box }, '<b>The word in question</b>');
    for (const x of it.ask.examples) addPanel({ id: '', image: x.image, crop: null, box: x.box, imageField: x.imageField, tight: true }, esc(x.label));
    return;
  }
  if (!S.compare) { addPanel(it, '', true); return; }
  const recs = [it, ...it.others.filter(o => o.image || o.crop)];
  for (const r of recs) addPanel(r, `<b>${esc(r.id)}</b> ${esc(r.source)}<span class="dim"> · ${esc(r.status.split(/[\s(]/)[0])}</span><div class="pv">${markUnclear(r.verbatim)}</div>`, r === it);
}

const mainViewer = () => S.panels[0]?.viewer;
const eachViewer = f => S.panels.forEach(p => f(p.viewer));

// ---------- The queue list and the item panel ----------

const answered = it => it.answer && it.answer.answer !== 'skip';
// Sent to the agent with Submit; answered but not sent is a draft.
const sent = it => answered(it) && it.answer.submitted === true;
const drafts = () => S.items.filter(it => answered(it) && !sent(it)).length;
const answerLabel = a => (a.answer === 'choice' ? a.choice : a.answer === 'unsure' ? "Can't tell"
  : a.answer === 'reading' ? 'Read' : (CHOICES[a.kind].find(c => c[0] === a.answer) || [, a.answer])[1]);

function renderList() {
  const groups = [['review', 'Research Reviews'], ['judgement', 'Judgement Calls'], ['reading', 'Confirm a Reading']];
  let html = '';
  for (const [kind, title] of groups) {
    const list = S.items.map((it, i) => [it, i]).filter(([it]) => it.kind === kind);
    if (!list.length) continue;
    html += `<h4>${title} <span>${list.filter(([it]) => answered(it)).length}/${list.length}</span></h4><ol>`;
    for (const [it, i] of list) {
      const cls = `${i === S.idx ? 'on' : ''} ${answered(it) ? 'done' : ''} ${sent(it) ? 'sent' : ''}`;
      html += `<li><a href="#" data-i="${i}" class="${cls}">`
        + `<span class="lp" title="${esc(it.ask.question)}">${esc(it.ask.question)}</span>`
        + (answered(it) ? `<span class="chip">${esc(answerLabel(it.answer))}</span>` : '') + '</a></li>';
    }
    html += '</ol>';
  }
  $('#qlist').innerHTML = html;
  const n = S.items.length, done = S.items.filter(answered).length;
  $('#progress').innerHTML = (n ? `<b>${S.idx + 1} of ${n}</b> · ${done} answered` : 'Nothing to answer')
    + (S.missing.length ? ` · <span title="Waiting for your agent to finish their questions">${S.missing.length} not ready</span>` : '');
  const d = drafts();
  $('#allDone').hidden = !(n && done === n);
  $('#allDone').textContent = d ? 'All answered. Submit to send them to your agent.' : 'All answered and sent.';
  $('#submitRow').hidden = !d;
  $('#submit').textContent = `Submit ${d} ${d === 1 ? 'answer' : 'answers'}`;
  $('#watchNote').textContent = S.watching ? 'Your agent picks them up at once.' : '';
  $('#qPrev').disabled = S.idx <= 0;
  $('#qNext').disabled = S.idx >= n - 1;
  $('#qlist a.on')?.scrollIntoView({ block: 'nearest' });
}

function toggleQueueList(open) {
  const q = $('#queue');
  const now = open ?? !q.classList.contains('open');
  q.classList.toggle('open', now);
  $('#qAll').setAttribute('aria-expanded', String(now));
  $('#qAll').textContent = now ? 'Hide list' : 'Show all';
  store.set('agentree.review.qlist', now);
  if (now) $('#qlist a.on')?.scrollIntoView({ block: 'nearest' });
}

// Full screen for the scan: the browser's own full screen when it allows it, else fill the window.
function toggleFull() {
  const m = document.querySelector('main');
  const inFull = document.fullscreenElement || document.webkitFullscreenElement;
  if (inFull) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
  if (document.body.classList.contains('full')) { document.body.classList.remove('full'); syncFull(); return; }
  const req = m.requestFullscreen || m.webkitRequestFullscreen;
  if (req) req.call(m).catch?.(() => { document.body.classList.add('full'); syncFull(); });
  else { document.body.classList.add('full'); syncFull(); }
}
function syncFull() {
  const on = !!(document.fullscreenElement || document.webkitFullscreenElement) || document.body.classList.contains('full');
  $('#tFull').setAttribute('aria-pressed', String(on));
  $('#tFull').dataset.tip = on ? 'Exit full screen' : 'Full screen';
}

// Entry box and word box on the scan, on or off for every item until switched back.
function setMarks({ box = S.showBox, word = S.showWord } = {}) {
  S.showBox = box;
  S.showWord = word;
  $('#tEntry').setAttribute('aria-pressed', String(box));
  $('#tWord').setAttribute('aria-pressed', String(word));
  eachViewer(v => { v.showBox = box; v.showWord = word; v.draw(); });
  store.set('agentree.review.marks', { box, word });
}

function renderItem() {
  const it = S.items[S.idx];
  const el = $('#item');
  if (!it) {
    el.innerHTML = S.missing.length
      ? `<div class="empty"><h2>Nothing to answer yet</h2><p>${S.missing.length} waiting ${S.missing.length === 1 ? 'item needs' : 'items need'} its question finished by your agent first. In your agent's chat, say "write the review questions".</p></div>`
      : '<div class="empty"><h2>Nothing waits on you</h2></div>';
    S.actions = [];
    return;
  }
  const ask = it.ask;
  const a = it.answer && it.answer.answer !== 'skip' ? it.answer : null;
  const n = ask.choices.length;
  const picked = a?.answer === 'choice' && !a.typed ? a.choice : null;
  const typed = a?.answer === 'choice' && a.typed ? a.choice : '';
  const meta = [['Record', it.source], ['Person', it.person], ['Status', it.status], ['Proof', it.proof], ['Page', it.page_type], ['Read by', it.reading_by], ['Research question', it.question], ['Logged', it.date_logged], ['Ledger line', it.id]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
  const others = it.others;

  el.innerHTML = `
    <div class="blk">
      <div class="kind k-${it.kind}">${KIND_LABEL[it.kind]}</div>
      <h2 class="q">${esc(ask.question)}</h2>
      ${ask.why ? `<p class="why">${esc(ask.why)}</p>` : ''}
    </div>

    ${ask.where || ask.lines.length ? `<div class="blk">
      ${ask.where ? `<p class="where"><b>Where to look:</b> ${markUnclear(ask.where)}</p>` : ''}
      ${ask.lines.length ? `<ol id="lines">${ask.lines.map((l, i) =>
        `<li data-l="${i}" class="${l.box && it.image ? '' : 'nobox'}"><span class="ln">${i + 1}</span><div><div class="lt">${markUnclear(l.text)}</div>${l.en ? `<div class="le">${esc(l.en)}</div>` : ''}</div></li>`).join('')}</ol>` : ''}
    </div>` : ''}
    ${examplesBlock(it)}

    <div class="blk">
    <div class="answers ask">
      ${ask.choices.map((c, i) => `<button type="button" data-c="${i}" class="${picked === c ? 'picked' : ''}"><span class="num">${i + 1}</span>${esc(c)}</button>`).join('')}
      <div class="other ${typed ? 'picked' : ''}"><span class="num">${n + 1}</span><input id="other" type="text" placeholder="Something else" value="${esc(typed)}" autocomplete="off" spellcheck="false"></div>
      <div class="row2">
        <button type="button" id="unsure" class="${a?.answer === 'unsure' ? 'picked' : ''}"><span class="num">${n + 2}</span>Can't tell</button>
        <button type="button" id="copy" title="Copies this item to paste into your agent's chat"><span class="num">${n + 3}</span>Copy for agent</button>
      </div>
    </div>
    <input id="note" type="text" placeholder="Add a note (optional)" value="${esc(a?.note ?? '')}" autocomplete="off">
    ${a ? `<p class="was">You answered <b>${esc(answerLabel(a))}</b>${a.note ? ` — ${esc(a.note)}` : ''}. ${a.submitted ? 'Sent to your agent.' : 'Not sent yet.'} Pick again to change it.</p>` : ''}
    </div>

    ${others.length ? `<div class="blk"><button type="button" id="cmp">${S.compare ? 'Back to this record' : `Compare with ${others.length} other ${others.length === 1 ? 'record' : 'records'} about ${esc(it.person)}`}</button></div>` : ''}

    <details class="blk notes-box">
      <summary>Research notes</summary>
      <dl class="meta">${meta}</dl>
      ${it.verbatim ? `<h3>Ledger reading</h3><blockquote class="verbatim">${markUnclear(it.verbatim)}</blockquote>` : ''}
      ${it.skeptic ? `<h3>Agent's notes</h3><div class="notes">${renderNotes(it.skeptic)}</div>` : ''}
    </details>
  `;
  el.scrollTop = 0;
  $('#cmp')?.addEventListener('click', toggleCompare);
  $('#exBtn')?.addEventListener('click', () => toggleExamples());
  $('#exFind')?.addEventListener('click', findExamples);

  const pick = c => answer('choice', { choice: c });
  const other = () => { const v = $('#other').value.trim(); if (v) pick(v); else $('#other').focus(); };
  el.querySelectorAll('.answers [data-c]').forEach(b => b.addEventListener('click', () => pick(ask.choices[Number(b.dataset.c)])));
  $('#unsure').addEventListener('click', () => answer('unsure'));
  $('#copy').addEventListener('click', copyForAgent);
  $('#other').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); other(); }
    if (e.key === 'Escape') e.target.blur();
  });
  $('#note').addEventListener('keydown', e => { if (e.key === 'Escape' || e.key === 'Enter') e.target.blur(); });
  S.actions = [...ask.choices.map(c => () => pick(c)), () => $('#other').focus(), () => answer('unsure'), copyForAgent];
  el.querySelectorAll('#lines li').forEach(li => {
    const i = Number(li.dataset.l);
    if (li.classList.contains('nobox')) return;
    li.addEventListener('mouseenter', () => setHover(i));
    li.addEventListener('mouseleave', () => setHover(-1));
    li.addEventListener('click', () => toggleStuck(i));
  });
  updateLit();
}

function bookKey(it) { return it.book || 'crops'; }

// Close up on the entry, or the whole page. One button offers whichever isn't showing.
function showView(mode, fit = true) {
  S.view = mode;
  if (fit) eachViewer(x => (mode === 'page' ? x.fitAll() : x.fitBox()));
  const b = $('#tView');
  const label = mode === 'page' ? 'Show close up' : 'Show full page';
  b.dataset.tip = label;
  b.dataset.key = mode === 'page' ? 'B' : '0';
  b.setAttribute('aria-label', label);
  $('#tViewLabel').textContent = mode === 'page' ? 'Close up' : 'Full page';
  $('#iPage').hidden = mode === 'page';
  $('#iClose').hidden = mode !== 'page';
}

function go(i, { keepAdjust = false } = {}) {
  if (!S.items.length) { S.idx = 0; renderList(); renderItem(); clearPanels(); return; }
  S.idx = Math.max(0, Math.min(S.items.length - 1, i));
  const it = S.items[S.idx];
  if (!keepAdjust) S.adjust = cleanAdjust(S.settings.books[bookKey(it)] || defaultAdjust());
  S.hover = -1;
  S.stuck = new Set();
  S.examples = false;
  syncSheet();
  renderList();
  renderItem();
  syncAdjustUI();
  showView('close', false); // each item opens close up
  showItem();
  store.set('agentree.review.at', it.id + ':' + it.kind);
}

function nextUnanswered(from) {
  const n = S.items.length;
  for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (!answered(S.items[i])) return i; }
  return -1;
}

// The item as a message to paste into the agent's chat, to work it out together there.
function copyText(it) {
  const ask = it.ask;
  const out = [
    `Let's work through this review item together (agentree Document Reviewer).`,
    `Ledger line ${it.id} (${KIND_LABEL[it.kind].toLowerCase()}): ${it.person} — ${it.source}`,
    `Image: ${it.imageField || it.crop_name || '(none)'}${it.box ? ` — entry box ${it.box.join(',')}` : ''}`,
  ];
  if (ask) {
    out.push(`Question: ${ask.question}`);
    if (ask.why) out.push(`Why it matters: ${ask.why}`);
    if (ask.where) out.push(`Where: ${ask.where}`);
    if (ask.box) out.push(`Word box: ${ask.box.join(',')}`);
    if (ask.choices.length) out.push(`Choices: ${ask.choices.join(' / ')}`);
    if (ask.lines.length) out.push('Line by line:', ...ask.lines.map((l, i) => `  ${i + 1}. ${l.text}${l.en ? ` — ${l.en}` : ''}`));
  }
  out.push(`As read: ${it.verbatim}`);
  if (it.skeptic) out.push(`Notes: ${it.skeptic.replace(/\s*\n\s*/g, ' ')}`);
  const mine = [$('#other')?.value, $('#note')?.value].filter(Boolean).join(' — ');
  if (mine) out.push(`My thoughts so far: ${mine}`);
  if (S.stuck.size) out.push(`Lines I'm looking at: ${[...S.stuck].sort((x, y) => x - y).map(i => i + 1).join(', ')}`);
  out.push('When we settle it, log my answer on the ledger line as the review-queue skill says.');
  return out.join('\n');
}

async function copyForAgent() {
  const it = S.items[S.idx];
  if (!it) return;
  const text = copyText(it);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    document.body.appendChild(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
  toast("Copied. Paste it into your agent's chat.");
}

async function answer(value, extra = {}) {
  const it = S.items[S.idx];
  if (!it) return;
  const body = { id: it.id, kind: it.kind, answer: value, note: $('#note')?.value || '', ...extra };
  if (!isDefault(S.adjust)) body.adjust = cleanAdjust(S.adjust);
  try {
    const { answer: saved } = await api('/api/answer', body);
    it.answer = saved;
    toast(`Saved: ${answerLabel(saved)}`);
    const n = nextUnanswered(S.idx);
    if (n >= 0) setTimeout(() => go(n), 220); else { renderList(); renderItem(); }
  } catch (e) { toast(e.message, true); }
}

// Send every answer not yet sent to the agent.
async function submit() {
  if (!drafts()) return;
  try {
    const r = await api('/api/submit', {});
    S.watching = r.watching;
    toast(r.watching ? `Sent ${r.submitted} to your agent.` : 'Submitted. Your agent isn\'t watching: in its chat, say “apply my review answers”.', !r.watching);
    await load(true);
    renderItem();
  } catch (e) { toast(e.message, true); }
}

function toggleCompare() {
  const it = S.items[S.idx];
  if (!it || !it.others.some(o => o.image || o.crop)) { if (!S.compare) toast('No other records with images for this person'); S.compare = false; }
  else S.compare = !S.compare;
  if (S.compare) S.examples = false;
  syncSheet();
  renderItem();
  showItem();
}

// Handwriting examples, for comparing letterforms. When the item has none yet, the user can ask the
// agent to find some: it takes the agent a few minutes, so it's only done when asked.
function examplesBlock(it) {
  const n = it.ask.examples.length;
  if (n) return `<div class="blk"><button type="button" id="exBtn" aria-pressed="${S.examples}">${S.examples ? 'Back to the page' : `Compare handwriting: ${n} ${n === 1 ? 'example' : 'examples'} by the same hand`}</button></div>`;
  if (!it.image) return '';
  if (it.examplesAsked === 'wanted') return '<div class="blk exfind"><p class="exwait"><span class="spin" aria-hidden="true"></span>Your agent is finding other words by the same hand. They show here when ready; keep going meanwhile.</p></div>';
  if (it.examplesAsked === 'done') return '<div class="blk exfind"><p class="dim small">Your agent found no other words by this hand in the pages read so far.</p></div>';
  return `<div class="blk exfind">
      <button type="button" id="exFind"><b>Find handwriting examples</b><span class="kbd">H</span></button>
      <p class="dim small">Stuck on a letter? Your agent can look for the same handwriting and letterforms on nearby pages. It takes a few minutes.</p>
    </div>`;
}

async function findExamples() {
  const it = S.items[S.idx];
  if (!it || it.ask.examples.length || it.examplesAsked === 'wanted' || !it.image) return;
  try {
    const r = await api('/api/want-examples', { id: it.id });
    it.examplesAsked = 'wanted';
    keepTyping(renderItem);
    watchExamples();
    if (r.watching) toast('Asked your agent for handwriting examples.');
    else toast('Asked. Your agent isn\'t watching: in its chat, say “find the handwriting examples”.', true);
  } catch (e) { toast(e.message, true); }
}

// H and the toolbar button: show the examples, or ask for them.
function examplesKey() {
  const it = S.items[S.idx];
  if (it?.ask?.examples?.length) toggleExamples(); else findExamples();
}

// Re-render the item without losing what the user is typing.
function keepTyping(f) {
  const other = $('#other')?.value, note = $('#note')?.value, focus = document.activeElement?.id;
  f();
  if (other != null && $('#other')) $('#other').value = other;
  if (note != null && $('#note')) $('#note').value = note;
  if (focus && $(`#${focus}`)) $(`#${focus}`).focus();
}

// While the agent is finding examples, check every few seconds for them.
function watchExamples() {
  clearTimeout(watchExamples.t);
  if (!S.items.some(it => it.examplesAsked === 'wanted')) return;
  watchExamples.t = setTimeout(async () => {
    const was = new Map(S.items.map(it => [`${it.id}:${it.kind}`, it.examplesAsked]));
    try { await load(true); } catch { return; }
    S.items.forEach((it, i) => {
      if (was.get(`${it.id}:${it.kind}`) !== 'wanted' || it.examplesAsked === 'wanted') return;
      const n = it.ask.examples.length;
      if (i === S.idx) { syncSheet(); keepTyping(renderItem); }
      toast(n ? `Handwriting examples ready${i === S.idx ? '. Press H to compare.' : ` for item ${i + 1}.`}` : 'Your agent found no other words by this hand.');
    });
  }, 4000);
}

function toggleExamples(on) {
  const it = S.items[S.idx];
  const has = !!it?.ask?.examples?.length;
  S.examples = has && (on ?? !S.examples);
  if (S.examples) S.compare = false;
  syncSheet();
  renderItem();
  showItem();
}
function syncSheet() {
  const it = S.items[S.idx];
  const b = $('#tEx');
  const has = !!it?.ask?.examples?.length;
  // Only once there are examples to show; asking for them is done from the sidebar.
  b.hidden = !has;
  b.setAttribute('aria-pressed', String(!!S.examples));
  $('#sheetNote').hidden = !S.examples;
  document.body.classList.toggle('sheet', !!S.examples);
}

// ---------- Image adjustments panel ----------

let saveTimer = null;
function setAdjust(a, { save = true } = {}) {
  S.adjust = cleanAdjust(a);
  syncAdjustUI();
  refreshPanels();
  if (save) {
    const it = S.items[S.idx];
    if (!it) return;
    if (isDefault(S.adjust)) delete S.settings.books[bookKey(it)]; else S.settings.books[bookKey(it)] = S.adjust;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => api('/api/settings', S.settings).catch(e => toast(e.message, true)), 500);
  }
}

const SLIDERS = [
  // [field, label, min, max, toSlider, fromSlider, show]
  ['black', 'Black', 0, 254, v => v, v => v, v => v],
  ['white', 'White', 1, 255, v => v, v => v, v => v],
  ['gamma', 'Midtones', -100, 100, g => Math.round(Math.log2(g) * 50), s => Math.pow(2, s / 50), g => g.toFixed(2)],
  ['brightness', 'Brightness', -100, 100, v => v, v => v, v => v],
  ['contrast', 'Contrast', -95, 95, v => v, v => v, v => v],
];

function buildAdjustUI() {
  const box = $('#adjBody');
  box.innerHTML = `
    <div class="seg" id="chan">${CHANNELS.map(c => `<button type="button" data-c="${c}">${{ all: 'Colour', gray: 'Grey', r: 'R', g: 'G', b: 'B' }[c]}</button>`).join('')}</div>
    ${SLIDERS.map(([f, label, min, max]) => `<label class="sl"><span>${label}</span><input type="range" data-f="${f}" min="${min}" max="${max}" step="1"><output data-o="${f}"></output></label>`).join('')}
    <button type="button" id="curveToggle" aria-expanded="false">Curve</button>
    <canvas id="curve" width="440" height="300" title="Drag points. Click to add one; double-click a point to remove it."></canvas>
    <div class="row">
      <button type="button" id="auto" title="Stretch the entry's darkest and lightest parts to full range (A)">Auto</button>
      <button type="button" id="inv" title="Invert (I)">Invert</button>
      <button type="button" id="rst" title="Back to the original (R)">Reset</button>
    </div>
    <div class="row">
      <select id="preset" aria-label="Presets"><option value="">Presets…</option></select>
      <button type="button" id="savePreset">Save as…</button>
    </div>
    <p class="dim small" id="adjNote"></p>`;
  box.querySelectorAll('#chan button').forEach(b => b.addEventListener('click', () => setAdjust({ ...S.adjust, channel: b.dataset.c })));
  box.querySelectorAll('input[type=range]').forEach(inp => inp.addEventListener('input', () => {
    const s = SLIDERS.find(x => x[0] === inp.dataset.f);
    setAdjust({ ...S.adjust, [s[0]]: s[5](Number(inp.value)) });
  }));
  $('#auto').addEventListener('click', auto);
  $('#inv').addEventListener('click', () => setAdjust({ ...S.adjust, invert: !S.adjust.invert }));
  $('#rst').addEventListener('click', () => setAdjust(defaultAdjust()));
  $('#preset').addEventListener('change', e => {
    const p = S.settings.presets[e.target.value];
    if (p) setAdjust(p);
    e.target.value = '';
  });
  $('#savePreset').addEventListener('click', () => {
    const name = prompt('Name this preset (for example "faded ink"):');
    if (!name || !name.trim()) return;
    S.settings.presets[name.trim()] = cleanAdjust(S.adjust);
    api('/api/settings', S.settings).then(() => { syncAdjustUI(); toast(`Saved preset "${name.trim()}"`); }).catch(e => toast(e.message, true));
  });
  bindCurve($('#curve'));
  const setCurve = open => {
    $('#adj').classList.toggle('curve-open', open);
    $('#curveToggle').setAttribute('aria-expanded', String(open));
    store.set('agentree.review.curve', open);
    if (open) drawCurve();
  };
  $('#curveToggle').addEventListener('click', () => setCurve(!$('#adj').classList.contains('curve-open')));
  setCurve(store.get('agentree.review.curve', false));
}

function syncAdjustUI() {
  const a = S.adjust;
  document.querySelectorAll('#chan button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === a.channel)));
  for (const [f, , , , to, , show] of SLIDERS) {
    const inp = document.querySelector(`input[data-f="${f}"]`);
    if (inp && document.activeElement !== inp) inp.value = to(a[f]);
    const o = document.querySelector(`output[data-o="${f}"]`);
    if (o) o.textContent = show(a[f]);
  }
  $('#inv')?.setAttribute('aria-pressed', String(a.invert));
  const sel = $('#preset');
  if (sel) sel.innerHTML = '<option value="">Presets…</option>' + Object.keys(S.settings.presets).map(n => `<option>${esc(n)}</option>`).join('');
  const it = S.items[S.idx];
  const note = $('#adjNote');
  if (note) note.textContent = it ? (isDefault(a) ? 'Original image.' : 'Saved for every page of this record book.') : '';
  $('#adjDot').hidden = isDefault(a);
  $('#tAdj').dataset.tip = 'Adjust image';
  drawCurve();
}

// Counts for the curve's background and for Auto: the entry's box when there is one.
function currentHistogram() {
  const p = S.panels[0];
  const e = p && cache.get(p.key);
  if (!e || !e.smallData) return null;
  const sw = e.small.width, sh = e.small.height;
  const rect = boxPixels(p.box, sw, sh);
  return histogram(e.smallData.data, sw, S.adjust.channel, rect);
}

function auto() {
  const h = currentHistogram();
  if (!h) return;
  setAdjust({ ...S.adjust, ...autoLevels(h) });
  toast('Auto levels from the entry');
}

function drawCurve() {
  const c = $('#curve');
  if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const css = getComputedStyle(document.body);
  ctx.clearRect(0, 0, W, H);
  const h = currentHistogram();
  if (h) {
    let max = 0;
    for (const v of h) max = Math.max(max, Math.log1p(v));
    ctx.fillStyle = css.getPropertyValue('--rule-2');
    for (let v = 0; v < 256; v++) {
      const bh = max ? (Math.log1p(h[v]) / max) * H : 0;
      ctx.fillRect((v / 256) * W, H - bh, W / 256 + 0.5, bh);
    }
  }
  ctx.strokeStyle = css.getPropertyValue('--ink-3');
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(W, 0); ctx.stroke();
  ctx.setLineDash([]);
  const a = S.adjust;
  // Levels marks.
  ctx.fillStyle = css.getPropertyValue('--ink-2');
  ctx.fillRect((a.black / 255) * W - 1, 0, 2, H);
  ctx.fillRect((a.white / 255) * W - 1, 0, 2, H);
  const t = curveTable(a.curve);
  ctx.strokeStyle = css.getPropertyValue('--accent');
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = 0; x < 256; x++) { const px = (x / 255) * W, py = H - (t[x] / 255) * H; x ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  ctx.stroke();
  for (const [x, y] of a.curve) {
    ctx.beginPath();
    ctx.arc((x / 255) * W, H - (y / 255) * H, 9, 0, Math.PI * 2);
    ctx.fillStyle = css.getPropertyValue('--raised');
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function bindCurve(c) {
  let drag = -1;
  const at = e => {
    const r = c.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 255), Math.round((1 - (e.clientY - r.top) / r.height) * 255)];
  };
  const near = (x, y) => S.adjust.curve.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 14);
  c.addEventListener('pointerdown', e => {
    const [x, y] = at(e);
    let i = near(x, y);
    const curve = S.adjust.curve.map(p => [...p]);
    if (i < 0) {
      curve.push([Math.min(254, Math.max(1, x)), Math.min(255, Math.max(0, y))]);
      curve.sort((p, q) => p[0] - q[0]);
      i = curve.findIndex(p => p[0] === Math.min(254, Math.max(1, x)));
      setAdjust({ ...S.adjust, curve });
    }
    drag = i;
    c.setPointerCapture(e.pointerId);
  });
  c.addEventListener('pointermove', e => {
    if (drag < 0) return;
    const [x, y] = at(e);
    const curve = S.adjust.curve.map(p => [...p]);
    const last = curve.length - 1;
    const lo = drag === 0 ? 0 : curve[drag - 1][0] + 1, hi = drag === last ? 255 : curve[drag + 1][0] - 1;
    curve[drag] = [drag === 0 ? 0 : drag === last ? 255 : Math.min(hi, Math.max(lo, x)), Math.min(255, Math.max(0, y))];
    setAdjust({ ...S.adjust, curve }, { save: false });
  });
  const end = () => { if (drag >= 0) { drag = -1; setAdjust(S.adjust); } };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
  c.addEventListener('dblclick', e => {
    const [x, y] = at(e);
    const i = near(x, y);
    if (i > 0 && i < S.adjust.curve.length - 1) setAdjust({ ...S.adjust, curve: S.adjust.curve.filter((_, k) => k !== i) });
  });
}

// ---------- Keys ----------

const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

function setLoupeOn(on) {
  S.loupe.on = on;
  $('#tLoupe').setAttribute('aria-pressed', String(on));
  eachViewer(v => v.draw());
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#help').hidden) { $('#help').hidden = true; return; }
  if (e.key === 'Escape' && document.body.classList.contains('full')) { toggleFull(); return; }
  if (e.key === 'Escape' && S.examples && !typing()) { toggleExamples(false); return; }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); return; }
  if (typing() || e.metaKey || e.ctrlKey) return;
  const v = mainViewer();
  const k = e.key;
  const it = S.items[S.idx];
  if (k === ' ') { e.preventDefault(); if (!S.loupe.held) { S.loupe.held = true; eachViewer(x => x.draw()); } return; }
  if (k === 'o') { if (!S.original) { S.original = true; refreshPanels(); $('#origFlag').hidden = false; } return; }
  if (/^[1-9]$/.test(k) && it) {
    const f = S.actions[Number(k) - 1];
    if (f) { e.preventDefault(); f(); }
    return;
  }
  const act = {
    j: () => go(S.idx + 1), k: () => go(S.idx - 1), ']': () => go(S.idx + 1), '[': () => go(S.idx - 1),
    n: () => { e.preventDefault(); $('#note')?.focus(); },
    m: () => setLoupeOn(!S.loupe.on),
    '0': () => showView('page'), b: () => showView('close'),
    '=': () => v?.zoomBy(1.4), '+': () => v?.zoomBy(1.4), '-': () => v?.zoomBy(1 / 1.4),
    x: () => setMarks({ box: !S.showBox }), w: () => setMarks({ word: !S.showWord }),
    a: auto, i: () => setAdjust({ ...S.adjust, invert: !S.adjust.invert }), r: () => setAdjust(defaultAdjust()),
    g: () => setAdjust({ ...S.adjust, channel: CHANNELS[(CHANNELS.indexOf(S.adjust.channel) + 1) % CHANNELS.length] }),
    e: () => toggleAdj(), c: toggleCompare, f: toggleFull, h: examplesKey, '?': () => { $('#help').hidden = !$('#help').hidden; },
  }[k];
  if (act) act();
});

document.addEventListener('keyup', e => {
  if (e.key === ' ' && S.loupe.held) { S.loupe.held = false; eachViewer(x => x.draw()); }
  if (e.key === 'o' && S.original) { S.original = false; refreshPanels(); $('#origFlag').hidden = true; }
});
window.addEventListener('blur', () => {
  if (S.loupe.held) { S.loupe.held = false; eachViewer(x => x.draw()); }
  if (S.original) { S.original = false; refreshPanels(); $('#origFlag').hidden = true; }
});

function toggleAdj(open) {
  const p = $('#adj');
  const now = open ?? p.classList.contains('closed');
  p.classList.toggle('closed', !now);
  $('#tAdj').setAttribute('aria-pressed', String(now));
  store.set('agentree.review.adj', now);
}

// ---------- Start, and reload when the window comes back (the agent may have applied answers) ----------

async function load(keep = true) {
  const at = keep && S.items[S.idx] ? `${S.items[S.idx].id}:${S.items[S.idx].kind}` : store.get('agentree.review.at', '');
  const data = await api('/api/queue');
  S.settings = { books: {}, presets: {}, ...data.settings };
  const before = S.items.map(it => `${it.id}:${it.kind}`).join();
  S.items = data.items;
  S.missing = data.missing || [];
  S.watching = !!data.watching;
  document.title = data.project ? `Document Reviewer · ${data.project}` : 'Document Reviewer';
  const i = S.items.findIndex(it => `${it.id}:${it.kind}` === at);
  watchExamples();
  if (keep && before === S.items.map(it => `${it.id}:${it.kind}`).join() && S.panels.length) {
    // Same queue: only the answers may have changed.
    renderList();
    return;
  }
  const first = S.items.findIndex(it => !answered(it));
  go(i >= 0 ? i : Math.max(0, first));
}

// ---------- Talking it through: the agent sees what you're looking at, and can point things out ----------

// A short description of the image adjustments, for the agent.
function adjustSummary(a) {
  if (isDefault(a)) return '';
  const c = cleanAdjust(a), d = defaultAdjust(), out = [];
  if (c.channel !== 'all') out.push({ gray: 'grey', r: 'red channel', g: 'green channel', b: 'blue channel' }[c.channel]);
  if (c.black !== d.black || c.white !== d.white) out.push(`levels ${c.black}–${c.white}`);
  if (c.gamma !== 1) out.push(`midtones ${c.gamma.toFixed(2)}`);
  if (c.brightness) out.push(`brightness ${c.brightness}`);
  if (c.contrast) out.push(`contrast ${c.contrast}`);
  if (c.curve.length > 2) out.push('curve');
  if (c.invert) out.push('inverted');
  return out.join(', ');
}

// Tell the server what's on screen whenever it changes (checked about once a second).
function reportView() {
  let last = '';
  setInterval(() => {
    const it = S.items[S.idx];
    if (!it) return;
    const r = mainViewer()?.visibleRect();
    const v = {
      id: it.id, kind: it.kind,
      stuck: [...S.stuck].sort((a, b) => a - b).map(i => i + 1),
      hover: S.hover >= 0 ? S.hover + 1 : null,
      rect: r ? r.map(x => Math.round(x * 1000) / 1000) : null,
      mode: S.examples ? 'examples' : S.compare ? 'compare' : 'page',
      adjust: adjustSummary(S.adjust) || null,
      loupe: S.loupe.on ? `${S.loupe.zoom.toFixed(1)}×` : null,
    };
    const sig = JSON.stringify(v);
    if (sig === last) return;
    last = sig;
    api('/api/view', v).catch(() => { last = ''; });
  }, 900);
}

// A note from the agent across the top of the scan.
function agentSay(text) {
  const n = $('#agentNote');
  if (!text) { n.hidden = true; return; }
  $('#agentText').textContent = text;
  n.hidden = false;
}

// The agent points at something (review.mjs show): go to the item, switch view, light lines, zoom.
function handleShow(cmd) {
  let i = S.idx;
  if (cmd.id) {
    i = S.items.findIndex(it => it.id === cmd.id && (!cmd.kind || it.kind === cmd.kind));
    if (i < 0) { toast(`${cmd.id} isn't in the Document Reviewer (its question isn't complete).`, true); return; }
    if (i !== S.idx) go(i);
  }
  const it = S.items[S.idx];
  // Remember it, so clicking the note brings the user back here.
  if (it) S.lastShow = { ...cmd, id: it.id, kind: it.kind };
  if (cmd.mode === 'examples') toggleExamples(true);
  else if (cmd.mode === 'compare' && !S.compare) toggleCompare();
  else if (cmd.mode === 'page' && (S.compare || S.examples)) { S.compare = false; toggleExamples(false); }
  let region = cmd.box || null;
  if (cmd.lines?.length && it) {
    S.stuck = new Set(cmd.lines.map(n => n - 1).filter(n => n < it.ask.lines.length));
    updateLit();
    $(`#lines li[data-l="${Math.min(...S.stuck)}"]`)?.scrollIntoView({ block: 'nearest' });
    if (!region) {
      const bs = [...S.stuck].map(n => it.ask.lines[n]?.box).filter(Boolean);
      if (bs.length) region = [Math.min(...bs.map(b => b[0])), Math.min(...bs.map(b => b[1])), Math.max(...bs.map(b => b[2])), Math.max(...bs.map(b => b[3]))];
    }
  }
  if (cmd.zoom) showView(cmd.zoom);
  agentSay(cmd.say || '');
  // Wait for the scan to load, then zoom to the region and mark it.
  let tries = 0;
  const apply = () => {
    const v = mainViewer();
    if (!v?.img) { if (tries++ < 40) setTimeout(apply, 150); return; }
    v.marks.point = cmd.box || null;
    if (region) v.showRegion(region); else v.draw();
  };
  if (region || cmd.box) apply();
}

function listenForShow() {
  let es;
  const open = () => {
    es = new EventSource(`/api/events?t=${encodeURIComponent(TOKEN)}`);
    es.onmessage = async e => {
      try {
        const cmd = JSON.parse(e.data);
        // Examples the agent has just saved: fetch them first.
        if (cmd.mode === 'examples') await load(true).catch(() => {});
        handleShow(cmd);
      } catch { /* bad message */ }
    };
    es.onerror = () => { es.close(); setTimeout(open, 3000); };
  };
  open();
}

// Toolbar tooltips: the button's name and its key, centred under the button, clear of the toolbar.
function bindTips() {
  const tip = $('#tip');
  let on = null;
  const show = b => {
    on = b;
    tip.innerHTML = `${esc(b.dataset.tip)}${b.dataset.key ? ` <kbd>${esc(b.dataset.key)}</kbd>` : ''}`;
    tip.hidden = false;
    const r = b.getBoundingClientRect(), bar = $('#toolbar').getBoundingClientRect(), w = tip.offsetWidth;
    tip.style.top = `${bar.bottom + 8}px`;
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  };
  const hide = () => { on = null; tip.hidden = true; };
  document.querySelectorAll('.tb[data-tip]').forEach(b => {
    b.addEventListener('mouseenter', () => show(b));
    b.addEventListener('mouseleave', hide);
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) show(b); });
    b.addEventListener('blur', hide);
    // The label can change on click (full screen, full page / close up): show the new one.
    b.addEventListener('click', () => setTimeout(() => { if (on === b) show(b); }, 0));
  });
}

function start() {
  // A new link from review.mjs differs only after "#", which doesn't reload the page: reload it.
  window.addEventListener('hashchange', () => location.reload());
  if (!TOKEN) {
    document.body.innerHTML = '<p style="padding:24px">Open this page from the link <code>review.mjs</code> prints.</p>';
    return;
  }
  buildAdjustUI();
  toggleAdj(store.get('agentree.review.adj', false));
  $('#tAdj').addEventListener('click', () => toggleAdj());
  $('#tLoupe').addEventListener('click', () => setLoupeOn(!S.loupe.on));
  $('#tView').addEventListener('click', () => showView(S.view === 'page' ? 'close' : 'page'));
  $('#tEntry').addEventListener('click', () => setMarks({ box: !S.showBox }));
  $('#tWord').addEventListener('click', () => setMarks({ word: !S.showWord }));
  const m = store.get('agentree.review.marks', {});
  setMarks({ box: m.box !== false, word: m.word !== false });
  $('#tZin').addEventListener('click', () => mainViewer()?.zoomBy(1.4));
  $('#tZout').addEventListener('click', () => mainViewer()?.zoomBy(1 / 1.4));
  $('#tKeys').addEventListener('click', () => { $('#help').hidden = !$('#help').hidden; });
  $('#help').addEventListener('click', e => { if (e.target.id === 'help') $('#help').hidden = true; });
  $('#queue').addEventListener('click', e => {
    const a = e.target.closest('[data-i]');
    if (!a) return;
    e.preventDefault();
    go(Number(a.dataset.i));
  });
  $('#qPrev').addEventListener('click', () => go(S.idx - 1));
  $('#qNext').addEventListener('click', () => go(S.idx + 1));
  $('#qAll').addEventListener('click', () => toggleQueueList());
  $('#submit').addEventListener('click', submit);
  toggleQueueList(store.get('agentree.review.qlist', false));
  $('#tFull').addEventListener('click', toggleFull);
  $('#tEx').addEventListener('click', examplesKey);
  bindTips();
  reportView();
  listenForShow();
  $('#agentClose').addEventListener('click', e => { e.stopPropagation(); agentSay(''); });
  // Clicking the note goes back to what the agent pointed at.
  $('#agentNote').addEventListener('click', () => { if (S.lastShow) handleShow(S.lastShow); });
  document.addEventListener('fullscreenchange', syncFull);
  document.addEventListener('webkitfullscreenchange', syncFull);
  load(false).catch(e => toast(e.message, true));
  window.addEventListener('focus', () => load(true).catch(() => toast("The review server has stopped. Start it again from your agent's chat.", true)));
}

start();
