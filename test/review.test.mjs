import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../lib/config.mjs';
import {
  parseBox, localImage, localCrop, readAnswers, pendingAnswers, checkAnswer, addAnswer, buildItems, bookOf,
  answersFile, formatAnswer, archiveIndex, nameKey, missingAsks, askGaps, setAsk,
  readAnswerLog, submitAnswers, markSeen, unseenSubmit, unseenRequests, setExamples,
} from '../lib/review.mjs';
import { createReviewServer, buildPage, projectName, sessionFile, isWatching } from '../lib/reviewserver.mjs';
import { defaultAdjust, cleanAdjust, isDefault, buildLUT, curveTable, applyLUT, histogram, autoLevels } from '../review/adjust.js';
import { fitTransform, zoomAround, contextRect, clampLoupe, lineAt } from '../review/view.js';
import { esc, markUnclear, renderNotes } from '../review/text.js';

const BIN = fileURLToPath(new URL('../bin/review.mjs', import.meta.url));

// A made-up project: three Rossi lines waiting on the user, one with an archived image and a crop.
function project() {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-review-'));
  writeFileSync(join(dir, 'agentree.json'), '{}');
  mkdirSync(join(dir, 'research/archive/antenati/vol1'), { recursive: true });
  mkdirSync(join(dir, 'research/crops'), { recursive: true });
  writeFileSync(join(dir, 'research/archive/antenati/vol1/vol1-3.jpg'), 'JPEGDATA');
  writeFileSync(join(dir, 'research/crops/l2.jpg'), 'CROP');
  const ask = {
    question: 'Is this Pietro?', choices: ['Pietro', 'Dietro'], where: 'Line 1, after "di"', box: '0.3,0.2,0.4,0.25',
    lines: [{ text: 'Anna figlia di [?]ietro Rossi', en: 'Anna, daughter of Pietro Rossi', box: '0.1,0.2,0.5,0.25' }],
  };
  const L = (id, extra) => JSON.stringify({ id, date_logged: '2026-01-0' + id.slice(-1), person: 'Anna Rossi', source: `Town X births, act ${id}`, verbatim: 'Anna figlia di [?]ietro Rossi', status: 'lead', on_tree: false, ask, ...extra });
  writeFileSync(join(dir, 'research/ledger.jsonl'), [
    L('L1', { status: 'confirmed', on_tree: true, review: 'pending', image: 'Antenati vol1 image 3; archive/antenati/vol1/vol1-3.jpg', box: '0.1,0.2,0.5,0.4' }),
    L('L2', { needs_user: 'judgement', crop: 'l2.jpg', skeptic: '| Test | Result |\n|---|---|\n| Timeline | pass |' }),
    L('L3', { needs_user: 'reading', image: 'archive/antenati/vol1/missing.jpg' }),
    L('L4', { status: 'rejected' }),
    L('L5', { needs_user: 'reading', ask: undefined }),
  ].join('\n') + '\n');
  return { dir, config: loadConfig(join(dir, 'agentree.json')) };
}

test('parseBox takes a string or a list of fractions', () => {
  assert.deepEqual(parseBox('0.1,0.2,0.5,0.4'), [0.1, 0.2, 0.5, 0.4]);
  assert.deepEqual(parseBox([0, 0, 1, 1]), [0, 0, 1, 1]);
  assert.equal(parseBox('0.5,0.2,0.1,0.4'), null);
  assert.equal(parseBox('1,2,3'), null);
  assert.equal(parseBox(undefined), null);
});

test('localImage finds the archive file named in the free-text image field; localCrop looks in crops', () => {
  const { dir, config } = project();
  const want = join(dir, 'research/archive/antenati/vol1/vol1-3.jpg');
  assert.equal(localImage('Antenati vol1 image 3; archive/antenati/vol1/vol1-3.jpg', config.paths, dir), want);
  assert.equal(localImage('antenati/vol1/vol1-3.jpg', config.paths, dir), want);
  assert.equal(localImage(want, config.paths, dir), want);
  assert.equal(localImage('https://example.org/ark:/1/2', config.paths, dir), null);
  assert.equal(localImage('archive/antenati/vol1/missing.jpg', config.paths, dir), null);
  assert.equal(localCrop('l2.jpg', config.paths, dir), join(dir, 'research/crops/l2.jpg'));
  assert.equal(localCrop('nope.jpg', config.paths, dir), null);
  assert.equal(bookOf(want, config.paths.archive), 'antenati/vol1');
});

