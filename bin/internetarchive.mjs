#!/usr/bin/env node
// Internet Archive search adapter. Doc: skills/research-method/internetarchive.md
// Usage:
//   internetarchive.mjs search WORDS [--from YEAR] [--to YEAR] [--collection C] [--count N] [--page N]
//   internetarchive.mjs inside ID WORDS [--count N]   find words inside one book: image numbers, text, box
// Download pages with the IIIF adapter: iiif.mjs list https://archive.org/details/ID, then get internetarchive/ID FROM TO.
import { client, hits, insideHits, insideUrl, item, itemId, metadataUrl, refuseIfBlocked, searchUrl } from '../lib/internetarchive.mjs';
import { oneLine, parseArgs, sleep } from '../lib/polite.mjs';

const usage = 'Usage: internetarchive.mjs search WORDS [--from YEAR] [--to YEAR] [--collection C] [--count N] [--page N] | inside ID WORDS [--count N]';
function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

async function main() {
  let a;
  try { a = parseArgs(process.argv.slice(2)); } catch (e) { fail(`${e.message}\n${usage}`); }
  const [cmd, ...rest] = a.args;
  const c = client();
  if (cmd === 'search' && rest.length) {
    const u = searchUrl({ ...a.opt, words: rest.join(' ') });
    refuseIfBlocked();
    const r = hits(await c.json(u));
    for (const h of r.hits) console.log([h.id, h.year || '?', oneLine(h.title, 120), h.images ? `${h.images} images` : ''].filter(Boolean).join(' | '));
    console.log(`${r.total} found${r.total > r.hits.length ? `, showing ${r.hits.length} (--page for more)` : ''}. Item page: https://archive.org/details/ID`);
  } else if (cmd === 'inside' && rest.length >= 2) {
    const id = itemId(rest[0]);
    const words = rest.slice(1).join(' ');
    const count = Number(a.opt.count ?? 30);
    if (!(count >= 1)) fail('--count takes a number from 1');
    refuseIfBlocked();
    const it = item(await c.json(metadataUrl(id)));
    await sleep(1000);
    const found = insideHits(await c.json(insideUrl(it, words)));
    console.log(`${it.title}${it.year ? ` (${it.year})` : ''}${it.images ? `, ${it.images} images` : ''}`);
    for (const h of found.slice(0, count)) {
      console.log(`image ${h.image}${h.box ? `  box ${h.box.join(',')}` : ''}  ${oneLine(h.text, 260)}`);
    }
    const pages = new Set(found.map(h => h.image));
    console.log(`${found.length} matches on ${pages.size} images${found.length > count ? `, showing ${count} (--count for more)` : ''}. OCR text: check each hit on the image.`);
    if (found.length) console.log(`Images: iiif.mjs list https://archive.org/details/${id}, then get internetarchive/${id} N N. Viewer: https://archive.org/details/${id}/page/n<N-1>`);
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
