import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { badgeText, mark, ownSafariPid, safari, show, siteOf, TabError, SITE_HOSTS, windowStore } from '../lib/safari.mjs';
import { hookClose, claudePid } from '../bin/window-hook.mjs';

const MARK = mark('');

test('ownSafariPid skips the Safari MCP server\'s automated copies', () => {
  const ps = [
    '  99 /System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app/Contents/MacOS/Safari -ApplePersistenceIgnoreStateQuietly YES --automation',
    ' 120 /System/Library/Frameworks/SafariServices.framework/Versions/A/XPCServices/x.xpc/Contents/MacOS/x',
    ' 321 /System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app/Contents/MacOS/Safari',
  ].join('\n');
  assert.equal(ownSafariPid(ps), 321);
  assert.equal(ownSafariPid(ps.split('\n')[0]), null);
});

// A fake Safari: one tab per host, each a vm sandbox that runs the code like `do JavaScript` does.
function fakeSafari(hosts = ['www.familysearch.org']) {
  const tabs = {};
  const newTab = h => {
    const ctx = vm.createContext({ setTimeout, clearTimeout, fetch: async () => ({ ok: true, json: async () => ({}) }), document: { cookie: 'fssessionid=tok12345' } });
    ctx.window = ctx;
    tabs[h] = ctx;
  };
  hosts.forEach(newTab);
  const calls = [];
  const call = ({ pid, host, code }) => {
    calls.push(code);
    const h = hosts.find(x => x === host || x.endsWith('.' + host));
    if (!h) return { error: 'no tab', hosts };
    let v;
    try { v = vm.runInContext(code, tabs[h]); } catch { v = undefined; } // Safari gives no value for a script error
    return { window: 1, tab: 1, value: v === undefined || v === null ? null : String(v) };
  };
  return { call, calls, reload: h => newTab(h), loads: () => calls.filter(c => c.includes('agentree.loaded = ')).length };
}

function memStore(v = null) {
  return { get: () => v, set: x => { v = x; } };
}

// A fake Safari with windows, for `open`: windows[id] = [{ url, ctx }]. Pages load at once.
function windowedSafari(windows = { 7: ['https://www.ancestry.com/'] }) {
  const W = {};
  let nextId = 100;
  const page = url => {
    const ctx = vm.createContext({ document: { readyState: 'complete' }, location: { href: url } });
    ctx.window = ctx;
    return { url, ctx };
  };
  for (const [id, urls] of Object.entries(windows)) W[id] = urls.map(page);
  const host = u => new URL(u).hostname;
  const list = () => Object.entries(W).flatMap(([id, ts], i) => ts.map((t, j) => ({ window: i + 1, id: Number(id), tab: j + 1, url: t.url })));
  const run = (t, code) => ({ value: String(vm.runInContext(code, t.ctx)) });
  const call = p => {
    if (p.open) {
      const mine = W[p.window];
      if (!mine) { const id = nextId++; W[id] = [page(p.open)]; return { id, tab: 1 }; }
      const site = p.site || host(p.open);
      const i = p.fresh ? -1 : mine.findIndex(t => host(t.url) === site || host(t.url).endsWith('.' + site));
      // Like Safari: the old page stays for the first check (marked by safari-tab.js), then the new one loads.
      if (i >= 0) { mine[i].ctx.__agentreeOld = true; mine[i].next = p.open; return { id: p.window, tab: i + 1 }; }
      mine.push(page(p.open));
      return { id: p.window, tab: mine.length };
    }
    if (p.close !== undefined) { // like safari-tab.js: tabs marked 🌳 or on an archive site
      const mine = W[p.close] || [];
      const keep = mine.filter(t => !(t.title || '').startsWith('🌳') && !p.sites.some(s => host(t.url) === s || host(t.url).endsWith('.' + s)));
      if (keep.length) W[p.close] = keep; else delete W[p.close];
      return { closed: mine.length - keep.length, left: keep.length };
    }
    if (p.code === undefined) return { tabs: list() };
    if (p.id !== undefined) {
      const t = W[p.id]?.[p.tab - 1];
      if (!t) return { error: 'no tab' };
      const r = { id: p.id, tab: p.tab, ...run(t, p.code) };
      if (t.next) W[p.id][p.tab - 1] = page(t.next);
      return r;
    }
    const on = x => host(x.url) === p.host || host(x.url).endsWith('.' + p.host);
    const hit = list().find(x => x.id === p.prefer && on(x)) || list().find(x => on(x) && !(p.skip || []).includes(x.id));
    return hit ? { id: hit.id, tab: hit.tab, ...run(W[hit.id][hit.tab - 1], p.code) } : { error: 'no tab' };
  };
  return { call, W };
}

