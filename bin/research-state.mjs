#!/usr/bin/env node
// Says whether the research notes are saved: documented (no research work in this session since
// the notes were last committed), committed, and passing the checks.
// Usage: research-state.mjs [--transcript FILE]   (in a research project; uses the nearest agentree.json)
// Without --transcript, uses the newest Claude Code transcript for this folder.
// Exit 0 = saved, 1 = not saved (what's left is listed), 2 = no project or not a git repository.
import { loadConfig } from '../lib/config.mjs';
import { researchState, stateLine } from '../lib/state.mjs';
import { newestTranscript } from '../lib/worklog.mjs';

try {
  const args = process.argv.slice(2);
  const i = args.indexOf('--transcript');
  const transcript = i >= 0 ? args[i + 1] : newestTranscript(process.cwd());
  const s = researchState(loadConfig(), { transcript });
  console.log(stateLine(s));
  for (const p of s.problems) console.log(`\n${p}`);
  process.exit(!s.git ? 2 : s.saved ? 0 : 1);
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
