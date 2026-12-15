// Works with tabs of ONE Safari process, chosen by process id. JavaScript for Automation:
//   osascript -l JavaScript lib/safari-tab.js '{"pid":123,"host":"www.ancestry.com","code":"..."}'
// Payloads (prints JSON; { error } on failure):
//   { pid }                                   -> { tabs: [{ window, id, tab, url }] }   window = index, id = window id
//   { pid, host, code, prefer, skip }         -> { id, tab, value }  runs code in the first tab on host,
//                                                looking in window id `prefer` first, never in `skip`
//   { pid, id, tab, code }                    -> { id, tab, value }  runs code in that tab
//   { pid, open: url, site, window }          -> { id, tab }  opens url in window id `window`: in its tab on
//                                                `site` (a domain; default the url's host), else a new tab;
//                                                a new window if it's gone. With fresh: true, always a new tab
//   { pid, close: window, sites }             -> { closed, left }  closes that window's tabs marked 🌳 or
//                                                on one of `sites`
//
// Why by process id: `tell application "Safari"` reaches whichever Safari started last, and the Safari
// MCP server (safaridriver) starts its own automated copies. The user's own Safari is the one to use.
ObjC.import('Foundation');

const fc = s => s.split('').reduce((n, c) => n * 256 + c.charCodeAt(0), 0) >>> 0;
const D = $.NSAppleEventDescriptor;

function spec(want, form, seld, from) {
  const r = D.recordDescriptor;
  r.setDescriptorForKeyword(D.descriptorWithTypeCode(fc(want)), fc('want'));
  r.setDescriptorForKeyword(D.descriptorWithEnumCode(fc(form)), fc('form'));
  r.setDescriptorForKeyword(seld, fc('seld'));
  r.setDescriptorForKeyword(from, fc('from'));
  return r.coerceToDescriptorType(fc('obj '));
}
const win = w => spec('cwin', 'indx', D.descriptorWithInt32(w), D.nullDescriptor);
const winId = id => spec('cwin', 'ID  ', D.descriptorWithInt32(id), D.nullDescriptor);
const tab = (id, t) => spec('bTab', 'indx', D.descriptorWithInt32(t), winId(id));
const propOf = (p, of) => spec('prop', 'prop', D.descriptorWithTypeCode(fc(p)), of);

// Sends one Apple event; returns { value } (a descriptor) or { errn }.
function send(pid, cls, id, params) {
  const ev = D.appleEventWithEventClassEventIDTargetDescriptorReturnIDTransactionID(fc(cls), fc(id), D.descriptorWithProcessIdentifier(pid), -1, 0);
  for (const [k, v] of Object.entries(params)) ev.setParamDescriptorForKeyword(v, fc(k));
  const err = Ref();
  const reply = ev.sendEventWithOptionsTimeoutError(0x3, 60, err);
  if (!reply || reply.isNil()) return { errn: 'send failed: ' + (err[0] ? ObjC.unwrap(err[0].localizedDescription) : 'no reply') };
  const e = reply.paramDescriptorForKeyword(fc('errn'));
  if (e && !e.isNil() && e.int32Value !== 0) return { errn: e.int32Value };
  return { value: reply.paramDescriptorForKeyword(fc('----')) };
}
const text = d => (d && !d.isNil() ? ObjC.unwrap(d.stringValue) : null);
const get = (pid, p, of) => send(pid, 'core', 'getd', { '----': propOf(p, of) });

function tabs(pid) {
  const first = get(pid, 'pnam', win(1));
  if (typeof first.errn === 'string') return { error: 'cannot reach Safari: ' + first.errn };
  const out = [];
  // Windows and tabs are counted by asking for the next one until Safari says there is none.
  for (let w = 1; ; w++) {
    const idr = get(pid, 'ID  ', win(w));
    if (idr.errn !== undefined) break;
    const id = idr.value.int32Value;
    for (let t = 1; ; t++) {
      const u = get(pid, 'pURL', tab(id, t));
      if (u.errn !== undefined) break;
      out.push({ window: w, id, tab: t, url: text(u.value) || '' });
    }
  }
  return { tabs: out };
}