const quick = () => Promise.resolve();

const tmpFile = () => join(mkdtempSync(join(tmpdir(), 'agentree-win-')), 'safari-window.json');

test('windowStore: one window per session; a new session takes over an ended one; reads the old file', () => {
  const file = tmpFile();
  const running = new Set([10, 20]);
  const alive = n => running.has(n);
  const a = windowStore(file, { session: '10', alive });
  const b = windowStore(file, { session: '20', alive });
  a.set({ pid: 5, window: 1 });
  assert.equal(b.get(), null, 'session 10 is running: 20 gets nothing yet');
  b.set({ pid: 5, window: 2 });
  assert.deepEqual([a.get(), b.get()], [{ pid: 5, window: 1 }, { pid: 5, window: 2 }]);
  assert.deepEqual(a.others(), [{ pid: 5, window: 2 }]);
  running.delete(10); // session 10 ended
  assert.deepEqual(b.others(), []);
  const c = windowStore(file, { session: '30', alive });
  assert.deepEqual(c.get(), { pid: 5, window: 1 }, 'takes over the ended session\'s window');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { 20: { pid: 5, window: 2 }, 30: { pid: 5, window: 1 } });
  const old = tmpFile();
  writeFileSync(old, JSON.stringify({ pid: 5, window: 9 }));
  const s = windowStore(old, { session: '40', alive });
  assert.deepEqual(s.get(), { pid: 5, window: 9 }, 'any session takes over the old file\'s window');
  assert.deepEqual(s.others(), []);
});

test('openForUser: a new tab in the user\'s window, never an agent\'s; a new window when they have none', async () => {
  const f = windowedSafari({ 7: ['http://127.0.0.1:4517/'] }); // the user's window, with an old review page
  const store = memStore();
  const s = safari({ pid: 5, call: f.call, store, sleep: quick });
  await s.open('https://www.ancestry.com/'); // the agent's window, 100, is now in front
  s.openForUser('http://127.0.0.1:4517/#t=new');
  assert.deepEqual(f.W[7].map(t => t.url), ['http://127.0.0.1:4517/', 'http://127.0.0.1:4517/#t=new']);
  assert.deepEqual(f.W[100].map(t => t.url), ['https://www.ancestry.com/']);
  delete f.W[7];
  s.openForUser('http://127.0.0.1:4517/#t=2');
  assert.deepEqual(f.W[101].map(t => t.url), ['http://127.0.0.1:4517/#t=2']);
  assert.deepEqual(store.get(), { pid: 5, window: 100 }, 'the agent keeps its window');
});

test('two sessions in one Safari: each opens its own window and never runs in the other\'s', async () => {
  const f = windowedSafari({ 7: ['https://www.example.org/'] }); // the user's window: no ancestry tab
  const file = tmpFile();
  const alive = () => true;
  const a = safari({ pid: 5, call: f.call, store: windowStore(file, { session: '10', alive }), sleep: quick });
  const b = safari({ pid: 5, call: f.call, store: windowStore(file, { session: '20', alive }), sleep: quick });
  await a.open('https://www.ancestry.com/a');
  assert.throws(() => b.inTab('ancestry.com', 'location.href'), /No ancestry\.com tab in Safari/, "b doesn't borrow a's tab");
  await b.open('https://www.ancestry.com/b');
  assert.deepEqual(Object.keys(f.W), ['7', '100', '101']);
  assert.equal(a.inTab('ancestry.com', 'location.href'), 'https://www.ancestry.com/a');
  assert.equal(b.inTab('ancestry.com', 'location.href'), 'https://www.ancestry.com/b');
  assert.deepEqual(b.tabs().tabs.map(t => [t.id, t.own, t.other]), [[7, false, false], [100, false, true], [101, true, false]]);
});

