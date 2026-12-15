#!/usr/bin/env node
// Enslaved.org search adapter: people, events, places and sources from slavery databases.
// Doc: skills/research-method/enslaved.md
// Usage:
//   enslaved.mjs search WORDS [--type people|events|places|sources] [--years YYYY[-YYYY]] [--sex male|female] [--status S] [--count N] [--page N]
//   enslaved.mjs show ID            one record (person/Q123, event/Q123, ...): every field, linked records, citation
import { MAX_COUNT, PERSON_EXTRA, client, fetchConnections, record, recordId, recordUrl, refuseIfBlocked, search, searchUrl, showText } from '../lib/enslaved.mjs';
import { oneLine, parseArgs, sleep } from '../lib/polite.mjs';

const usage = 'Usage: enslaved.mjs search WORDS [--type people|events|places|sources] [--years YYYY[-YYYY]] [--sex male|female] [--status S] [--count N] [--page N] | show ID';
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
      console.log([h.id, h.title, h.fields.map(([k, v]) => `${k}: ${v}`).join('; ')].map(x => oneLine(x, 90)).join(' | '));
    }
    const page = Number(a.opt.page ?? 1);
    const count = Math.min(Number(a.opt.count ?? 20), MAX_COUNT);
    const shown = r.items.length ? `${(page - 1) * count + 1}-${(page - 1) * count + r.items.length}` : 'none';
    console.log(`${r.total} found, showing ${shown}. Data via Enslaved.org (CC BY 4.0).`);
  } else if (cmd === 'show' && rest[0]) {
    let id;
    try { id = recordId(rest[0]); } catch (e) { fail(e.message); }
    refuseIfBlocked();
    const main = await c.json(recordUrl(id.kind, id.qid));
    const extra = [];
    for (const type of id.kind === 'person' ? PERSON_EXTRA : []) {
      await sleep(1000);
      extra.push(await c.json(recordUrl(type, id.qid)));
    }
    await sleep(1000);
    const conn = await fetchConnections(c, id.kind, id.qid);
    console.log(showText(record(id.kind, id.qid, main, extra, conn)));
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