test('archive index: short names, padded numbers, "film N image N" and ARK ids find the archived file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-idx-'));
  const arch = join(dir, 'archive');
  mkdirSync(join(arch, 'familysearch/123'), { recursive: true });
  mkdirSync(join(arch, 'familysearch/by-ark'), { recursive: true });
  mkdirSync(join(arch, 'antenati/town-x-1871'), { recursive: true });
  writeFileSync(join(arch, 'familysearch/123/123-4.jpg'), 'x');
  writeFileSync(join(arch, 'familysearch/123/123-5.jpg'), 'x');
  writeFileSync(join(arch, 'familysearch/123/images.txt'), 'ark:/61903/3:1:AAAA-BBB-CC1\nhttps://www.familysearch.org/ark:/61903/3:1:AAAA-BBB-CC2\n\n\n3:1:AAAA-BBB-CC5\n');
  writeFileSync(join(arch, 'familysearch/by-ark/3_1_ZZZZ-YYY-XXX-1.jpg'), 'x');
  writeFileSync(join(arch, 'antenati/town-x-1871/tx1871-23.jpg'), 'x');
  const paths = { archive: arch, ledger: join(dir, 'research/ledger.jsonl'), crops: join(dir, 'crops') };
  const index = archiveIndex(arch);
  const at = f => localImage(f, paths, dir, index);
  assert.equal(at('123-0004'), join(arch, 'familysearch/123/123-4.jpg'));
  assert.equal(at('archive 123-0004.jpg'), join(arch, 'familysearch/123/123-4.jpg'));
  assert.equal(at('FS film 123 img 5, act 2'), join(arch, 'familysearch/123/123-5.jpg'));
  assert.equal(at('ARK 3:1:AAAA-BBB-CC5'), join(arch, 'familysearch/123/123-5.jpg'));
  assert.equal(at('https://www.familysearch.org/ark:/61903/3:1:ZZZZ-YYY-XXX-1'), join(arch, 'familysearch/by-ark/3_1_ZZZZ-YYY-XXX-1.jpg'));
  assert.equal(at('Antenati image 23; tx1871-023.jpg'), join(arch, 'antenati/town-x-1871/tx1871-23.jpg'));
  assert.equal(at('123-0009'), null);
  assert.equal(nameKey('Tx1871-0023'), 'tx1871-23');
});

test('items: the queue in order, with file keys, boxes, other lines about the person, and the last answer', () => {
  const { dir, config } = project();
  const { entries } = { entries: readFileSync(config.paths.ledger, 'utf8').trim().split('\n').map(l => JSON.parse(l)) };
  const answers = [{ id: 'L2', kind: 'judgement', answer: 'lead' }, { id: 'L2', kind: 'judgement', answer: 'confirm' }];
  const { items, files, missing } = buildItems(entries, answers, config.paths, dir);
  assert.deepEqual(items.map(i => `${i.kind}:${i.id}`), ['review:L1', 'judgement:L2', 'reading:L3']);
  // A waiting line with no question isn't shown; it's counted.
  assert.deepEqual(missing, [{ kind: 'reading', id: 'L5', person: 'Anna Rossi', gaps: ['no question'] }]);
  assert.deepEqual(missingAsks(entries), missing);
  assert.deepEqual(items[0].box, [0.1, 0.2, 0.5, 0.4]);
  assert.equal(files.get(items[0].image), join(dir, 'research/archive/antenati/vol1/vol1-3.jpg'));
  assert.equal(items[0].book, 'antenati/vol1');
  assert.equal(files.get(items[1].crop), join(dir, 'research/crops/l2.jpg'));
  assert.equal(items[1].answer.answer, 'confirm');
  assert.equal(items[2].image, null);
  assert.deepEqual(items[0].others.map(o => o.id), ['L2', 'L3', 'L4', 'L5']);
  // Keys stay the same from one load to the next.
  assert.equal(buildItems(entries, [], config.paths, dir).items[0].image, items[0].image);
});

test('a judgement call with no ask is for chat: the page and missing skip it', () => {
  const entries = [
    { id: 'L1', person: 'Vito Rossi', status: 'lead', needs_user: 'judgement' },
    { id: 'L2', person: 'Vito Rossi', status: 'lead', needs_user: 'reading' },
  ];
  assert.deepEqual(missingAsks(entries).map(m => m.id), ['L2']);
  assert.deepEqual(buildItems(entries, [], { archive: '/nonexistent' }, '/').missing.map(m => m.id), ['L2']);
});