test('open makes the agent its own window once, then one tab per site in it', async () => {
  const f = windowedSafari();
  const store = memStore();
  const s = safari({ pid: 5, call: f.call, store, sleep: quick });
  assert.deepEqual(await s.open('https://www.familysearch.org/search'), { url: 'https://www.familysearch.org/search', host: 'www.familysearch.org', loaded: true });
  assert.deepEqual(store.get(), { pid: 5, window: 100 });
  await s.open('https://www.ancestry.com/search');
  assert.equal((await s.open('https://www.familysearch.org/tree')).url, 'https://www.familysearch.org/tree', 'waits past the old page');
  assert.deepEqual(f.W[100].map(t => t.url), ['https://www.familysearch.org/tree', 'https://www.ancestry.com/search']);
  assert.deepEqual(f.W[7].map(t => t.url), ['https://www.ancestry.com/'], "the user's window is untouched");
  // run uses the agent's ancestry tab, not the user's
  assert.equal(s.inTab('ancestry.com', 'location.href'), 'https://www.ancestry.com/search');
  assert.deepEqual(s.tabs().tabs.map(t => [t.id, t.own]), [[7, false], [100, true], [100, true]]);
  await assert.rejects(s.open('ancestry.com'), /Not a web address/);
});

test('open makes a new window when Safari restarted or the window was closed', async () => {
  const f = windowedSafari();
  const store = memStore({ pid: 4, window: 7 }); // an old Safari's window id: not ours now
  const s = safari({ pid: 5, call: f.call, store, sleep: quick });
  await s.open('https://www.ancestry.com/x');
  assert.deepEqual(store.get(), { pid: 5, window: 100 });
  assert.deepEqual(f.W[7].map(t => t.url), ['https://www.ancestry.com/']);
  delete f.W[100];
  await s.open('https://www.ancestry.com/y');
  assert.deepEqual(store.get(), { pid: 5, window: 101 });
});

test('mark puts a badge and a 🌳 title on the page once, and keeps the title marked', () => {
  const kids = [];
  const el = () => ({ style: {}, children: [], appendChild(c) { this.children.push(c); } });
  const html = { ...el(), appendChild(c) { kids.push(c); } };
  let observed, tick;
  const document = { documentElement: html, head: {}, title: 'Search', createElement: el, getElementById: id => kids.find(k => k.id === id) || null };
  let t = 1000;
  const ctx = vm.createContext({ document, Date: { now: () => t }, setInterval: f => { tick = f; }, MutationObserver: class { constructor(f) { observed = f; } observe() {} } });
  ctx.window = ctx;
  assert.equal(vm.runInContext(mark('Rossi'), ctx), 'marked');
  assert.equal(vm.runInContext(mark('Rossi'), ctx), 'marked');
  assert.equal(kids.length, 1);
  const badge = kids[0].children[0];
  assert.equal(badge.textContent, '🌳 agentree · Rossi · in use');
  t += 3 * 3600000; // three hours later, nobody has used it
  tick();
  assert.equal(badge.textContent, '🌳 agentree · Rossi · last used 3 h ago');
  ctx.__agentreeRuns = { r1: { done: false } }; // a job still running counts as in use
  tick();
  assert.equal(badge.textContent, '🌳 agentree · Rossi · in use');
  assert.equal(kids[0].style.cssText.includes('pointer-events:none'), true);
  assert.equal(document.title, '🌳 Search');
  document.title = 'Results'; // the site changes its title
  observed();
  assert.equal(document.title, '🌳 Results');
});

test('open and run mark the tab', async () => {
  const f = windowedSafari();
  const codes = [];
  const call = p => { if (p.code) codes.push(p.code); return f.call(p); };
  const s = safari({ pid: 5, call, store: memStore(), sleep: quick, label: '' });
  await s.open('https://www.ancestry.com/x');
  assert.equal(codes.filter(c => c === MARK).length, 1);
  await s.run('ancestry.com', 'page', 'return 1').catch(() => {}); // the fake page can't load page.js; the mark comes first
  assert.equal(codes.filter(c => c === MARK).length, 2);
});

test('open says when the page has not loaded in time', async () => {
  const f = windowedSafari();
  const call = p => { const r = f.call(p); if (p.id !== undefined) r.value = 'loading https://slow.example/'; return r; };
  let t = 0;
  const s = safari({ pid: 5, call, store: memStore(), sleep: quick, now: () => (t += 1000) });
  assert.deepEqual(await s.open('https://slow.example/', { timeout: 3 }), { url: 'https://slow.example/', host: 'slow.example', loaded: false });
});

