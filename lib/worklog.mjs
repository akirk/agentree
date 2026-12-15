// Research work in a Claude Code session transcript after a given time: reader agents, images
// viewed, downloads and crops, browser steps, web lookups. Work since the last commit of the notes
// counts as not yet documented.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const IMAGE = /\.(jpe?g|png|tiff?|webp|gif|pdf)$/i;
// Commands that fetch or make record images. Read-only helpers (ledger, names, tree, checks) don't count.
const WORK_COMMAND = /\b(familysearch|iiif|downloads|batchread|archive)\.mjs\b|\btools\/(pages|half|box|compare|crop)\w*\.py\b/;
const BROWSER = /browser|chrome|safari|playwright/i;
// Tab housekeeping (closing, listing or switching tabs) isn't research.
const TAB_HOUSEKEEPING = /(close|list|switch)_?tabs?$|tabs_context/i;

export const KINDS = {
  agents: ['reader agent', 'reader agents'],
  images: ['image viewed', 'images viewed'],
  commands: ['download or crop', 'downloads or crops'],
  browser: ['browser step', 'browser steps'],
  web: ['web lookup', 'web lookups'],
};

export function kindOf({ name, input = {} }) {
  if (name === 'Agent' || name === 'Task') return 'agents';
  if (name === 'Read' && IMAGE.test(input.file_path ?? '')) return 'images';
  if (name === 'Bash' && WORK_COMMAND.test(input.command ?? '')) return 'commands';
  if (name === 'WebFetch' || name === 'WebSearch') return 'web';
  if (name.startsWith('mcp__') && BROWSER.test(name) && !TAB_HOUSEKEEPING.test(name)) return 'browser';
  return null;
}

// Counts of each kind of work in the transcript after sinceMs (0 = the whole session).
export function workSince(text, sinceMs = 0) {
  const counts = {};
  for (const line of text.split('\n')) {
    if (!line.includes('"tool_use"')) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    // Lines without a timestamp (Claude Code's 'api-request-blob' copies of earlier messages) would
    // compare as NaN and slip past the cutoff, counting old work again; the real message is counted once.
    const at = Date.parse(e.timestamp);
    if (!(at > sinceMs)) continue;
    for (const block of e.message?.content ?? []) {
      if (block?.type !== 'tool_use') continue;
      const k = kindOf(block);
      if (k) counts[k] = (counts[k] ?? 0) + 1;
    }
  }
  return counts;
}

export function workLabel(counts) {
  return Object.keys(KINDS).filter(k => counts[k]).map(k => `${counts[k]} ${KINDS[k][counts[k] === 1 ? 0 : 1]}`).join(', ');
}

// The newest Claude Code transcript for a folder: what the agent's own session is writing to.
export function newestTranscript(cwd, home = homedir()) {
  const dir = join(home, '.claude', 'projects', resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-'));
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter(f => f.endsWith('.jsonl')).map(f => join(dir, f));
  if (!files.length) return null;
  return files.reduce((a, b) => (statSync(b).mtimeMs > statSync(a).mtimeMs ? b : a));
}
