// Runs agentree's browser helpers in the user's own browser (macOS), through Apple Events: Safari
// (lib/safari.mjs) or Chrome (lib/chrome.mjs). Doc: skills/research-method/browser.md.
// The agent opens pages in its own window there; the user's sign-ins carry over.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { findConfig } from './config.mjs';
import { stateDir } from './polite.mjs';

// The research project's folder name, for the badge; '' outside a project.
export function projectLabel(cwd = process.cwd()) {
  const f = findConfig(cwd);
  if (!f) return '';
  const dir = dirname(f);
  return basename(basename(dir) === '.claude' ? dirname(dir) : dir);
}

const browserFile = name => readFileSync(new URL(`../browser/${name}.js`, import.meta.url), 'utf8');

// Is process `pid` running? (EPERM: running, but someone else's.)
function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Each session's own window, remembered across commands: { [session]: { pid, window, used, project } },
// where pid is the browser's process (a window id is good only while it runs), used is when the agent last
// worked in it (ms) and project its research folder's name. A session is one running Claude Code
// (CLAUDE_PID, the same after /clear); without it, 'default'. A new session takes over the window of one
// that has ended, so windows don't pile up.
export function windowStore(file, { session = process.env.CLAUDE_PID || 'default', alive = isAlive } = {}) {
  const read = () => {
    let d;
    try { d = JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; }
    return d && typeof d === 'object' && 'window' in d ? { old: d } : d || {}; // the old one-window file
  };
  const write = d => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(d) + '\n'); };
  const ended = k => k === 'old' || (/^\d+$/.test(k) && !alive(Number(k)));
  return {
    session,
    get() {
      const d = read();
      if (d[session]) return d[session];
      const k = Object.keys(d).find(ended);
      if (!k) return null;
      d[session] = d[k];
      delete d[k];
      write(d);
      return d[session];
    },
    // This session's own window only, without taking over an ended session's.
    peek() { return read()[session] || null; },
    set(v) { const d = read(); d[session] = v; write(d); },
    // Notes that the agent just worked in its window.
    touch(used, project) {
      const d = read();
      if (!d[session]) return;
      d[session] = { ...d[session], used, ...(project ? { project } : {}) };
      write(d);
    },
    // Forgets a session's window (this session's by default).
    drop(k = session) { const d = read(); if (k in d) { delete d[k]; write(d); } },
    // Every session's window: [{ session, ended, pid, window, used, project }].
    all() { const d = read(); return Object.keys(d).map(k => ({ session: k, ended: ended(k), ...d[k] })); },
    // Windows of other sessions still running: never use their tabs.
    others() { const d = read(); return Object.keys(d).filter(k => k !== session && !ended(k)).map(k => d[k]); },
  };
}

// The tab key for a page: the archive's own domain when it is one of SITE_HOSTS (so www., sign-in and
// other subdomains share one tab), else the host without www.
export function siteOf(url) {
  const h = hostOf(url);
  const known = Object.values(SITE_HOSTS).find(s => h === s || h.endsWith('.' + s));
  return known || h.replace(/^www\./, '');
}
export const stateFile = name => join(stateDir(), name);

// The main binary of an app among `ps -axo pid=,args=` lines, skipping lines that match `skip`.
export function pidOf(ps, binary, skip) {
  for (const line of String(ps).split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m && binary.test(m[2]) && !(skip && skip.test(m[2]))) return Number(m[1]);
  }
  return null;
}