function hostOf(url) {
  const m = /^[a-z]+:\/\/([^/?#:]+)/i.exec(url);
  return m ? m[1].toLowerCase() : '';
}

function runIn(pid, hit, code) {
  const r = send(pid, 'sfri', 'dojs', { '----': D.descriptorWithString(code), dcnm: tab(hit.id, hit.tab) });
  if (r.errn !== undefined) return { error: 'JavaScript failed: ' + r.errn, id: hit.id, tab: hit.tab };
  return { id: hit.id, tab: hit.tab, value: text(r.value) };
}

function urlProps(url) {
  const r = D.recordDescriptor;
  r.setDescriptorForKeyword(D.descriptorWithString(url), fc('pURL'));
  return r;
}

// Is `url` on `site` (a domain: the site itself or any subdomain)?
function onSite(url, site) {
  const h = hostOf(url);
  return h === site || h.endsWith('.' + site);
}

// Closes window id `id`'s tabs that are marked 🌳 or on one of `sites`, last first so the numbers hold.
function close(pid, list, id, sites) {
  const mine = list.tabs.filter(x => x.id === id);
  let closed = 0;
  for (const x of mine.slice().reverse()) {
    const n = get(pid, 'pnam', tab(id, x.tab));
    const title = n.errn === undefined ? text(n.value) || '' : '';
    if (title.indexOf('\u{1F333}') !== 0 && !sites.some(s => onSite(x.url, s))) continue;
    if (send(pid, 'core', 'clos', { '----': tab(id, x.tab) }).errn === undefined) closed++;
  }
  return { closed, left: mine.length - closed };
}

function open(pid, list, url, id, fresh, site) {
  const h = site || hostOf(url);
  const mine = list.tabs.filter(x => x.id === id);
  if (!mine.length) {
    // The window is gone (or never was): make a new one and find it by the id that wasn't there before.
    const before = new Set(list.tabs.map(x => x.id));
    const r = send(pid, 'core', 'crel', { kocl: D.descriptorWithTypeCode(fc('docu')), prdt: urlProps(url) });
    if (r.errn !== undefined) return { error: 'could not open a window: ' + r.errn };
    const after = tabs(pid);
    if (after.error) return after;
    const hit = after.tabs.find(x => !before.has(x.id));
    return hit ? { id: hit.id, tab: hit.tab } : { error: 'opened a window but could not find it' };
  }
  let t = fresh ? undefined : (mine.find(x => onSite(x.url, h)) || {}).tab;
  if (t) {
    // Mark the old page, so a check that runs before the new one starts loading doesn't take it for loaded.
    runIn(pid, { id, tab: t }, 'window.__agentreeOld = true');
    const r = send(pid, 'core', 'setd', { '----': propOf('pURL', tab(id, t)), data: D.descriptorWithString(url) });
    if (r.errn !== undefined) return { error: 'could not load the page: ' + r.errn };
  } else {
    const at = D.recordDescriptor;
    at.setDescriptorForKeyword(winId(id), fc('kobj'));
    at.setDescriptorForKeyword(D.descriptorWithEnumCode(fc('end ')), fc('kpos'));
    const r = send(pid, 'core', 'crel', { kocl: D.descriptorWithTypeCode(fc('bTab')), prdt: urlProps(url), insh: at.coerceToDescriptorType(fc('insl')) });
    if (r.errn !== undefined) return { error: 'could not open a tab: ' + r.errn };
    t = Math.max(...mine.map(x => x.tab)) + 1;
  }
  // Make it the window's current tab: Safari slows scripts in tabs that aren't.
  send(pid, 'core', 'setd', { '----': propOf('cTab', winId(id)), data: tab(id, t) });
  return { id, tab: t };
}

function run(argv) {
  const p = JSON.parse(argv[0]);
  const list = tabs(p.pid);
  if (list.error) return JSON.stringify(list);
  if (p.open !== undefined) return JSON.stringify(open(p.pid, list, p.open, p.window, p.fresh, p.site));
  if (p.close !== undefined) return JSON.stringify(close(p.pid, list, p.close, p.sites || []));
  if (p.code === undefined) return JSON.stringify(list);
  if (p.id !== undefined) {
    const hit = list.tabs.find(x => x.id === p.id && x.tab === p.tab);
    return JSON.stringify(hit ? runIn(p.pid, hit, p.code) : { error: 'no tab' });
  }
  const h = String(p.host).toLowerCase();
  const on = x => hostOf(x.url) === h || hostOf(x.url).endsWith('.' + h);
  const skip = p.skip || [];
  const hit = list.tabs.find(x => x.id === p.prefer && on(x)) || list.tabs.find(x => on(x) && !skip.includes(x.id));
  if (!hit) return JSON.stringify({ error: 'no tab', hosts: [...new Set(list.tabs.map(x => hostOf(x.url)).filter(Boolean))] });
  return JSON.stringify(runIn(p.pid, hit, p.code));
}