test('checkAnswer: kind, line and answer must fit; readings need words', () => {
  const entries = [{ id: 'L1' }];
  assert.equal(checkAnswer({ id: 'L1', kind: 'review', answer: 'holds', note: '  fine ' }, entries).note, 'fine');
  assert.equal(checkAnswer({ id: 'L1', kind: 'reading', answer: 'reading', reading: ' Pietro ' }, entries).reading, 'Pietro');
  assert.throws(() => checkAnswer({ id: 'L9', kind: 'review', answer: 'holds' }, entries), /no ledger line L9/);
  assert.throws(() => checkAnswer({ id: 'L1', kind: 'review', answer: 'confirm' }, entries), /holds, wrong/);
  assert.throws(() => checkAnswer({ id: 'L1', kind: 'reading', answer: 'reading', reading: ' ' }, entries), /needs the words/);
  assert.throws(() => checkAnswer({ id: 'L1', kind: 'other', answer: 'x' }, entries), /kind/);
});

test('askGaps: every question needs where and boxed lines; a reading also needs the word box', () => {
  const lines = [{ text: 'x', box: '0.1,0.1,0.9,0.2' }];
  const full = { question: 'Q?', choices: [], where: 'Line 1', box: '0.2,0.1,0.3,0.2', lines };
  assert.deepEqual(askGaps('reading', { ask: full }), []);
  assert.deepEqual(askGaps('judgement', { ask: { ...full, box: undefined } }), []);
  assert.deepEqual(askGaps('reading', { ask: { ...full, box: undefined } }), ['word box']);
  assert.deepEqual(askGaps('review', { ask: { question: 'Q?', choices: [] } }), ['where', 'lines']);
  assert.deepEqual(askGaps('review', { ask: { ...full, lines: [{ text: 'x' }] } }), ['line boxes']);
  assert.deepEqual(askGaps('reading', {}), ['no question']);
});

test('a line with an ask takes a picked or typed choice, or unsure', () => {
  const entries = [{ id: 'L1', ask: { question: 'Anna or Agata?', choices: ['Anna', 'Agata'] } }];
  const p = checkAnswer({ id: 'L1', kind: 'reading', answer: 'choice', choice: 'Agata' }, entries);
  assert.deepEqual([p.choice, p.typed, p.question], ['Agata', undefined, 'Anna or Agata?']);
  const t = checkAnswer({ id: 'L1', kind: 'reading', answer: 'choice', choice: ' Agnese ' }, entries);
  assert.deepEqual([t.choice, t.typed], ['Agnese', true]);
  assert.equal(checkAnswer({ id: 'L1', kind: 'judgement', answer: 'unsure' }, entries).answer, 'unsure');
  assert.throws(() => checkAnswer({ id: 'L1', kind: 'reading', answer: 'reading', reading: 'x' }, entries), /choice, unsure/);
  assert.throws(() => checkAnswer({ id: 'L1', kind: 'reading', answer: 'choice', choice: '' }, entries), /needs the words/);
  assert.equal(formatAnswer(t), 'L1  reading: choice  asked: "Anna or Agata?"  typed: "Agnese"');
});

test('items carry the ask with parsed boxes', () => {
  const { dir, config } = project();
  const entries = [{ id: 'L1', person: 'Anna Rossi', needs_user: 'reading', ask: { question: 'Q?', choices: ['A'], where: 'Line 1', box: '0.4,0.5,0.5,0.55',
    examples: [{ image: 'archive/antenati/vol1/vol1-3.jpg', box: '0.1,0.1,0.2,0.15', label: 'his A' }, { image: 'nowhere.jpg', box: '0.1,0.1,0.2,0.15', label: 'gone' }], lines: [{ text: 'Die 3', en: 'On the 3rd', box: [0.1, 0.4, 0.9, 0.44] }, { text: 'x', box: '0.1,0.44,0.9,0.48' }] } }];
  const { items: [it], files } = buildItems(entries, [], config.paths, dir);
  assert.deepEqual(it.ask.box, [0.4, 0.5, 0.5, 0.55]);
  assert.equal(files.get(it.ask.examples[0].image), join(dir, 'research/archive/antenati/vol1/vol1-3.jpg'));
  assert.deepEqual([it.ask.examples[0].label, it.ask.examples[0].box], ['his A', [0.1, 0.1, 0.2, 0.15]]);
  assert.equal(it.ask.examples[1].image, null);
  assert.deepEqual(it.ask.lines.map(l => [l.text, l.en, l.box]), [['Die 3', 'On the 3rd', [0.1, 0.4, 0.9, 0.44]], ['x', '', [0.1, 0.44, 0.9, 0.48]]]);
});

