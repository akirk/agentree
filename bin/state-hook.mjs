#!/usr/bin/env node
// Stop hook, for Claude Code and Codex: after each reply in a research project, shows the user
// one line when the research notes are not saved (work since the last commit not yet documented,
// uncommitted research files, or failed checks). Silent when they are saved, outside a project,
// outside git, during an unattended run, or on any error. Never blocks.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { findConfig, loadConfig } from '../lib/config.mjs';
import { researchState, stateLine } from '../lib/state.mjs';

export function hookOutput(input, env = process.env) {
  if (env.AGENTREE_UNATTENDED === '1') return null;
  const file = findConfig(input?.cwd ?? process.cwd());
  if (!file) return null;
  const s = researchState(loadConfig(file), { transcript: input?.transcript_path ?? null });
  if (!s.git || s.saved) return null;
  return { systemMessage: stateLine(s) };
}

function main() {
  try {
    const out = hookOutput(JSON.parse(readFileSync(0, 'utf8')));
    if (out) console.log(JSON.stringify(out));
  } catch { /* never get in the way */ }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main());
