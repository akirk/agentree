// Runs agentree's browser helpers in the user's own Safari (macOS), not in a separate automated Safari.
// Doc: skills/research-method/browser.md. The shared part is lib/tabs.mjs.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { browserTabs, pidOf, projectLabel, stateFile, windowStore } from './tabs.mjs';

export { SITE_HOSTS, SITES, TabError, badgeText, hostOf, mark, show, siteOf, windowStore } from './tabs.mjs';

const TAB_SCRIPT = fileURLToPath(new URL('./safari-tab.js', import.meta.url));

// The user's own Safari among `ps -axo pid=,args=` lines: Safari.app's main binary without --automation
// (safaridriver starts copies with --automation for the Safari MCP server).
export const ownSafariPid = ps => pidOf(ps, /\/Safari\.app\/Contents\/MacOS\/Safari(\s|$)/, /--automation/);

// One call to lib/safari-tab.js.
export function tabCall(payload) {
  const out = execFileSync('osascript', ['-l', 'JavaScript', TAB_SCRIPT, JSON.stringify(payload)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
  return JSON.parse(out.trim());
}

const defaultPid = () => ownSafariPid(execFileSync('ps', ['-axo', 'pid=,args='], { encoding: 'utf8' }));

export function safari({ pid = defaultPid, call = tabCall, store = windowStore(stateFile('safari-window.json')), label = projectLabel(), ...rest } = {}) {
  return browserTabs({ name: 'Safari', cli: 'safari.mjs', setting: `Safari's Develop > "Allow JavaScript from Apple Events"`, pid, call, store, label, ...rest });
}