test('pendingAnswers: newest per item, only items still waiting, skips left out', () => {
  const entries = [
    { id: 'L1', review: 'pending', on_tree: true }, { id: 'L2', needs_user: 'reading' }, { id: 'L3' }, { id: 'L4', needs_user: 'judgement' },
  ];
  const answers = [
    { id: 'L2', kind: 'reading', answer: 'unsure' },
    { id: 'L1', kind: 'review', answer: 'holds' },
    { id: 'L2', kind: 'reading', answer: 'reading', reading: 'Pietro' },
    { id: 'L3', kind: 'review', answer: 'wrong' }, // already applied: L3 is no longer queued
    { id: 'L4', kind: 'judgement', answer: 'skip' },
  ];
  assert.deepEqual(pendingAnswers(entries, answers).map(formatAnswer), [
    'L1  review: holds',
    'L2  reading: reading  reading: "Pietro"',
  ]);
});

test('submit: answers above the last submit are sent, the rest are drafts; seen marks a submit read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-ans-'));
  const f = join(dir, 'a.jsonl');
  const entries = [{ id: 'L1', needs_user: 'reading' }, { id: 'L2', needs_user: 'reading' }];
  addAnswer(f, { id: 'L1', kind: 'reading', answer: 'reading', reading: 'Pietro' });
  assert.equal(unseenSubmit(readAnswerLog(f)), false);
  assert.deepEqual(pendingAnswers(entries, readAnswers(f)), []);
  submitAnswers(f);
  addAnswer(f, { id: 'L2', kind: 'reading', answer: 'unsure' });
  const log = readAnswerLog(f);
  assert.deepEqual(log.answers.map(a => a.submitted), [true, false]);
  assert.deepEqual(pendingAnswers(entries, log.answers).map(a => a.id), ['L1']);
  assert.deepEqual(pendingAnswers(entries, log.answers, { drafts: true }).map(a => a.id), ['L2']);
  assert.equal(unseenSubmit(log), true);
  markSeen(f, log.lastSubmit);
  assert.equal(unseenSubmit(readAnswerLog(f)), false);
});

test('readAnswers skips bad lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentree-ans-'));
  const f = join(dir, 'a.jsonl');
  assert.deepEqual(readAnswers(f), []);
  addAnswer(f, { id: 'L1', kind: 'review', answer: 'holds' });
  writeFileSync(f, readFileSync(f, 'utf8') + 'not json\n{}\n');
  assert.equal(readAnswers(f).length, 1);
});

test('adjust: the default table changes nothing; levels, invert, gamma and curves do what they say', () => {
  const id = buildLUT(defaultAdjust());
  assert.ok(id.every((v, i) => v === i));
  assert.ok(isDefault({}));
  const lv = buildLUT({ black: 50, white: 200 });
  assert.equal(lv[50], 0); assert.equal(lv[200], 255); assert.equal(lv[10], 0); assert.equal(lv[125], 128);
  const inv = buildLUT({ invert: true });
  assert.equal(inv[0], 255); assert.equal(inv[255], 0);
  assert.ok(buildLUT({ gamma: 2 })[64] > 64);
  assert.ok(buildLUT({ contrast: 50 })[64] < 64);
  const c = curveTable([[0, 0], [128, 200], [255, 255]]);
  assert.equal(c[0], 0); assert.equal(c[128], 200); assert.equal(c[255], 255);
  for (let i = 1; i < 256; i++) assert.ok(c[i] >= c[i - 1], 'rising points give a rising curve');
  assert.deepEqual(cleanAdjust({ black: 300, white: -4, curve: 'x', channel: 'z' }).curve, [[0, 0], [255, 255]]);
  assert.equal(cleanAdjust({ black: 300 }).black, 254);
  assert.equal(cleanAdjust({ channel: 'z' }).channel, 'all');
});

