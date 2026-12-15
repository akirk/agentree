#!/usr/bin/env node
// Sets up a new research project in DIR (default: the current folder).
// Usage: init.mjs [DIR]
import { init } from '../lib/init.mjs';

const args = process.argv.slice(2);
if (args.length > 1 || args[0]?.startsWith('-')) {
  console.error('Usage: init.mjs [DIR]');
  process.exit(1);
}
try {
  const created = init(args[0] ?? '.');
  console.log(`Created:\n  ${created.join('\n  ')}`);
  console.log('Next: open agentree.json, list your family surnames with their spelling variants, and turn on the archives you use.');
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
