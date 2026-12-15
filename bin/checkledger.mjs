#!/usr/bin/env node
// Checks the ledger. Usage: checkledger.mjs [ledger.jsonl]
// With no argument, uses paths.ledger from the nearest agentree.json.
import { checkLedgerFile } from '../lib/ledger.mjs';
import { loadConfig } from '../lib/config.mjs';

try {
  const file = process.argv[2] ?? loadConfig().paths.ledger;
  const { entries, errors } = checkLedgerFile(file);
  if (errors.length) {
    console.error(`${file}: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`${file}: ${entries.length} entries OK`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
