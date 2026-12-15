#!/usr/bin/env node
// Checks that the research log's Status block is current.
// Usage: checklog.mjs [research-log.md [ledger.jsonl]]
// With no arguments, uses paths.log and paths.ledger from the nearest agentree.json.
import { existsSync, readFileSync } from 'node:fs';
import { checkLog } from '../lib/checklog.mjs';
import { checkLedgerFile } from '../lib/ledger.mjs';
import { loadConfig } from '../lib/config.mjs';

try {
  let [logPath, ledgerPath] = process.argv.slice(2);
  let checks = {};
  if (!logPath || !ledgerPath) {
    const cfg = loadConfig();
    logPath ??= cfg.paths.log;
    ledgerPath ??= cfg.paths.ledger;
    checks = cfg.checks;
  }
  const ledger = existsSync(ledgerPath) ? checkLedgerFile(ledgerPath).entries : [];
  const problems = checkLog(readFileSync(logPath, 'utf8'), ledger, checks);
  if (problems.length) {
    console.error(`Research log status is stale (${logPath}):\n- ${problems.join('\n- ')}`);
    console.error('Update the Status block and open-questions table at the top of the research log, then commit again.');
    process.exit(1);
  }
  console.log('research log status: ok');
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
