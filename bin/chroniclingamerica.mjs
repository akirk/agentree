#!/usr/bin/env node
// Chronicling America (Library of Congress) newspaper adapter. Doc: skills/research-method/chroniclingamerica.md
// Usage:
//   chroniclingamerica.mjs search WORDS [--state S] [--from YEAR] [--to YEAR] [--paper LCCN] [--count N] [--page N] [--no-snippets]
//   chroniclingamerica.mjs text PAGE WORDS        where the words are on one page: snippet and boxes
//   chroniclingamerica.mjs get PAGE [TO]          download page images PAGE..TO of one issue into the archive
// PAGE is LCCN/DATE/ed-N/IMAGE as search prints it, or a loc.gov or chroniclingamerica.loc.gov page link.
// Settings: archives.chroniclingamerica in agentree.json (batchSize, pauseSeconds). --config FILE to pick one.
import { join } from 'node:path';
import { missing, ranges } from '../lib/archive.mjs';
import { SITE, client, hits, page, pageJsonUrl, pageRef, refText, refuseIfBlocked, searchUrl, snippet, volumeOf, wordsUrl } from '../lib/chroniclingamerica.mjs';
import { loadConfig } from '../lib/config.mjs';
import { download, lock, oneLine, parseArgs, sleep } from '../lib/polite.mjs';

const usage = 'Usage: chroniclingamerica.mjs search WORDS [--state S] [--from YEAR] [--to YEAR] [--paper LCCN] [--count N] [--page N] [--no-snippets] | text PAGE WORDS | get PAGE [TO]   [--config FILE]';
function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

async function main() {
  let a;
  try { a = parseArgs(process.argv.slice(2), ['no-snippets']); } catch (e) { fail(`${e.message}\n${usage}`); }
  const [cmd, ...rest] = a.args;
  const c = client();
  if (cmd === 'search' && rest.length) {
    const words = rest.join(' ');
    const u = searchUrl({ ...a.opt, words });
    refuseIfBlocked();
    const r = hits(await c.json(u));
    for (const h of r.hits) {
      console.log(`${h.ref} | ${h.date} | ${oneLine(h.paper, 80)} | image ${h.image}`);
      if (!a.opt['no-snippets'] && h.snippetUrl) {
        await sleep(1000);
        const s = snippet(await c.json(h.snippetUrl));
        if (s.snippet) console.log(`    ${oneLine(s.snippet, 300)}`);
        if (s.boxes.length) console.log(`    boxes ${s.boxes.slice(0, 4).map(b => b.join(',')).join('  ')}`);
      }
    }
    console.log(`${r.total} pages found${r.total > r.hits.length ? `, showing ${r.hits.length} (--page for more)` : ''}. OCR text: check each hit on the image.`);
  } else if (cmd === 'text' && rest.length >= 2) {
    const ref = pageRef(rest[0]);
    if (!ref.image) fail('Give a page: LCCN/DATE/ed-N/IMAGE');
    refuseIfBlocked();
    const p = page(await c.json(pageJsonUrl(ref)));
    if (!p.segment) fail(`${refText(ref)}: this page has no text`);
    await sleep(1000);
    const s = snippet(await c.json(wordsUrl(p.segment, rest.slice(1).join(' '))));
    console.log(`${p.title}, image ${ref.image}${p.images ? ` of ${p.images}` : ''}`);
    console.log(s.snippet ? oneLine(s.snippet, 600) : 'no match on this page');
    if (s.boxes.length) console.log(`boxes ${s.boxes.map(b => b.join(',')).join('  ')}`);
  } else if (cmd === 'get' && rest[0]) {
    let cfg;
    try { cfg = a.opt.config ? loadConfig(a.opt.config) : loadConfig(); } catch (e) { fail(e.message); }
    const set = cfg.archives[SITE] ?? {};
    const ref = pageRef(rest[0]);
    const from = ref.image ?? fail('Give the first image: LCCN/DATE/ed-N/IMAGE');
    const to = rest[1] ? Number(rest[1]) : from;
    if (!(Number.isInteger(to) && to >= from)) fail('TO must be a whole number, not below the first image');
    const volume = volumeOf(ref);
    const dir = join(cfg.paths.archive, SITE, volume);
    const todo = missing(dir, from, to, volume);
    if (!todo.length) return console.log(`all of ${from}-${to} already archived in ${dir}`);
    refuseIfBlocked();
    const release = lock(SITE, 'Library of Congress');
    try {
      const { batchSize = 1, pauseSeconds = 3 } = set;
      console.log(`${todo.length} to fetch (${ranges(todo)}), ${batchSize} at a time, ${pauseSeconds} s pause`);
      // Each page's image address comes from its own JSON page, looked up just before the download.
      const urlOf = async n => {
        const p = page(await c.json(pageJsonUrl({ ...ref, image: n })));
        if (p.images && n > p.images) return null;
        return p.image;
      };
      const r = await download(c, urlOf, todo, dir, volume, { batchSize, pauseSeconds });
      console.log(`saved ${r.ok.length}${r.ok.length ? ` (${ranges(r.ok)})` : ''} to ${dir}`);
      if (r.failed.length) console.log(`failed: ${r.failed.join('; ')}`);
      if (r.stopped) fail(`STOPPED: ${r.stopped}`, 3);
    } finally { release(); }
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