test('run loads the helpers once, runs async code, returns its value', async () => {
  const f = fakeSafari();
  const s = safari({ pid: 1, call: f.call, store: memStore(), sleep: () => new Promise(r => setTimeout(r, 5)) });
  assert.deepEqual(await s.run('familysearch.org', 'familysearch', 'return typeof agentree.fs.catalog'), { done: true, value: 'function' });
  assert.deepEqual(await s.run('familysearch.org', 'familysearch', 'await new Promise(r => setTimeout(r, 20)); return { n: 2 }'), { done: true, value: { n: 2 } });
  assert.equal(f.loads(), 1);
  f.reload('www.familysearch.org'); // the page reloaded: globals are gone, so the helpers load again
  assert.equal((await s.run('familysearch.org', 'familysearch', 'return 1')).value, 1);
  assert.equal(f.loads(), 2);
  assert.equal(s.inTab('familysearch.org', "(document.cookie.match(/fssessionid=([^;]+)/)||[])[1]"), 'tok12345');
});

test('a job past the timeout keeps running; wait collects it once', async () => {
  const f = fakeSafari();
  const s = safari({ pid: 1, call: f.call, store: memStore(), sleep: ms => new Promise(r => setTimeout(r, 5)) });
  const r = await s.run('familysearch.org', 'page', 'await new Promise(r => setTimeout(r, 150)); return "late"', { timeout: 0.02 });
  assert.equal(r.done, false);
  assert.deepEqual(await s.wait('familysearch.org', r.id, 2), { done: true, value: 'late' });
  await assert.rejects(s.wait('familysearch.org', r.id, 1), /is gone/);
});

test('errors: thrown in the page, syntax error, no tab, Safari closed, unknown site', async () => {
  const f = fakeSafari();
  const s = safari({ pid: 1, call: f.call, store: memStore(), sleep: () => new Promise(r => setTimeout(r, 5)) });
  await assert.rejects(s.run('familysearch.org', 'familysearch', "throw new Error('boom')"), /In the page: boom/);
  await assert.rejects(s.run('familysearch.org', 'familysearch', 'return (('), /did not start/);
  await assert.rejects(s.run('ancestry.com', 'ancestry', 'return 1'), e => e instanceof TabError && /No ancestry\.com tab in Safari. Open one with: safari.mjs open/.test(e.message));
  await assert.rejects(safari({ pid: () => null, call: f.call, store: memStore() }).run('familysearch.org', 'page', 'return 1'), /Safari is not open/);
  await assert.rejects(s.run('familysearch.org', 'nosuch', 'return 1'), /Unknown site file/);
});

test('every site file has a host, and show prints strings as they are', () => {
  for (const s of ['ancestry', 'antenati', 'ellisisland', 'familysearch', 'findagrave', 'findmypast', 'fold3', 'matricula', 'nara', 'newspapers', 'nycvital', 'slavevoyages']) assert.ok(SITE_HOSTS[s]);
  assert.equal(show('a b'), 'a b');
  assert.equal(show({ a: 1 }), '{\n "a": 1\n}');
});

test('siteOf: one key for an archive\'s www, sign-in and other subdomains; else the host without www', () => {
  assert.equal(siteOf('https://www.familysearch.org/search'), 'familysearch.org');
  assert.equal(siteOf('https://ident.familysearch.org/signin'), 'familysearch.org');
  assert.equal(siteOf('https://familysearch.org/'), 'familysearch.org');
  assert.equal(siteOf('https://www.example.org/a'), 'example.org');
  assert.equal(siteOf('https://parish.example.org/a'), 'parish.example.org');
});

test('open reuses the site\'s tab when the page moved to another of its subdomains', async () => {
  const f = windowedSafari({});
  const s = safari({ pid: 5, call: f.call, store: memStore(), sleep: quick, label: '' });
  await s.open('https://ident.familysearch.org/signin'); // a sign-in page
  await s.open('https://www.familysearch.org/search');
  await s.open('https://familysearch.org/tree');
  assert.deepEqual(f.W[100].map(t => t.url), ['https://familysearch.org/tree']);
});

test('badgeText: in use, minutes, hours, days', () => {
  assert.equal(badgeText('', 1000, false), '🌳 agentree · in use');
  assert.equal(badgeText('Rossi', 25 * 60000, false), '🌳 agentree · Rossi · last used 25 min ago');
  assert.equal(badgeText('Rossi', 3 * 86400000, false), '🌳 agentree · Rossi · last used 3 days ago');
  assert.equal(badgeText('Rossi', 3 * 86400000, true), '🌳 agentree · Rossi · in use');
});