test('adjust: one channel turns the picture grey from that channel; histogram and auto-levels', () => {
  const src = new Uint8ClampedArray([200, 100, 50, 255, 10, 20, 30, 128]);
  const dst = new Uint8ClampedArray(8);
  applyLUT(src, dst, buildLUT({}), 'b');
  assert.deepEqual([...dst], [50, 50, 50, 255, 30, 30, 30, 128]);
  applyLUT(src, dst, buildLUT({ invert: true }), 'all');
  assert.deepEqual([...dst.slice(0, 4)], [55, 155, 205, 255]);
  // A 4×1 image; count only the right half.
  const img = new Uint8ClampedArray([0, 0, 0, 255, 10, 10, 10, 255, 100, 100, 100, 255, 200, 200, 200, 255]);
  const h = histogram(img, 4, 'gray', [2, 0, 4, 1]);
  assert.equal(h[100] + h[200], 2);
  assert.equal(h[0], 0);
  assert.deepEqual(autoLevels(h, 0), { black: 100, white: 200 });
  assert.deepEqual(autoLevels(new Uint32Array(256)), { black: 0, white: 255 });
});

test('view: fit, zoom around a point, context around the box, loupe limits', () => {
  const t = fitTransform(800, 600, [0, 0, 400, 300]);
  assert.equal(t.scale, 2); assert.equal(t.tx, 0); assert.equal(t.ty, 0);
  const z = zoomAround({ scale: 1, tx: 0, ty: 0 }, 2, 100, 50);
  assert.deepEqual(z, { scale: 2, tx: -100, ty: -50 }); // the point under (100, 50) stays put
  assert.equal(zoomAround({ scale: 1, tx: 0, ty: 0 }, 100, 0, 0, 0, 4).scale, 4);
  const r = contextRect([0.4, 0.4, 0.6, 0.5], 1000, 1000);
  assert.ok(r[0] < 400 && r[1] < 400 && r[2] > 600 && r[3] > 500);
  assert.deepEqual(contextRect(null, 10, 20), [0, 0, 10, 20]);
  // One word on a spread: the tight fit keeps the word most of the view; the entry fit doesn't.
  const word = [0.73, 0.52, 0.78, 0.53];
  const tw = contextRect(word, 2000, 2500, true), ew = contextRect(word, 2000, 2500);
  assert.ok(tw[0] < 1460 && tw[2] > 1560 && tw[1] < 1300 && tw[3] > 1325);
  assert.ok((tw[3] - tw[1]) < 25 * 2 && (ew[3] - ew[1]) > 25 * 3);
  assert.deepEqual(clampLoupe({ zoom: 99, size: 5 }), { zoom: 16, size: 120 });
  assert.deepEqual(clampLoupe({}), { zoom: 3, size: 260 });
  const lines = [[0.1, 0.40, 0.9, 0.45], null, [0.1, 0.44, 0.9, 0.50]];
  assert.equal(lineAt(lines, [0.5, 0.42]), 0);
  assert.equal(lineAt(lines, [0.5, 0.448]), 2); // in both: the nearer middle wins
  assert.equal(lineAt(lines, [0.95, 0.42]), -1);
  assert.equal(lineAt(lines, null), -1);
});

test('text: escaping, unclear marks, notes with a test table', () => {
  assert.equal(esc('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;');
  assert.equal(markUnclear('[?]ietro <x>'), '<mark class="unclear">[?]</mark>ietro &lt;x&gt;');
  const html = renderNotes('Who says what.\n\n| Test | Result | Evidence |\n|---|---|---|\n| Timeline | pass | fits |\n| Same name | fail | two Annas |\n\n- one\n- **two**');
  assert.match(html, /<p>Who says what.<\/p>/);
  assert.match(html, /<th>Test<\/th>/);
  assert.match(html, /<td class="pass">pass<\/td>/);
  assert.match(html, /<td class="fail">fail<\/td>/);
  assert.match(renderNotes('| a | b |\n|---|---|\n| Nothing contradicts | no |'), /<td class="">Nothing contradicts<\/td><td class="fail">no<\/td>/);
  assert.match(html, /<li><b>two<\/b><\/li>/);
  assert.doesNotMatch(renderNotes('<script>'), /<script>/);
});

test('projectName: the folder above .claude', () => {
  assert.equal(projectName('/x/rossi-family/.claude'), 'rossi-family');
  assert.equal(projectName('/x/rossi-family'), 'rossi-family');
});

test('the page is one file whose script parses', () => {
  const html = buildPage();
  const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Script(js));
  assert.doesNotMatch(js, /^import /m);
  assert.doesNotMatch(js, /^export /m);
});

