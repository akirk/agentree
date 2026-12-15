// Runs agentree's browser helpers in the user's own Google Chrome (macOS), the same way lib/safari.mjs
// does in Safari. Doc: skills/research-method/browser.md. The shared part is lib/tabs.mjs.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { browserTabs, pidOf, projectLabel, stateFile, windowStore } from './tabs.mjs';

const TAB_SCRIPT = fileURLToPath(new URL('./chrome-tab.js', import.meta.url));

// The user's own Chrome among `ps -axo pid=,args=` lines: the main binary, not a copy another tool started
// with its own profile folder or remote debugging.
export const ownChromePid = ps => pidOf(ps, /\/Google Chrome\.app\/Contents\/MacOS\/Google Chrome(\s|$)/, /--user-data-dir|--remote-debugging/);

export function chromeCall(payload) {
  const out = execFileSync('osascript', ['-l', 'JavaScript', TAB_SCRIPT, JSON.stringify(payload)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
  return JSON.parse(out.trim());
}

const defaultPid = () => ownChromePid(execFileSync('ps', ['-axo', 'pid=,args='], { encoding: 'utf8' }));

export function chrome({ pid = defaultPid, call = chromeCall, store = windowStore(stateFile('chrome-window.json')), label = projectLabel(), ...rest } = {}) {
  return browserTabs({ name: 'Chrome', cli: 'chrome.mjs', setting: `Chrome's View > Developer > "Allow JavaScript from Apple Events"`, pid, call, store, label, ...rest });
}
