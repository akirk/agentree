#!/usr/bin/env node
// SessionEnd hook (Claude Code): when a session ends, closes its agentree window in Safari and Chrome
// (the tabs agentree marked or opened on archive sites; tabs the user opened there stay). Skips /clear:
// the session goes on after it. Silent, never blocks.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chrome } from '../lib/chrome.mjs';
import { safari } from '../lib/safari.mjs';
import { stateFile, windowStore } from '../lib/tabs.mjs';

// The running Claude Code's process id: CLAUDE_PID, else the nearest `claude` parent process.
export function claudePid(env = process.env, ps = pid => execFileSync('ps', ['-o', 'ppid=,comm=', '-p', String(pid)], { encoding: 'utf8' })) {
  if (env.CLAUDE_PID) return env.CLAUDE_PID;
  let pid = process.ppid;
  for (let i = 0; i < 4 && pid > 1; i++) {
    const [ppid, comm = ''] = ps(pid).trim().split(/\s+/);
    if (/(^|\/)claude$/.test(comm)) return String(pid);
    pid = Number(ppid);
  }
  return null;
}

// Closes the session's windows. `browsers` are safari()/chrome() for that session. Returns what closed.
export function hookClose(input, browsers) {
  if (input?.reason === 'clear') return [];
  const out = [];
  for (const b of browsers) {
    try { const r = b.close(); if (r) out.push({ browser: b.name, ...r }); } catch { /* never get in the way */ }
  }
  return out;
}

function main() {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
    const session = claudePid();
    if (!session) return 0;
    hookClose(input, [
      safari({ store: windowStore(stateFile('safari-window.json'), { session }) }),
      chrome({ store: windowStore(stateFile('chrome-window.json'), { session }) }),
    ]);
  } catch { /* never get in the way */ }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main());
