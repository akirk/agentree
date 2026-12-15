#!/usr/bin/env node
// PreToolUse hook (Bash), for Claude Code and Codex: blocks a `git commit` when the ledger or
// register maps have problems, the tree doesn't match the ledger, or the research log's Status is stale.
// During an unattended run (AGENTREE_UNATTENDED=1), also when a tree addition isn't marked review "pending".
// Does nothing outside a project with an agentree.json, or for any other command.
// Exit 2 = block the command and show stderr to the agent.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findConfig, loadConfig } from '../lib/config.mjs';
import { checkProject } from '../lib/projectcheck.mjs';

export function commitDir(command, cwd) {
  if (!/\bgit\b[^|;&]*\bcommit\b/.test(command)) return null;
  const c = command.match(/\bgit\s+-C\s+("[^"]+"|'[^']+'|\S+)/);
  return c ? resolve(cwd, c[1].replace(/^["']|["']$/g, '')) : cwd;
}

function main() {
  let input;
  try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { return 0; }
  const dir = commitDir(input?.tool_input?.command ?? '', input?.cwd ?? process.cwd());
  if (!dir) return 0;
  const file = findConfig(dir);
  if (!file) return 0;
  try {
    const out = checkProject(loadConfig(file), { unattended: process.env.AGENTREE_UNATTENDED === '1' });
    if (!out.length) return 0;
    console.error(`Commit blocked.\n${out.join('\n')}\nThen commit again.`);
    return 2;
  } catch (e) {
    console.error(`agentree commit check failed: ${e.message}`);
    return 2;
  }
}

// Compare as URLs, so paths with spaces or Windows drive letters still match.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main());
