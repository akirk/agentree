// Works with tabs of the user's Google Chrome. JavaScript for Automation:
//   osascript -l JavaScript lib/chrome-tab.js '{"pid":123,"host":"www.ancestry.com","code":"..."}'
// The same payloads as lib/safari-tab.js (prints JSON; { error } on failure):
//   { pid }                        -> { tabs: [{ window, id, tab, url }] }   window = index, id = window id
//   { pid, host, code, prefer, skip } -> { id, tab, value }  first tab on host, window id `prefer` first,
//                                     never windows in `skip`
//   { pid, id, tab, code }         -> { id, tab, value }
//   { pid, open: url, site, window } -> { id, tab }  in window `window`: its tab on `site` (a domain;
//                                     default the url's host), else a new tab; a new window if it's gone.
//                                     With fresh: true, always a new tab
//   { pid, close: window, sites }  -> { closed, left }  closes its tabs marked 🌳 or on one of `sites`
// Running code needs Chrome's View > Developer > "Allow JavaScript from Apple Events".
function hostOf(url) {
  const m = /^[a-z]+:\/\/([^/?#:]+)/i.exec(url);
  return m ? m[1].toLowerCase() : '';
}

function tabs(C) {
  const out = [];
  C.windows().forEach((w, wi) => {
    const id = w.id();
    w.tabs().forEach((t, ti) => out.push({ window: wi + 1, id, tab: ti + 1, url: t.url() || '' }));
  });
  return { tabs: out };
}

function runIn(C, id, t, code) {
  try {
    const v = C.windows.byId(id).tabs[t - 1].execute({ javascript: code });
    return { id, tab: t, value: v === undefined || v === null ? null : String(v) };
  } catch (e) {
    return { error: 'JavaScript failed: ' + e.message, id, tab: t };
  }
}

function onSite(url, site) {
  const h = hostOf(url);
  return h === site || h.endsWith('.' + site);
}

// Closes window id `id`'s tabs that are marked 🌳 or on one of `sites`, last first so the numbers hold.
function close(C, list, id, sites) {
  const mine = list.tabs.filter(x => x.id === id);
  let closed = 0;
  for (const x of mine.slice().reverse()) {
    const t = C.windows.byId(id).tabs[x.tab - 1];
    let title = '';
    try { title = t.title() || ''; } catch (e) { /* closing anyway only if on a site */ }
    if (title.indexOf('\u{1F333}') !== 0 && !sites.some(s => onSite(x.url, s))) continue;
    try { t.close(); closed++; } catch (e) { /* already gone */ }
  }
  return { closed, left: mine.length - closed };
}

function open(C, list, url, id, fresh, site) {
  const h = site || hostOf(url);
  const mine = list.tabs.filter(x => x.id === id);
  if (!mine.length) {
    const w = C.Window().make();
    w.activeTab.url = url;
    return { id: w.id(), tab: 1 };
  }
  const w = C.windows.byId(id);
  let t = fresh ? undefined : (mine.find(x => onSite(x.url, h)) || {}).tab;
  if (t) {
    // Mark the old page, so a check that runs before the new one starts loading doesn't take it for loaded.
    runIn(C, id, t, 'window.__agentreeOld = true');
    w.tabs[t - 1].url = url;
  } else {
    w.tabs.push(C.Tab({ url }));
    t = w.tabs.length;
  }
  w.activeTabIndex = t; // Chrome slows timers in tabs that aren't showing
  return { id, tab: t };
}

function run(argv) {
  const p = JSON.parse(argv[0]);
  const C = Application('Google Chrome');
  if (!C.running()) return JSON.stringify({ error: 'cannot reach Chrome: not running' });
  let list;
  try { list = tabs(C); } catch (e) { return JSON.stringify({ error: 'cannot reach Chrome: ' + e.message }); }
  try {
    if (p.open !== undefined) return JSON.stringify(open(C, list, p.open, p.window, p.fresh, p.site));
  } catch (e) { return JSON.stringify({ error: 'could not open the page: ' + e.message }); }
  try {
    if (p.close !== undefined) return JSON.stringify(close(C, list, p.close, p.sites || []));
  } catch (e) { return JSON.stringify({ error: 'could not close the tabs: ' + e.message }); }
  if (p.code === undefined) return JSON.stringify(list);
  if (p.id !== undefined) {
    const hit = list.tabs.find(x => x.id === p.id && x.tab === p.tab);
    return JSON.stringify(hit ? runIn(C, hit.id, hit.tab, p.code) : { error: 'no tab' });
  }
  const h = String(p.host).toLowerCase();
  const on = x => hostOf(x.url) === h || hostOf(x.url).endsWith('.' + h);
  const skip = p.skip || [];
  const hit = list.tabs.find(x => x.id === p.prefer && on(x)) || list.tabs.find(x => on(x) && !skip.includes(x.id));
  if (!hit) return JSON.stringify({ error: 'no tab', hosts: [...new Set(list.tabs.map(x => hostOf(x.url)).filter(Boolean))] });
  return JSON.stringify(runIn(C, hit.id, hit.tab, p.code));
}
