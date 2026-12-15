import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chrome, ownChromePid } from '../lib/chrome.mjs';
import { TabError } from '../lib/tabs.mjs';

test('ownChromePid skips helpers and copies other tools started', () => {
  const ps = [
    ' 40 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/1/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper --type=renderer',
    ' 41 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9222 --user-data-dir=/tmp/x',
    ' 42 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].join('\n');
  assert.equal(ownChromePid(ps), 42);
  assert.equal(ownChromePid(ps.split('\n').slice(0, 2).join('\n')), null);
});

const memStore = (v = null) => ({ get: () => v, set: x => { v = x; } });

test('chrome: open, run and messages name Chrome and chrome.mjs', async () => {
  const W = {};
  const call = p => {
    if (p.open) { W[9] = p.open; return { id: 9, tab: 1 }; }
    if (p.code === undefined) return { tabs: Object.entries(W).map(([id, url]) => ({ window: 1, id: Number(id), tab: 1, url })) };
    if (p.id !== undefined) return { id: 9, tab: 1, value: p.code === 'window.__agentreeOld = true' ? null : 'complete ' + W[9] };
    if (p.host === 'ancestry.com' && W[9]) return { id: 9, tab: 1, value: 'marked' };
    return { error: 'no tab' };
  };
  const store = memStore();
  const c = chrome({ pid: 3, call, store, sleep: () => Promise.resolve() });
  await assert.rejects(c.run('ancestry.com', 'page', 'return 1'), e => e instanceof TabError && /No ancestry\.com tab in Chrome\. Open one with: chrome\.mjs open/.test(e.message));
  assert.deepEqual(await c.open('https://www.ancestry.com/'), { url: 'https://www.ancestry.com/', host: 'www.ancestry.com', loaded: true });
  assert.deepEqual(store.get(), { pid: 3, window: 9 });
  assert.deepEqual(c.tabs().tabs.map(t => t.own), [true]);
  await assert.rejects(chrome({ pid: () => null, call, store }).open('https://x.example/'), /Chrome is not open/);
  const off = chrome({ pid: 3, call: () => ({ error: 'JavaScript failed: turned off' }), store });
  assert.throws(() => off.inTab('ancestry.com', '1'), /View > Developer > "Allow JavaScript from Apple Events"/);
});