async function withServer(config, f) {
  const { server, token } = createReviewServer(config, { token: 'tok' });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await f(base, token); } finally { server.close(); }
}

test('server: needs the token, serves only ledger images, saves answers and settings', async () => {
  const { dir, config } = project();
  await withServer(config, async (base, token) => {
    const page = await fetch(base + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Document Reviewer/);
    assert.equal((await fetch(base + '/api/queue')).status, 403);
    const q = await (await fetch(base + '/api/queue', { headers: { 'x-token': token } })).json();
    assert.equal(q.items.length, 3);
    const img = await fetch(`${base}/file/${q.items[0].image}?t=${token}`);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.equal(await img.text(), 'JPEGDATA');
    assert.equal((await fetch(`${base}/file/${q.items[0].image}`)).status, 403);
    assert.equal((await fetch(`${base}/file/0000000000000000?t=${token}`)).status, 404);
    assert.equal((await fetch(`${base}/file/..%2F..%2Fagentree.json?t=${token}`)).status, 404);

    const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'x-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const ok = await post('/api/answer', { id: 'L1', kind: 'review', answer: 'choice', choice: 'Dietro', note: 'other Anna', adjust: { invert: true } });
    assert.equal(ok.status, 200);
    const bad = await post('/api/answer', { id: 'L1', kind: 'review', answer: 'confirm' });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /choice, unsure/);
    const saved = readAnswers(answersFile(config.paths));
    assert.equal(saved.length, 1);
    assert.deepEqual([saved[0].id, saved[0].choice, saved[0].note, saved[0].adjust.invert], ['L1', 'Dietro', 'other Anna', true]);
    const q2 = await (await fetch(base + '/api/queue', { headers: { 'x-token': token } })).json();
    assert.equal(q2.items[0].answer.choice, 'Dietro');
    assert.equal(q2.missing.length, 1);

    assert.equal((await post('/api/settings', { books: { 'antenati/vol1': { invert: true } }, presets: {} })).status, 200);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'research/review-settings.json'), 'utf8')).books, { 'antenati/vol1': { invert: true } });

    // Another site's page reaching the server by a different host name is refused.
    const status = await new Promise((resolve, reject) => {
      const req = request(base + '/', { headers: { host: 'evil.example' } }, res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 403);
  });
});