test('windowStore: touch notes the time and project; peek never takes over; drop and all', () => {
  const file = tmpFile();
  const running = new Set([10]);
  const a = windowStore(file, { session: '10', alive: n => running.has(n) });
  a.touch(1, 'Rossi'); // no window yet: nothing to note
  assert.equal(a.peek(), null);
  a.set({ pid: 5, window: 1 });
  a.touch(99, 'Rossi');
  assert.deepEqual(a.peek(), { pid: 5, window: 1, used: 99, project: 'Rossi' });
  running.delete(10);
  const b = windowStore(file, { session: '20', alive: n => running.has(n) });
  assert.equal(b.peek(), null, 'peek does not take over the ended window');
  assert.deepEqual(b.all(), [{ session: '10', ended: true, pid: 5, window: 1, used: 99, project: 'Rossi' }]);
  b.drop('10');
  assert.deepEqual(b.all(), []);
});

test('close: closes this session\'s agentree tabs, keeps tabs the user opened, forgets the window', async () => {
  const f = windowedSafari({ 7: ['https://www.example.org/'] });
  const file = tmpFile();
  const store = windowStore(file, { session: '10', alive: () => true });
  const s = safari({ pid: 5, call: f.call, store, sleep: quick, label: '' });
  await s.open('https://www.ancestry.com/a');
  await s.open('https://www.familysearch.org/b');
  f.W[100].push({ url: 'https://mail.example.com/', ctx: null }); // the user's own tab in the agent's window
  assert.deepEqual(s.close(), { closed: 2, left: 1 });
  assert.deepEqual(f.W[100].map(t => t.url), ['https://mail.example.com/']);
  assert.deepEqual(f.W[7].map(t => t.url), ['https://www.example.org/'], "the user's window is untouched");
  assert.equal(store.peek(), null);
  assert.equal(s.close(), null, 'nothing left to close');
});

test('cleanup: closes ended sessions\' windows, and idle ones with idleHours; forgets windows of an old browser', async () => {
  const f = windowedSafari({});
  const file = tmpFile();
  const running = new Set([10, 20, 30]);
  const alive = n => running.has(n);
  let t = 0;
  const now = () => t;
  const mk = session => safari({ pid: 5, call: f.call, store: windowStore(file, { session, alive }), sleep: quick, now, label: 'Rossi' });
  await mk('10').open('https://www.ancestry.com/a');
  await mk('20').open('https://www.ancestry.com/b');
  t = 5 * 3600000;
  await mk('30').open('https://www.ancestry.com/c');
  const all = JSON.parse(readFileSync(file, 'utf8'));
  all['40'] = { pid: 4, window: 3 }; // from before Safari restarted
  writeFileSync(file, JSON.stringify(all));
  running.delete(10);
  const me = mk('30');
  assert.deepEqual(me.cleanup().map(r => [r.session, r.state]), [['10', 'closed'], ['20', 'kept'], ['30', 'kept'], ['40', 'gone']]);
  assert.deepEqual(Object.keys(f.W), ['101', '102']);
  assert.deepEqual(me.cleanup({ idleHours: 2 }).map(r => [r.session, r.state, r.project]), [['20', 'closed', 'Rossi'], ['30', 'kept', 'Rossi']]);
  assert.deepEqual(Object.keys(f.W), ['102']);
});

test('window hook: closes the session\'s window when it ends, not on /clear', () => {
  const closed = [];
  const b = { name: 'Safari', close: () => { closed.push(1); return { closed: 2, left: 0 }; } };
  const off = { name: 'Chrome', close: () => null };
  assert.deepEqual(hookClose({ reason: 'clear' }, [b, off]), []);
  assert.deepEqual(hookClose({ reason: 'prompt_input_exit' }, [b, off]), [{ browser: 'Safari', closed: 2, left: 0 }]);
  const boom = { name: 'Chrome', close: () => { throw new Error('not running'); } };
  assert.deepEqual(hookClose({ reason: 'other' }, [boom]), []);
  assert.equal(claudePid({ CLAUDE_PID: '77' }), '77');
  assert.equal(claudePid({}, pid => pid === process.ppid ? '900 /bin/sh' : '1 /usr/local/bin/claude'), '900');
});
