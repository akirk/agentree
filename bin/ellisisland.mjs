#!/usr/bin/env node
// Ellis Island arrival records adapter (command line). Doc: skills/research-method/ellisisland.md
// Usage:
//   ellisisland.mjs search LAST [--first F] [--exact-first] [--exact-last] [--sex male|female] [--born-from Y] [--born-to Y]
//                   [--from YEAR] [--to YEAR] [--state S] [--residence R] [--ship S] [--filter FIELD=VALUE] [--count N] [--page N]
//   ellisisland.mjs facets LAST [same options]     what the hits can be narrowed by (--filter values)
//   ellisisland.mjs show ID                        one passenger in full
//   ellisisland.mjs page ID                        everyone indexed on that passenger's manifest page
//   ellisisland.mjs get ID [FROM] [TO]             download manifest images FROM..TO of the passenger's film (default:
//                                                  the passenger's page and the next) into the archive
// ID is a passenger id as search prints it, or an arrival-details link.
// Settings: archives.ellisisland in agentree.json (batchSize is ignored: one image at a time; pauseSeconds). --config FILE.
import { join } from 'node:path';
import { missing, ranges } from '../lib/archive.mjs';
import { loadConfig } from '../lib/config.mjs';
import { NAME, SITE, facets, hits, pageList, passenger, passengerId, refuseIfBlocked, session, volumeOf } from '../lib/ellisisland.mjs';
import { lock, oneLine, parseArgs, sleep } from '../lib/polite.mjs';

const usage = 'Usage: ellisisland.mjs search LAST [--first F] [--exact-first] [--exact-last] [--sex male|female] [--born-from Y] [--born-to Y] [--from YEAR] [--to YEAR] [--state S] [--residence R] [--ship S] [--filter FIELD=VALUE] [--count N] [--page N] | facets LAST [same] | show ID | page ID | get ID [FROM] [TO]   [--config FILE]';
function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

// --filter may be given more than once.
function filters(argv) {
  const out = [];
  argv.forEach((a, i) => { if (a === '--filter' && argv[i + 1]) out.push(argv[i + 1]); });
  return out;
}

const searchOpts = (last, o, argv) => ({
  last, first: o.first, exactFirst: o['exact-first'], exactLast: o['exact-last'], sex: o.sex, bornFrom: o['born-from'], bornTo: o['born-to'],
  from: o.from, to: o.to, state: o.state, residence: o.residence, ship: o.ship, filter: filters(argv), count: o.count, page: o.page,
});

async function open(s, raw) {
  const id = passengerId(raw);
  const j = await s.passenger(id);
  if (!j) fail(`passenger ${id} not found`);
  return passenger(j, id);
}

async function main() {
  const argv = process.argv.slice(2);
  let a;
  try { a = parseArgs(argv, ['exact-first', 'exact-last']); } catch (e) { fail(`${e.message}\n${usage}`); }
  const [cmd, ...rest] = a.args;
  const s = session();
  if ((cmd === 'search' || cmd === 'facets') && rest.length) {
    const o = searchOpts(rest.join(' '), a.opt, argv);
    if (cmd === 'facets') o.count = 1;
    refuseIfBlocked();
    const j = await s.search(o);
    if (cmd === 'facets') {
      for (const f of facets(j)) {
        console.log(`${f.field} (${f.name})`);
        for (const v of f.values) console.log(`    ${v.count} | ${v.group ? `${v.group} > ` : ''}${v.label} | --filter '${f.field}=${v.value}'`);
      }
      return;
    }
    const r = hits(j);
    for (const h of r.hits) console.log(`${h.id} | ${h.arrived} | ${h.name} | ${oneLine(h.residence, 40)} | ${h.collection}`);
    const page = Number(o.page ?? 1), count = Math.min(Number(o.count ?? 20), 100);
    const more = r.total > page * count ? ` More: --page ${page + 1}.` : '';
    console.log(`${r.total} found${r.total > 2000 ? ' (the site shows the first 2000: narrow with facets)' : ''}.${more} Index lines: leads, not proof.`);
  } else if (cmd === 'show' && rest[0]) {
    refuseIfBlocked();
    const p = await open(s, rest[0]);
    for (const [k, v] of Object.entries(p)) {
      if (k === 'other') { for (const [ok, ov] of Object.entries(v)) console.log(`${ok}: ${ov}`); } else if (v) console.log(`${k}: ${v}`);
    }
  } else if (cmd === 'page' && rest[0]) {
    refuseIfBlocked();
    const p = await open(s, rest[0]);
    if (!p.image) fail(`${p.id} has no manifest image`);
    await sleep(1000);
    const list = pageList(await s.page(p.image));
    console.log(`${p.ship} ${p.arrived}, image ${p.frame || '?'} (${p.image})`);
    for (const x of list) console.log(`${x.id} | ${x.name} | ${x.residence}`);
    console.log(`${list.length} on this page (as indexed; read the image for the rest).`);
  } else if (cmd === 'get' && rest[0]) {
    let cfg;
    try { cfg = a.opt.config ? loadConfig(a.opt.config) : loadConfig(); } catch (e) { fail(e.message); }
    const { pauseSeconds = 3 } = cfg.archives[SITE] ?? {};
    refuseIfBlocked();
    const p = await open(s, rest[0]);
    if (!p.image) fail(`${p.id} has no manifest image`);
    await sleep(1000);
    const around = await s.images(p.image);
    const here = around.images.find(x => x.image === p.image)?.n ?? Number(p.frame);
    if (!here) fail(`could not find ${p.image} in its film`);
    const from = rest[1] ? Number(rest[1]) : here;
    const to = rest[2] ? Number(rest[2]) : rest[1] ? from : Math.min(here + 1, around.total || here + 1);
    if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from)) fail('FROM and TO must be whole numbers, TO not below FROM');
    if (around.total && to > around.total) fail(`the film has ${around.total} images`);
    const volume = volumeOf(p);
    const dir = join(cfg.paths.archive, SITE, volume);
    const todo = missing(dir, from, to, volume);
    if (!todo.length) return console.log(`all of ${from}-${to} already archived in ${dir}`);
    const release = lock(SITE, NAME);
    try {
      console.log(`${todo.length} to fetch (${ranges(todo)}) from ${p.ship} ${p.arrived}, one at a time, ${pauseSeconds} s pause`);
      // Image ids, 7 at a time from the site's list.
      const ids = new Map(around.images.map(x => [x.n, x.image]));
      const done = [], small = [], failed = [];
      for (const n of todo) {
        if (!ids.has(n)) {
          await sleep(1000);
          for (const x of (await s.images(p.image, n + 3)).images) ids.set(x.n, x.image);
        }
        const img = ids.get(n);
        let r;
        if (!img) r = 'not in the image list';
        else {
          if (done.length || failed.length) await sleep(pauseSeconds * 1000);
          r = await s.save(img, join(dir, `${volume}-${n}.jpg`));
        }
        if (r === 'ok' || r === 'exists') done.push(n);
        else if (r === 'ok (small)') { done.push(n); small.push(n); } else failed.push(`${n}: ${r}`);
      }
      console.log(`saved ${done.length}${done.length ? ` (${ranges(done)})` : ''} to ${dir}`);
      if (small.length) console.log(`small (the site's size; full size failed): ${ranges(small)}`);
      if (failed.length) console.log(`failed: ${failed.join('; ')}`);
    } finally { release(); }
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
