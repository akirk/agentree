#!/usr/bin/env node
// Last Seen search adapter: "Information Wanted" ads after slavery. Doc: skills/research-method/lastseen.md
// Usage:
//   lastseen.mjs search [WORDS] [--place P] [--year YYYY] [--tag T] [--type ad|obituary|letter|all] [--count N] [--page N]
//   lastseen.mjs show ID            one item: newspaper, date, places, tags, transcription, citation
import { MAX_COUNT, client, refuseIfBlocked, search, searchUrl, showText, fields, showUrl } from '../lib/lastseen.mjs';
import { oneLine, parseArgs } from '../lib/polite.mjs';

const usage = 'Usage: lastseen.mjs search [WORDS] [--place P] [--year YYYY] [--tag T] [--type ad|obituary|letter|all] [--count N] [--page N] | show ID';
function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

async function main() {
  let a;
  try { a = parseArgs(process.argv.slice(2)); } catch (e) { fail(`${e.message}\n${usage}`); }
  const [cmd, ...rest] = a.args;
  const c = client();
  if (cmd === 'search') {
    let url;
    try { url = searchUrl({ ...a.opt, terms: rest.join(' ') }); } catch (e) { fail(`${e.message}\n${usage}`); }
    refuseIfBlocked();
    const r = await search(c, url);
    for (const h of r.items) {
      console.log([h.id, h.date || '?', h.title, h.newspaper, h.placesNamed.join('; ')].map(x => oneLine(x, 70)).join(' | '));
    }
    const page = Number(a.opt.page ?? 1);
    const count = Math.min(Number(a.opt.count ?? 20), MAX_COUNT);
    const shown = r.items.length ? `${(page - 1) * count + 1}-${(page - 1) * count + r.items.length}` : 'none';
    console.log(`${r.total} found, showing ${shown}. Data via Last Seen: Finding Family After Slavery (informationwanted.org).`);
  } else if (cmd === 'show' && rest[0]) {
    const url = showUrl(rest[0]);
    refuseIfBlocked();
    console.log(showText(fields(await c.json(url))));
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
