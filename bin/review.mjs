#!/usr/bin/env node
// The Document Reviewer: go through what waits on the user in a browser, with the record images.
// Usage:
//   review.mjs [serve] [--port N] [--no-open]   start the page on this machine and open it in the browser
//   review.mjs missing                         waiting lines whose question (ask) is missing or incomplete: finish those first
//   review.mjs answers                         answers submitted on the page and not yet applied, one per line
//   review.mjs wait                            wait for the user to press Submit or ask for handwriting examples on the
//                                              page, then print as answers does. Run it in the background; it exits at
//                                              once if a submit or request hasn't been read
//   review.mjs examples ID FILE | --none       save handwriting examples on line ID's question (a JSON list, or a file
//                                              with an "examples" list), or say none were found; the page shows them
//   review.mjs view                            what the user is looking at on the open page: the item, lit lines, zoom
//   review.mjs show [ID] [--line N | --lines 3,4] [--box x0,y0,x1,y1] [--examples | --compare | --page]
//                   [--close-up | --full-page] [--say TEXT]
//                                              point at something on the user's open page: go to item ID, light lines,
//                                              zoom to a box, switch view, and show a short note
//   review.mjs ask ID [--from FILE] [--question Q] [--why W] [--where W] [--choices "A|B"] [--box x0,y0,x1,y1]
//                     [--lines FILE] [--examples FILE]
//                                              write the question (ask) on ledger line ID, check it, and say what it still needs.
//                                              --from: a JSON file with any of the ask's fields;
//                                              --lines / --examples: a JSON list, or a file with a "lines" / "examples" list
//                                              (a reader's hit file goes in --lines).
//                                              Options win over --from.
// Uses the nearest agentree.json, or --config FILE. Answers go to review-answers.jsonl next to the ledger; the agent
// applies them (skills/review-queue/SKILL.md).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { loadConfig } from '../lib/config.mjs';
import { checkLedgerFile } from '../lib/ledger.mjs';
import {
  answersFile, askGaps, examplesDone, formatAnswer, markRequestsSeen, markSeen, missingAsks, pendingAnswers, readAnswerLog,
  setAsk, setExamples, unseenRequests, unseenSubmit,
} from '../lib/review.mjs';
import { createReviewServer, readSession, sessionFile, waitFile } from '../lib/reviewserver.mjs';

const usage = 'Usage: review.mjs [serve] [--port N] [--no-open] | review.mjs missing | review.mjs answers | review.mjs wait | review.mjs examples ID FILE|--none | review.mjs view | review.mjs show [ID] [--line N|--lines 3,4] [--box x0,y0,x1,y1] [--examples|--compare|--page] [--close-up|--full-page] [--say TEXT] | review.mjs ask ID [--from FILE] [--question Q] [--why W] [--where W] [--choices "A|B"] [--box x0,y0,x1,y1] [--lines FILE] [--examples FILE]';
const args = process.argv.slice(2);
const cmd = args[0] && !args[0].startsWith('--') ? args.shift() : 'serve';

