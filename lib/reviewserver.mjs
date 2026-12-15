// A small local web server for the Document Reviewer (review/). It listens on 127.0.0.1 only, answers only
// requests that carry its random token, serves only the image files the ledger names, and writes only
// the answers file and the image-settings file. The agent applies the answers (skills/review-queue).
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { checkLedgerFile } from './ledger.mjs';
import {
  addAnswer, answersFile, buildItems, checkAnswer, exampleStates, pendingAnswers, readAnswerLog, readSettings,
  requestExamples, settingsFile, submitAnswers, writeSettings,
} from './review.mjs';

const TYPES = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.gif': 'image/gif', '.tif': 'image/tiff', '.tiff': 'image/tiff',
};

const part = name => readFileSync(new URL(`../review/${name}`, import.meta.url), 'utf8');
// The page's scripts are modules for the tests; in the page they run as one plain script.
const plain = js => js.replace(/^import .*$/gm, '').replace(/^export (?=(function|const|let|class) )/gm, '');
export const SCRIPTS = ['adjust.js', 'view.js', 'text.js', 'app.js'];

export function buildPage() {
  const app = SCRIPTS.map(f => plain(part(f))).join('\n');
  return part('page.html').replace('/*APP*/', () => app);
}

// The project's folder name, for the page header. A config in .claude/ belongs to the folder above it.
export function projectName(root) {
  return basename(basename(root) === '.claude' ? dirname(root) : root);
}

// config: loadConfig() result. Returns { server, token }.
export function createReviewServer(config, { token = randomBytes(16).toString('hex') } = {}) {
  const { paths, root } = config;
  const allowed = new Map(); // file key -> path, from every queue the page has loaded

  const load = () => {
    const entries = existsSync(paths.ledger) ? checkLedgerFile(paths.ledger).entries : [];
    const log = readAnswerLog(answersFile(paths));
    return { entries, answers: log.answers, examples: exampleStates(log) };
  };

  const send = (res, code, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
  };

  const readBody = req => new Promise((resolve, reject) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', c => { s += c; if (s.length > 1e6) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { reject(new Error('not JSON')); } });
    req.on('error', reject);
  });

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      // Only pages opened on this machine by name: blocks other sites reaching it through DNS tricks.
      const host = String(req.headers.host || '').replace(/:\d+$/, '');
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) return send(res, 403, { error: 'bad host' });

      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, buildPage(), 'text/html; charset=utf-8');
      if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }

      const given = req.headers['x-token'] || url.searchParams.get('t');
      if (given !== token) return send(res, 403, { error: 'bad token' });

      if (req.method === 'GET' && url.pathname === '/api/queue') {
        const { entries, answers, examples } = load();
        const { items, files, missing } = buildItems(entries, answers, paths, root, examples);
        for (const [k, v] of files) allowed.set(k, v);
        return send(res, 200, { project: projectName(root), items, missing, settings: readSettings(settingsFile(paths)), watching: isWatching(paths) });
      }
      if (req.method === 'GET' && url.pathname.startsWith('/file/')) {
        const file = allowed.get(url.pathname.slice(6));
        if (!file || !existsSync(file)) return send(res, 404, { error: 'not found' });
        res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'private, max-age=3600' });
        return createReadStream(file).pipe(res);
      }
      if (req.method === 'POST' && url.pathname === '/api/answer') {
        const { entries } = load();
        const answer = checkAnswer(await readBody(req), entries);
        addAnswer(answersFile(paths), answer);
        return send(res, 200, { answer });
      }
      // The user sends their answers to the agent (review.mjs wait picks them up).
      if (req.method === 'POST' && url.pathname === '/api/submit') {
        const { entries, answers } = load();
        const n = pendingAnswers(entries, answers, { drafts: true }).length;
        if (n) submitAnswers(answersFile(paths));
        return send(res, 200, { submitted: n, watching: isWatching(paths) });
      }
      // The user asks the agent for handwriting examples for one line (review.mjs wait picks it up).
      if (req.method === 'POST' && url.pathname === '/api/want-examples') {
        const { entries } = load();
        const { id } = await readBody(req);
        const e = entries.find(x => x.id === id);
        if (!e) throw new Error(`no ledger line ${id}`);
        if (!e.ask) throw new Error(`${id} has no question`);
        requestExamples(answersFile(paths), id);
        return send(res, 200, { watching: isWatching(paths) });
      }
      if (req.method === 'POST' && url.pathname === '/api/settings') {
        return send(res, 200, writeSettings(settingsFile(paths), await readBody(req)));
      }

      // What the user is looking at, so the agent can talk about it (review.mjs view).
      if (req.method === 'POST' && url.pathname === '/api/view') {
        view = { ...(await readBody(req)), at: new Date().toISOString() };
        return send(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/view') {
        if (!view) return send(res, 200, { view: null, pages: clients.size });
        const { entries, answers } = load();
        const { items, files } = buildItems(entries, answers, paths, root);
        const it = items.find(i => i.id === view.id && i.kind === view.kind);
        return send(res, 200, { view, pages: clients.size, item: it ? describe(it, files, view) : null });
      }
      // The agent points at something on the page (review.mjs show): pass it to every open page.
      if (req.method === 'POST' && url.pathname === '/api/show') {
        const cmd = await readBody(req);
        for (const c of clients) c.write(`data: ${JSON.stringify(cmd)}\n\n`);
        return send(res, 200, { pages: clients.size });
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': open\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  });

  let view = null;
  const clients = new Set(); // open pages listening for "show" requests
  const ping = setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 25000);
  ping.unref();
  server.on('close', () => clearInterval(ping));
  // Ends open pages' event streams so the server can close.
  server.endStreams = () => { for (const c of clients) c.end(); clients.clear(); };
  return { server, token };
}

// The item the user is looking at, in the agent's terms: its question, image file, and the lines lit.
function describe(it, files, view) {
  const lines = it.ask.lines.map((l, i) => ({ n: i + 1, text: l.text, en: l.en }));
  const pick = ns => (ns || []).map(n => lines[n - 1]).filter(Boolean);
  return {
    id: it.id, kind: it.kind, question: it.ask.question, person: it.person, source: it.source,
    image: files.get(it.image) || null, entryBox: it.box, wordBox: it.ask.box,
    stuck: pick(view.stuck), pointing: pick(view.hover != null ? [view.hover] : []),
  };
}

// Small files outside the project, one per project: where a running Document Reviewer can be reached
// (session), and which `review.mjs wait` is watching for a submit (wait).
function tmpFile(paths, name) {
  // The real path, so two names for one folder (as /var and /private/var on a Mac) find the same page.
  let p = paths.ledger;
  try { p = realpathSync(p); } catch { /* not there yet */ }
  return join(tmpdir(), `agentree-${name}-${createHash('sha1').update(p).digest('hex').slice(0, 12)}.json`);
}
export const sessionFile = paths => tmpFile(paths, 'review');
export const waitFile = paths => tmpFile(paths, 'review-wait');
export function readSession(paths) {
  try { return JSON.parse(readFileSync(sessionFile(paths), 'utf8')); } catch { return null; }
}
// Whether the agent is watching for a submit: a `wait` process is still running.
export function isWatching(paths) {
  try {
    const { pid } = JSON.parse(readFileSync(waitFile(paths), 'utf8'));
    process.kill(pid, 0);
    return true;
  } catch { return false; }
}
