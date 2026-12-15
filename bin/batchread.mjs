#!/usr/bin/env node
// Batch reader: page images -> Claude Message Batches API -> one reading per image. Format and use: skills/research-method/batch-reader.md
// Usage:
//   batchread.mjs submit LIST OUTDIR [--model sonnet|haiku|opus|<id>] [--effort low|medium|high] [--prompt FILE] [--lang latin,italian] [--n N] [--chunk N]
//   batchread.mjs status OUTDIR
//   batchread.mjs fetch OUTDIR       writes OUTDIR/<ID>.txt per image, OUTDIR/usage.json, and prints tokens and estimated cost
// LIST: lines of "ID: image path" (readertest.mjs brief writes this). API key: ~/.anthropic-key (or ANTHROPIC_API_KEY).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PROMPT, MODELS, addUsage, buildRequest, costOf, emptyUsage, parseList, textOf, withLanguages } from '../lib/batchread.mjs';

const BRIEFS = fileURLToPath(new URL('../skills/research-method/briefs/', import.meta.url));
const usage = 'Usage: batchread.mjs submit LIST OUTDIR [--model M] [--effort E] [--prompt FILE] [--lang latin,italian] [--n N] [--chunk N] | status OUTDIR | fetch OUTDIR';
function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length;) {
  if (!args[i].startsWith('--')) { i++; continue; }
  if (args[i + 1] === undefined) fail(`${args[i]} needs a value\n${usage}`);
  opt[args[i].slice(2)] = args[i + 1];
  args.splice(i, 2);
}
const [cmd, a1, a2] = args;

// The key comes from ANTHROPIC_API_KEY, else from a file holding only the key (ANTHROPIC_API_KEY_FILE, default ~/.anthropic-key).
// A file keeps the key out of the shell environment, where Claude Code would also see it.
async function client() {
  // The SDK is the plugin's only npm dependency; plugin installs don't run npm, so say how to add it.
  let Anthropic;
  try {
    ({ default: Anthropic } = await import('@anthropic-ai/sdk'));
  } catch {
    const root = fileURLToPath(new URL('..', import.meta.url));
    fail(`The batch reader needs the Anthropic SDK. Install it once with:\n  npm install --prefix "${root}"`);
  }
  let apiKey = process.env.ANTHROPIC_API_KEY || undefined;
  const keyFile = process.env.ANTHROPIC_API_KEY_FILE || join(homedir(), '.anthropic-key');
  if (!apiKey && existsSync(keyFile)) apiKey = readFileSync(keyFile, 'utf8').trim() || undefined;
  try {
    return new Anthropic(apiKey ? { apiKey } : {});
  } catch (e) {
    fail(`No Claude API credentials: put the key alone in ${keyFile}, or set ANTHROPIC_API_KEY.\n${e.message}`);
  }
}
const stateFile = dir => join(resolve(dir), 'batch.json');
function loadState(dir) {
  const f = stateFile(dir);
  if (!existsSync(f)) fail(`${f}: not found. Run submit first.`);
  return JSON.parse(readFileSync(f, 'utf8'));
}

if (cmd === 'submit') {
  if (!a1 || !a2) fail(usage);
  const model = MODELS[opt.model ?? 'sonnet'] ?? opt.model;
  const n = opt.n ? Number(opt.n) : Infinity;
  const chunk = opt.chunk ? Number(opt.chunk) : 100;
  if (!(n > 0) || !(chunk > 0)) fail('--n and --chunk must be numbers above 0');
  let prompt = opt.prompt ? readFileSync(opt.prompt, 'utf8') : DEFAULT_PROMPT;
  if (opt.lang) {
    try {
      prompt = withLanguages(prompt, opt.lang.split(',').map(s => s.trim()).filter(Boolean), BRIEFS);
    } catch (e) { fail(e.message); }
  }
  const items = parseList(readFileSync(a1, 'utf8'), resolve(a1)).slice(0, n);
  if (!items.length) fail(`${a1}: no "ID: image" lines`);
  for (const it of items) if (!existsSync(it.image)) fail(`${it.id}: ${it.image} not found`);

  const dir = resolve(a2);
  mkdirSync(dir, { recursive: true });
  if (existsSync(stateFile(dir))) fail(`${stateFile(dir)} exists: use a new OUTDIR`);
  const c = await client();
  const batches = [];
  // Chunks keep each batch well under the 256 MB request limit (a page image is usually 0.5-2 MB as base64).
  for (let i = 0; i < items.length; i += chunk) {
    const part = items.slice(i, i + chunk);
    const b = await c.messages.batches.create({ requests: part.map(it => buildRequest(it, { model, prompt, effort: opt.effort })) });
    batches.push(b.id);
    console.log(`${b.id}: ${part.length} images submitted`);
  }
  writeFileSync(stateFile(dir), JSON.stringify({ model, effort: opt.effort ?? null, prompt: opt.prompt ?? 'default', lang: opt.lang ?? null, submitted: new Date().toISOString(), batches, items }, null, 2) + '\n');
  console.log(`${items.length} images, ${model}${opt.effort ? `, effort ${opt.effort}` : ''}. Check with: batchread.mjs status ${a2}`);
} else if (cmd === 'status') {
  if (!a1) fail(usage);
  const st = loadState(a1);
  const c = await client();
  for (const id of st.batches) {
    const b = await c.messages.batches.retrieve(id);
    const r = b.request_counts;
    console.log(`${id}: ${b.processing_status} | done ${r.succeeded}, errors ${r.errored}, expired ${r.expired}, waiting ${r.processing}`);
  }
} else if (cmd === 'fetch') {
  if (!a1) fail(usage);
  const dir = resolve(a1);
  const st = loadState(dir);
  const c = await client();
  const total = emptyUsage();
  let ok = 0;
  const problems = [];
  for (const id of st.batches) {
    const b = await c.messages.batches.retrieve(id);
    if (b.processing_status !== 'ended') fail(`${id}: still ${b.processing_status}. Try again later.`);
    for await (const r of await c.messages.batches.results(id)) {
      if (r.result.type !== 'succeeded') {
        problems.push(`${r.custom_id}: ${r.result.type}${r.result.error ? ` (${r.result.error.type ?? JSON.stringify(r.result.error)})` : ''}`);
        continue;
      }
      const m = r.result.message;
      addUsage(total, m.usage);
      if (m.stop_reason === 'refusal' || m.stop_reason === 'max_tokens') problems.push(`${r.custom_id}: stopped (${m.stop_reason})`);
      writeFileSync(join(dir, `${r.custom_id}.txt`), textOf(m) + '\n');
      ok++;
    }
  }
  const cost = costOf(st.model, total);
  writeFileSync(join(dir, 'usage.json'), JSON.stringify({ model: st.model, effort: st.effort, readings: ok, tokens: total, estimatedUSD: cost }, null, 2) + '\n');
  for (const p of problems) console.log(`problem: ${p}`);
  console.log(`${ok}/${st.items.length} readings written to ${dir}`);
  console.log(`tokens: ${total.input} in, ${total.output} out (incl. thinking), ${total.cacheRead} cache read, ${total.cacheWrite} cache write`);
  if (cost !== null && ok) {
    console.log(`estimated cost: $${cost.toFixed(3)} ($${((cost / ok) * 1000).toFixed(2)} per 1,000 images at this rate)`);
  }
} else {
  fail(usage);
}