try {
  const c = args.indexOf('--config');
  const config = c >= 0 ? loadConfig(args[c + 1]) : loadConfig();
  if (cmd === 'missing') {
    const entries = existsSync(config.paths.ledger) ? checkLedgerFile(config.paths.ledger).entries : [];
    const list = missingAsks(entries);
    if (!list.length) console.log('Every waiting line has a complete question.');
    for (const m of list) console.log(`${m.id}  ${m.kind}  ${m.person}  — needs: ${m.gaps.join(', ')}`);
  } else if (cmd === 'ask') {
    const id = args[0];
    if (!id || id.startsWith('--')) throw new Error(usage);
    const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
    const readJson = f => JSON.parse(readFileSync(f, 'utf8'));
    const listFrom = (f, key) => { const v = readJson(f); return Array.isArray(v) ? v : v[key]; };
    const ask = {};
    if (opt('from')) {
      const v = readJson(opt('from'));
      for (const k of ['question', 'why', 'where', 'choices', 'box', 'lines', 'examples']) if (v[k] !== undefined) ask[k] = v[k];
    }
    for (const k of ['question', 'why', 'where', 'box']) if (opt(k) !== undefined) ask[k] = opt(k);
    if (opt('choices') !== undefined) ask.choices = opt('choices').split('|').map(s => s.trim()).filter(Boolean);
    if (opt('lines')) ask.lines = listFrom(opt('lines'), 'lines');
    if (opt('examples')) ask.examples = listFrom(opt('examples'), 'examples');
    if (!ask.choices) ask.choices = [];
    const file = config.paths.ledger;
    writeFileSync(file, setAsk(readFileSync(file, 'utf8'), id, ask));
    const entry = checkLedgerFile(file).entries.find(e => e.id === id);
    const kind = entry.review === 'pending' ? 'review' : entry.needs_user || 'reading';
    const gaps = askGaps(kind, entry);
    console.log(gaps.length ? `${id}: question saved. Still needs: ${gaps.join(', ')}.` : `${id}: question saved and complete.`);
  } else if (cmd === 'examples') {
    // Handwriting examples for line ID, found after the user asked on the page (or --none: none found).
    const id = args[0];
    const src = args[1];
    if (!id || id.startsWith('--') || !src) throw new Error(usage);
    const file = config.paths.ledger;
    if (src === '--none') {
      if (!checkLedgerFile(file).entries.some(e => e.id === id)) throw new Error(`no ledger line ${id}`);
      examplesDone(answersFile(config.paths), id);
      console.log(`${id}: the page will say no examples were found.`);
    } else {
      const v = JSON.parse(readFileSync(src, 'utf8'));
      const list = Array.isArray(v) ? v : v.examples;
      if (!Array.isArray(list) || !list.length) throw new Error('the file must hold a list of examples, or {"examples": [...]}');
      writeFileSync(file, setExamples(readFileSync(file, 'utf8'), id, list));
      examplesDone(answersFile(config.paths), id);
      console.log(`${id}: ${list.length} ${list.length === 1 ? 'example' : 'examples'} saved. They show on the page in a few seconds.`);
    }
  } else if (cmd === 'view') {
    const r = await callPage(config, 'GET', '/api/view');
    console.log(formatView(r));
  } else if (cmd === 'show') {
    const show = {};
    const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
    if (args[0] && !args[0].startsWith('--')) show.id = args[0];
    if (opt('kind')) show.kind = opt('kind');
    const lines = opt('lines') ?? opt('line');
    if (lines) show.lines = lines.split(',').map(Number).filter(n => Number.isInteger(n) && n > 0);
    if (opt('box')) {
      const b = opt('box').split(',').map(Number);
      if (b.length !== 4 || !b.every(Number.isFinite)) throw new Error('--box must be x0,y0,x1,y1 as fractions');
      show.box = b;
    }
    for (const m of ['examples', 'compare', 'page']) if (args.includes(`--${m}`)) show.mode = m;
    if (args.includes('--full-page')) show.zoom = 'page';
    if (args.includes('--close-up')) show.zoom = 'close';
    if (opt('say')) show.say = opt('say');
    const r = await callPage(config, 'POST', '/api/show', show);
    console.log(r.pages ? 'Shown in the Document Reviewer.' : 'The Document Reviewer is running but not open in a browser.');
  } else if (cmd === 'answers') {
    printAnswers(config);
  } else if (cmd === 'wait') {
    // Exits when the user presses Submit on the page (or at once if a submit hasn't been read yet).
    const file = answersFile(config.paths);
    const wf = waitFile(config.paths);
    writeFileSync(wf, JSON.stringify({ pid: process.pid }), { mode: 0o600 });
    const bye = () => { try { if (JSON.parse(readFileSync(wf, 'utf8')).pid === process.pid) unlinkSync(wf); } catch { /* gone */ } };
    process.on('exit', bye);
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(0));
    const check = () => {
      const log = readAnswerLog(file);
      if (!unseenSubmit(log) && !unseenRequests(log).length) return;
      printAnswers(config);
      process.exit(0);
    };
    check();
    setInterval(check, 1000);
  } else if (cmd === 'serve') {
    const i = args.indexOf('--port');
    const port = i >= 0 ? Number(args[i + 1]) : 4517;
    if (!Number.isInteger(port) || port < 0) throw new Error(usage);
    const { server, token } = createReviewServer(config);
    const listen = p => server.listen(p, '127.0.0.1');
    server.on('error', e => {
      // The usual port is taken (another project's page): take any free one.
      if (e.code === 'EADDRINUSE' && i < 0 && server.__retried !== true) { server.__retried = true; listen(0); return; }
      console.error(e.message);
      process.exit(1);
    });
    server.on('listening', () => {
      const url = `http://127.0.0.1:${server.address().port}/#t=${token}`;
      // So `review.mjs view` and `show` can reach this page. Removed when the server stops.
      const session = sessionFile(config.paths);
      writeFileSync(session, JSON.stringify({ port: server.address().port, token, pid: process.pid }), { mode: 0o600 });
      const bye = () => { try { if (readSession(config.paths)?.pid === process.pid) unlinkSync(session); } catch { /* gone */ } };
      process.on('exit', bye);
      for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(0));
      console.log(`Document Reviewer: ${url}`);
      console.log('Answers go to', answersFile(config.paths));
      console.log('Stop with Ctrl-C.');
      if (!args.includes('--no-open') && process.platform === 'darwin') openPage(url, config.reviewBrowser);
    });
    listen(port);
  } else {
    throw new Error(usage);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

// Opens the page in one of the user's own windows of their agentree browser, not an agent's window;
// the default browser if that fails.
async function openPage(url, browser) {
  try {
    if (browser === 'safari') return (await import('../lib/safari.mjs')).safari().openForUser(url);
    if (browser === 'chrome') return (await import('../lib/chrome.mjs')).chrome().openForUser(url);
  } catch { /* fall through */ }
  spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
}

// The submitted answers not yet applied, one per line, and how many are picked but not submitted.
// Marks the last submit as read, so `wait` waits for the next one.
// Then the lines the user asked handwriting examples for, and marks those requests read.
function printAnswers(config) {
  const entries = existsSync(config.paths.ledger) ? checkLedgerFile(config.paths.ledger).entries : [];
  const file = answersFile(config.paths);
  const log = readAnswerLog(file);
  const list = pendingAnswers(entries, log.answers);
  const wanted = unseenRequests(log);
  if (!list.length && !wanted.length) console.log('No answers waiting.');
  for (const a of list) console.log(formatAnswer(a));
  const drafts = pendingAnswers(entries, log.answers, { drafts: true }).length;
  if (drafts) console.log(`${drafts} more picked on the page but not submitted yet.`);
  for (const r of wanted) {
    const e = entries.find(x => x.id === r.id);
    console.log(`${r.id}  handwriting examples wanted${e?.ask?.question ? `  asked: ${JSON.stringify(e.ask.question)}` : ''}`);
  }
  if (wanted.length) console.log('Find them as the review-queue skill says ("Handwriting examples"), then save with: review.mjs examples ID FILE (or --none).');
  if (unseenSubmit(log)) markSeen(file, log.lastSubmit);
  markRequestsSeen(file, log);
}

// A request to this project's running Document Reviewer.
async function callPage(config, method, path, body) {
  const s = readSession(config.paths);
  if (!s) throw new Error('The Document Reviewer isn\'t running. Start it with: review.mjs');
  let r;
  try {
    r = await fetch(`http://127.0.0.1:${s.port}${path}`, {
      method, headers: { 'x-token': s.token, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('The Document Reviewer isn\'t running. Start it with: review.mjs');
  }
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

// What the user is looking at, as a few lines for the agent.
function formatView({ view, item, pages }) {
  if (!view) return pages ? 'The Document Reviewer is open but hasn\'t reported yet.' : 'The Document Reviewer is running but not open in a browser.';
  const ago = Math.round((Date.now() - Date.parse(view.at)) / 1000);
  const out = [];
  if (!item) out.push(`Looking at ${view.id} (no longer on the page).`);
  else {
    out.push(`Looking at ${item.id} (${item.kind}): ${item.question}`);
    out.push(`Record: ${item.person} — ${item.source}`);
    if (item.image) out.push(`Image: ${item.image}`);
    if (item.entryBox) out.push(`Entry box: ${item.entryBox.join(',')}${item.wordBox ? `  Word box: ${item.wordBox.join(',')}` : ''}`);
    for (const l of item.stuck) out.push(`Lit (clicked): line ${l.n}: ${l.text}${l.en ? ` — ${l.en}` : ''}`);
    for (const l of item.pointing) out.push(`Pointing at: line ${l.n}: ${l.text}${l.en ? ` — ${l.en}` : ''}`);
  }
  if (view.rect) out.push(`Zoomed to: ${view.rect.map(v => v.toFixed(3)).join(',')} (part of the image showing)`);
  if (view.mode && view.mode !== 'page') out.push(`Showing: ${view.mode === 'examples' ? 'handwriting examples' : 'records side by side'}`);
  if (view.adjust) out.push(`Image adjusted: ${view.adjust}`);
  if (view.loupe) out.push(`Loupe on at ${view.loupe}`);
  out.push(`(${ago <= 1 ? 'just now' : `${ago}s ago`})`);
  return out.join('\n');
}
