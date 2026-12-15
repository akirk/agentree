#!/usr/bin/env node
// Stand-in for `claude -p` in the autorun tests. Replies come from the JSON list in $FAKE_REPLIES,
// one per call: { stdout, stderr, exit, touch }. `touch` appends a line to the project's ledger,
// as a round that logged a find would. Each call's arguments and AGENTREE_UNATTENDED are
// appended to $FAKE_REPLIES.calls.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = process.env.FAKE_REPLIES;
if (!file) process.exit(0); // `node --test` loads every file under test/; nothing to do then
const replies = JSON.parse(readFileSync(file, 'utf8'));
const counter = `${file}.n`;
const n = existsSync(counter) ? +readFileSync(counter, 'utf8') : 0;
writeFileSync(counter, String(n + 1));
appendFileSync(`${file}.calls`, JSON.stringify({ args: process.argv.slice(2), unattended: process.env.AGENTREE_UNATTENDED }) + '\n');

const r = replies[Math.min(n, replies.length - 1)];
if (r.delay) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, r.delay); // a round that takes a while
if (r.touch) appendFileSync(join(process.cwd(), 'research', 'ledger.jsonl'), JSON.stringify({ id: `L${100 + n}`, date_logged: '2026-11-07', person: 'Anna Rossi', source: 'Town X births 1850', verbatim: 'Anna', status: 'lead', on_tree: false }) + '\n');
if (r.stderr) process.stderr.write(r.stderr);
process.stdout.write(typeof r.stdout === 'string' ? r.stdout : JSON.stringify(r.stdout));
process.exit(r.exit ?? 0);