test('talking it through: the page reports what it shows, view reads it, show reaches the open page', async () => {
  const { dir, config } = project();
  const { server, token } = createReviewServer(config, { token: 'tok' });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  writeFileSync(sessionFile(config.paths), JSON.stringify({ port, token, pid: process.pid }));
  const cli = (...a) => new Promise(resolve => {
    const p = spawn(process.execPath, [BIN, ...a], { cwd: dir });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('close', status => resolve({ status, out: out.trim(), err: err.trim() }));
  });
  try {
    assert.equal((await cli('view')).out, 'The Document Reviewer is running but not open in a browser.');
    // An open page listening for "show".
    const ev = await fetch(`http://127.0.0.1:${port}/api/events?t=${token}`);
    const reader = ev.body.getReader();
    const shown = await cli('show', 'L3', '--lines', '1', '--say', 'Look at the first letter');
    assert.equal(shown.out, 'Shown in the Document Reviewer.', shown.err);
    let got = '';
    while (!got.includes('data:')) got += new TextDecoder().decode((await reader.read()).value);
    assert.deepEqual(JSON.parse(got.match(/data: (.*)\n/)[1]), { id: 'L3', lines: [1], say: 'Look at the first letter' });
    // The page says what it shows; view describes it.
    await fetch(`http://127.0.0.1:${port}/api/view`, { method: 'POST', headers: { 'x-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'L1', kind: 'review', stuck: [1], hover: null, rect: [0.1, 0.2, 0.5, 0.4], mode: 'examples', adjust: 'blue channel' }) });
    const v = (await cli('view')).out;
    assert.match(v, /^Looking at L1 \(review\): Is this Pietro\?/);
    assert.match(v, /Image: .*vol1-3\.jpg/);
    assert.match(v, /Lit \(clicked\): line 1: Anna figlia di \[\?\]ietro Rossi — Anna, daughter of Pietro Rossi/);
    assert.match(v, /Zoomed to: 0\.100,0\.200,0\.500,0\.400/);
    assert.match(v, /Showing: handwriting examples/);
    assert.match(v, /Image adjusted: blue channel/);
    assert.match((await cli('show', '--box', '1,2')).err, /--box must be/);
    reader.cancel();
  } finally {
    server.endStreams();
    server.close();
    unlinkSync(sessionFile(config.paths));
  }
  assert.match((await cli('view')).err, /isn't running/);
});

test('wait ends when the user presses Submit, and the page knows the agent is watching', async () => {
  const { dir, config } = project();
  await withServer(config, async (base, token) => {
    const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'x-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(r => r.json());
    assert.deepEqual(await post('/api/submit', {}), { submitted: 0, watching: false });
    await post('/api/answer', { id: 'L3', kind: 'reading', answer: 'choice', choice: 'Pietro' });
    const p = spawn(process.execPath, [BIN, 'wait'], { cwd: dir });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    const ended = new Promise(r => p.on('close', r));
    try {
      // Watching once wait has started; nothing printed before Submit.
      for (let i = 0; i < 50 && !isWatching(config.paths); i++) await new Promise(r => setTimeout(r, 50));
      assert.equal(out, '');
      assert.deepEqual(await post('/api/submit', {}), { submitted: 1, watching: true });
      assert.equal(await ended, 0);
      assert.match(out, /^L3 {2}reading: choice/);
      assert.equal(isWatching(config.paths), false);
    } finally { p.kill(); }
  });
});

test('setAsk puts the question on one line and leaves the others as they were', () => {
  const text = '{"id":"L1","x":1}\n{"id":"L2",  "x":2}\n';
  const out = setAsk(text, 'L1', { question: 'Q?', choices: ['A'] });
  assert.equal(out.split('\n')[1], '{"id":"L2",  "x":2}');
  assert.deepEqual(JSON.parse(out.split('\n')[0]).ask, { question: 'Q?', choices: ['A'] });
  assert.throws(() => setAsk(text, 'L9', { question: 'Q?', choices: [] }), /no ledger line L9/);
  assert.throws(() => setAsk(text, 'L1', { question: '', choices: [] }), /ask.question/);
});

test('review.mjs ask writes a question from options and a reader\'s lines file, and says what it still needs', () => {
  const { dir, config } = project();
  const lines = join(dir, 'hit.json');
  writeFileSync(lines, JSON.stringify({ box: '0.1,0.2,0.5,0.4', lines: [{ text: 'Anna figlia', en: 'Anna, daughter', box: '0.1,0.2,0.5,0.25' }] }));
  const run = (...a) => spawnSync(process.execPath, [BIN, 'ask', 'L5', ...a], { cwd: dir, encoding: 'utf8' });
  const r1 = run('--question', 'Is this Pietro?', '--choices', 'Pietro | Dietro');
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(r1.stdout.trim(), 'L5: question saved. Still needs: where, lines, word box.');
  const r2 = run('--question', 'Is this Pietro?', '--choices', 'Pietro|Dietro', '--where', 'Line 1', '--lines', lines, '--box', '0.3,0.2,0.4,0.25');
  assert.equal(r2.stdout.trim(), 'L5: question saved and complete.');
  const e = readFileSync(config.paths.ledger, 'utf8').trim().split('\n').map(l => JSON.parse(l)).find(x => x.id === 'L5');
  assert.deepEqual(e.ask.choices, ['Pietro', 'Dietro']);
  assert.equal(e.ask.lines[0].en, 'Anna, daughter');
  const bad = run('--question', 'Q?', '--box', '1,2');
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /ask.box/);
});

test('review.mjs answers lists what waits to be applied', () => {
  const { dir, config } = project();
  addAnswer(answersFile(config.paths), { id: 'L3', kind: 'reading', answer: 'reading', reading: 'Pietro' });
  const draft = spawnSync(process.execPath, [BIN, 'answers'], { cwd: dir, encoding: 'utf8' });
  assert.equal(draft.stdout.trim(), 'No answers waiting.\n1 more picked on the page but not submitted yet.');
  submitAnswers(answersFile(config.paths));
  const r = spawnSync(process.execPath, [BIN, 'answers'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'L3  reading: reading  reading: "Pietro"');
  assert.equal(unseenSubmit(readAnswerLog(answersFile(config.paths))), false);
  const none = spawnSync(process.execPath, [BIN, 'answers'], { cwd: mkdtempSync(join(tmpdir(), 'x-')), encoding: 'utf8' });
  assert.notEqual(none.status, 0);
  const missing = spawnSync(process.execPath, [BIN, 'missing'], { cwd: dir, encoding: 'utf8' });
  assert.equal(missing.stdout.trim(), 'L5  reading  Anna Rossi  — needs: no question');
});

test('handwriting examples on demand: the page asks, wait ends, review.mjs examples saves them, the page shows them', async () => {
  const { dir, config } = project();
  const file = answersFile(config.paths);
  await withServer(config, async (base, token) => {
    const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'x-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const queue = async () => (await (await fetch(base + '/api/queue', { headers: { 'x-token': token } })).json()).items;
    assert.equal((await queue())[0].examplesAsked, null);
    assert.equal((await post('/api/want-examples', { id: 'L9' })).status, 400);
    assert.equal((await post('/api/want-examples', { id: 'L5' })).status, 400); // no question yet

    const p = spawn(process.execPath, [BIN, 'wait'], { cwd: dir });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    const ended = new Promise(r => p.on('close', r));
    try {
      for (let i = 0; i < 50 && !isWatching(config.paths); i++) await new Promise(r => setTimeout(r, 50));
      assert.deepEqual(await (await post('/api/want-examples', { id: 'L1' })).json(), { watching: true });
      assert.equal(await ended, 0);
      assert.match(out, /^L1 {2}handwriting examples wanted {2}asked: "Is this Pietro\?"/);
      assert.match(out, /review\.mjs examples ID FILE/);
      assert.doesNotMatch(out, /No answers waiting/);
    } finally { p.kill(); }
    // Read once: the next wait doesn't end on it.
    assert.deepEqual(unseenRequests(readAnswerLog(file)), []);
    assert.equal((await queue())[0].examplesAsked, 'wanted');

    const run = (...a) => spawnSync(process.execPath, [BIN, 'examples', ...a], { cwd: dir, encoding: 'utf8' });
    const ex = join(dir, 'ex.json');
    writeFileSync(ex, JSON.stringify([{ image: 'archive/antenati/vol1/vol1-3.jpg', box: '0.6,0.1,0.7,0.15', label: 'his P in "Paolo"' }]));
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify([{ image: 'x.jpg', box: '1,2', label: 'x' }]));
    assert.match(run('L1', bad).stderr, /ask.examples\[0\].box/);
    assert.match(run('L5', ex).stderr, /no question/);
    const r = run('L1', ex);
    assert.equal(r.stdout.trim(), 'L1: 1 example saved. They show on the page in a few seconds.', r.stderr);
    const e = readFileSync(config.paths.ledger, 'utf8').trim().split('\n').map(l => JSON.parse(l)).find(x => x.id === 'L1');
    assert.equal(e.ask.question, 'Is this Pietro?'); // the rest of the question stays
    const it = (await queue())[0];
    assert.equal(it.examplesAsked, 'done');
    assert.equal(it.ask.examples[0].label, 'his P in "Paolo"');
    assert.ok(it.ask.examples[0].image);

    // None found, answered before the agent read the request: nothing left to do.
    await post('/api/want-examples', { id: 'L3' });
    assert.equal((await queue()).find(x => x.id === 'L3').examplesAsked, 'wanted');
    assert.equal(run('L3', '--none').status, 0);
    assert.equal((await queue()).find(x => x.id === 'L3').examplesAsked, 'done');
    assert.deepEqual(unseenRequests(readAnswerLog(file)), []);
  });
});

test('setExamples keeps the rest of the question and the other lines', () => {
  const text = '{"id":"L1","ask":{"question":"Q?","choices":[]}}\n{"id":"L2",  "x":2}\n';
  const out = setExamples(text, 'L1', [{ image: 'a.jpg', box: '0.1,0.1,0.2,0.2', label: 'his A' }]);
  assert.equal(out.split('\n')[1], '{"id":"L2",  "x":2}');
  assert.equal(JSON.parse(out.split('\n')[0]).ask.question, 'Q?');
  assert.throws(() => setExamples(text, 'L2', []), /no question/);
  assert.throws(() => setExamples(text, 'L9', []), /no ledger line/);
});
