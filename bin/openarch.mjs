#!/usr/bin/env node
// Open Archives search adapter. Doc: skills/research-method/openarch.md
// Usage:
//   openarch.mjs search NAME [--years FROM-TO] [--place P] [--birthplace P] [--role R] [--source S]
//                       [--archive CODE] [--country CC] [--sort date|-date|name|place|...] [--count N] [--page N]
//   openarch.mjs show ARCHIVE:ID        one record: people, event, source, scan link
import { client, hits, refuseIfBlocked, searchUrl, showUrl } from '../lib/openarch.mjs';
import { oneLine, parseArgs } from '../lib/polite.mjs';

const usage = 'Usage: openarch.mjs search NAME [--years FROM-TO] [--place P] [--role R] [--source S] [--archive CODE] [--sort date] [--count N] [--page N] | show ARCHIVE:ID';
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
    const url = searchUrl({ ...a.opt, name: rest.join(' ') });
    refuseIfBlocked();
    const r = hits(await c.json(url));
    for (const h of r.hits) {
      console.log([h.id, h.date || '?', h.event, h.role, h.name, h.place, h.source].map(x => oneLine(x, 60)).join(' | '));
    }
    const page = Number(a.opt.page ?? 1);
    const count = Math.min(Number(a.opt.count ?? 20), 100);
    const shown = r.hits.length ? `${(page - 1) * count + 1}-${(page - 1) * count + r.hits.length}` : 'none';
    console.log(`${r.total} found, showing ${shown}. Data via Open Archives (openarchieven.nl).`);
  } else if (cmd === 'show' && rest[0]) {
    const url = showUrl(rest[0]);
    refuseIfBlocked();
    console.log((await c.text(url)).trim());
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