export const hostOf = url => ((/^[a-z]+:\/\/([^/?#:]+)/i.exec(url) || [])[1] || '').toLowerCase();

export class TabError extends Error {}

// Files under browser/ that can be loaded: page.js alone, or page.js and one site file.
export const SITES = ['page', 'ancestry', 'antenati', 'ellisisland', 'familysearch', 'findagrave', 'findmypast', 'fold3', 'matricula', 'nara', 'newspapers', 'nycvital', 'slavevoyages'];
// The tab each site file runs in (a tab on this host or a subdomain of it).
export const SITE_HOSTS = {
  ancestry: 'ancestry.com',
  antenati: 'antenati.cultura.gov.it',
  ellisisland: 'statueofliberty.org',
  familysearch: 'familysearch.org',
  findagrave: 'findagrave.com',
  findmypast: 'findmypast.com',
  fold3: 'fold3.com',
  matricula: 'data.matricula-online.eu',
  nara: 'catalog.archives.gov',
  newspapers: 'newspapers.com',
  nycvital: 'a860-historicalvitalrecords.nyc.gov',
  slavevoyages: 'slavevoyages.org',
};

// Marks a tab agentree works in, for the user: a green frame round the page and a badge in the top-right corner (clicks pass through)
// and 🌳 before the title. The badge names the project and says "in use", or how long ago agentree last
// worked in the tab, so stale tabs are easy to spot. A new page drops it; open, run and wait put it back.
export const badgeText = (label, age, working) =>
  '\u{1F333} agentree' + (label ? ' · ' + label : '') + ' · ' +
  (working || age < 120000 ? 'in use' : 'last used ' + (age < 3600000 ? Math.round(age / 60000) + ' min' : age < 172800000 ? Math.round(age / 3600000) + ' h' : Math.round(age / 86400000) + ' days') + ' ago');

export const mark = (label = '') => `(function(){
  var d = document; if (!d.documentElement || !d.createElement) return 'no page';
  window.__agentreeUsed = Date.now();
  window.__agentreeLabel = ${JSON.stringify(label)};
  var text = ${badgeText.toString()};
  var show = function(){
    var b = window.__agentreeBadge; if (!b) return;
    var runs = window.__agentreeRuns || {}, working = Object.keys(runs).some(function(k){ return !runs[k].done; });
    b.textContent = text(window.__agentreeLabel, Date.now() - window.__agentreeUsed, working);
  };
  if (!d.getElementById('agentree-mark')) {
    var host = d.createElement('div'); host.id = 'agentree-mark';
    host.style.cssText = 'all:initial;position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;pointer-events:none';
    var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    var b = d.createElement('div');
    b.style.cssText = 'position:absolute;right:18px;top:18px;font:14.4px -apple-system,system-ui,sans-serif;color:#fff;background:rgba(30,90,50,.88);padding:5px 12px;border-radius:999px;box-shadow:0 1px 5px rgba(0,0,0,.3)';
    root.appendChild(b);
    window.__agentreeBadge = b;
    var frame = d.createElement('div');
    frame.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;box-shadow:inset 0 0 0 4px rgba(30,140,70,.9),inset 0 0 24px 6px rgba(30,140,70,.45)';
    root.appendChild(frame);
    d.documentElement.appendChild(host);
    setInterval(show, 30000);
  }
  show();
  if (!window.__agentreeTitle) {
    window.__agentreeTitle = true;
    var fix = function(){ if (d.title.indexOf('\u{1F333} ') !== 0) d.title = '\u{1F333} ' + d.title; };
    fix();
    new MutationObserver(fix).observe(d.head || d.documentElement, { subtree: true, childList: true, characterData: true });
  }
  return 'marked';
})()`;

// Wraps a file meant as one evaluate call (a function body that may `return`).
const asBody = src => `(function(){\n${src}\n})();`;

// The browser-independent part. `call(payload)` talks to one browser (lib/safari-tab.js, lib/chrome-tab.js):
//   { pid } -> { tabs: [{ window, id, tab, url }] }
//   { pid, host, code, prefer, skip } | { pid, id, tab, code } -> { id, tab, value } | { error: 'no tab' }
//     (window id `prefer` first; never windows in `skip`)
//   { pid, open: url, site, window, fresh } -> { id, tab }   (its tab on `site` or a new one; fresh: always new)
//   { pid, close: window, sites } -> { closed, left }   closes the window's tabs that are marked 🌳 or on
//     one of `sites`; the window goes when none are left
// `name` ("Safari"), `cli` ("safari.mjs") and `setting` (where the user allows JavaScript from Apple
// Events) go into messages. `label` (the project's name) goes on the badge.
export function browserTabs({ name, cli, setting, pid, call, store, label = '', sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now }) {
  const touch = () => store.touch && store.touch(now(), label);
  const sites = Object.values(SITE_HOSTS);
  function appPid() {
    const p = typeof pid === 'function' ? pid() : pid;
    if (!p) throw new TabError(`${name} is not open. Ask the user to open ${name}.`);
    return p;
  }
  // The agent's window id in this browser process, or null.
  function ownWindow(p) {
    const w = store.get();
    return w && w.pid === p ? w.window : null;
  }
  // Window ids of other sessions in this browser process.
  function othersOf(p) {
    return (store.others ? store.others() : []).filter(w => w.pid === p).map(w => w.window);
  }
  function check(r) {
    if (r.error === 'no tab') return r;
    if (r.error) throw new TabError(`${r.error}. Is ${setting} on?`);
    return r;
  }

  // Runs `code` in a tab on `host`: the agent's window first, then the user's tabs (never another session's).
  function inTab(host, code) {
    const p = appPid();
    const r = check(call({ pid: p, host, code, prefer: ownWindow(p), skip: othersOf(p) }));
    if (r.error) throw new TabError(`No ${host} tab in ${name}. Open one with: ${cli} open https://${host}/`);
    return r.value;
  }

  // Opens `url` in the agent's own window (made on first use), in its tab on the same host or a new tab,
  // then waits up to `timeout` seconds for the page to load. Returns { url, host, loaded }.
  async function open(url, { timeout = 30 } = {}) {
    if (!/^https?:\/\//i.test(url)) throw new TabError(`Not a web address: ${url}`);
    const p = appPid();
    const r = check(call({ pid: p, open: url, site: siteOf(url), window: ownWindow(p) }));
    store.set({ pid: p, window: r.id });
    touch();
    const end = now() + timeout * 1000;
    for (;;) {
      await sleep(500);
      const s = check(call({ pid: p, id: r.id, tab: r.tab, code: '(window.__agentreeOld ? "old" : document.readyState) + " " + location.href' }));
      if (s.error) throw new TabError('The tab closed while the page loaded.');
      const [state, at] = String(s.value ?? '').split(' ');
      if (state === 'complete' && at && at !== 'about:blank') {
        call({ pid: p, id: r.id, tab: r.tab, code: mark(label) });
        return { url: at, host: hostOf(at), loaded: true };
      }
      if (now() >= end) return { url: at || url, host: hostOf(at || url), loaded: false };
    }
  }

  // Loads page.js and the site file when the tab doesn't have them (a new tab, or the page reloaded).
  function ensure(host, site) {
    if (!SITES.includes(site)) throw new TabError(`Unknown site file: ${site}. One of: ${SITES.join(', ')}`);
    const have = inTab(host, `String(!!(window.agentree && window.agentree.loaded && window.agentree.loaded[${JSON.stringify(site)}]))`);
    if (have === 'true') return false;
    const files = site === 'page' ? ['page'] : ['page', site];
    const code = files.map(f => asBody(browserFile(f))).join('\n') +
      `\nwindow.agentree.loaded = { page: true, ${JSON.stringify(site)}: true }; 'loaded';`;
    if (inTab(host, code) !== 'loaded') throw new TabError(`Loading browser/${site}.js in the ${host} tab failed.`);
    return true;
  }

  // Polls job `id` until it is done or `timeout` seconds pass. Marks the tab as in use unless `marked`.
  async function wait(host, id, timeout = 60, { marked = false } = {}) {
    if (!marked) { inTab(host, mark(label)); touch(); }
    const end = now() + timeout * 1000;
    for (;;) {
      const raw = inTab(host, `(function(){ var R = window.__agentreeRuns && window.__agentreeRuns[${JSON.stringify(id)}];
        if (!R) return 'LOST'; if (!R.done) return 'RUNNING'; delete window.__agentreeRuns[${JSON.stringify(id)}]; return JSON.stringify(R); })()`);
      if (raw === 'LOST') throw new TabError(`Job ${id} is gone: the ${host} tab reloaded or moved to another page. Run it again.`);
      if (raw !== 'RUNNING') {
        const R = JSON.parse(raw);
        if (R.error) throw new TabError(`In the page: ${R.error}`);
        return { done: true, value: R.value };
      }
      if (now() >= end) return { done: false, id };
      await sleep(500);
    }
  }

  // Runs `code` (a function body: `await` and `return` work) in the tab on `host`, after `site`'s helpers.
  async function run(host, site, code, { timeout = 60 } = {}) {
    inTab(host, mark(label));
    touch();
    ensure(host, site);
    const id = `r${now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
    const started = inTab(host, `(function(){ var runs = window.__agentreeRuns = window.__agentreeRuns || {}; var R = runs[${JSON.stringify(id)}] = { done: false };
      (async function(){\n${code}\n})().then(function(v){ R.value = v === undefined ? null : v; R.done = true; },
        function(e){ R.error = String(e && e.message || e); R.done = true; });
      return 'started'; })()`);
    if (started !== 'started') throw new TabError('The code did not start in the page (a syntax error?).');
    return wait(host, id, timeout, { marked: true });
  }

  // Closes a window's agentree tabs (marked 🌳 or on an archive site); tabs the user opened there stay.
  function closeWindow(p, window) {
    return check(call({ pid: p, close: window, sites }));
  }

  // Closes this session's window, at the end of a session. Returns { closed, left }, or null when it has none.
  function close() {
    const w = store.peek ? store.peek() : store.get();
    if (!w) return null;
    const p = typeof pid === 'function' ? pid() : pid;
    store.drop && store.drop();
    if (!p || w.pid !== p) return null; // the browser restarted: that window is gone
    return closeWindow(p, w.window);
  }

  // Closes the windows of sessions that have ended, and with `idleHours`, of sessions that haven't
  // used theirs for that long. Returns [{ session, project, used, state: 'closed' | 'gone' | 'kept', closed, left }].
  function cleanup({ idleHours } = {}) {
    const p = typeof pid === 'function' ? pid() : pid;
    const out = [];
    for (const w of store.all()) {
      const row = { session: w.session, project: w.project || '', used: w.used ?? null };
      if (!p || w.pid !== p) {
        if (p) store.drop(w.session); // the browser restarted since: the window id means nothing now
        out.push({ ...row, state: 'gone' });
        continue;
      }
      const idle = idleHours !== undefined && (w.used == null || now() - w.used > idleHours * 3600000);
      if (w.ended || idle) {
        const r = closeWindow(p, w.window);
        store.drop(w.session);
        out.push({ ...row, state: 'closed', closed: r.closed ?? 0, left: r.left ?? 0 });
      } else out.push({ ...row, state: 'kept', own: w.session === store.session });
    }
    return out;
  }

  // Opens `url` for the user (e.g. the Document Reviewer): a new tab in their front-most window, never in
  // an agent's window; a new window if they have none. Doesn't wait or mark the tab.
  function openForUser(url) {
    const p = appPid();
    const agents = [ownWindow(p), ...othersOf(p)];
    const mine = check(call({ pid: p })).tabs.find(t => !agents.includes(t.id));
    check(call({ pid: p, open: url, window: mine ? mine.id : null, fresh: true }));
  }

  function tabs() {
    const p = appPid();
    const r = check(call({ pid: p }));
    const own = ownWindow(p);
    const others = othersOf(p);
    return { tabs: r.tabs.map(t => ({ ...t, own: t.id === own, other: others.includes(t.id) })) };
  }

  return { inTab, ensure, run, wait, open, openForUser, tabs, close, cleanup, name, cli };
}

// Text for the command line: strings as they are, anything else as JSON.
export function show(v) {
  return typeof v === 'string' ? v : JSON.stringify(v, null, 1);
}
