#!/usr/bin/env node
// NYC historical vital records (NYC Municipal Archives). Doc: skills/research-method/nycvital.md
// Usage:
//   nycvital.mjs search SURNAME [--first F] [--type birth|death|marriage|all] [--borough B] [--years FROM-TO]
//                       [--soundex] [--count N] [--page N]
//   nycvital.mjs get CERTID LINK     save the certificate PDF; LINK is the signed link from agentree.nyc.record()
// Settings: archives.nycvital in agentree.json. --config FILE to pick one.
import { existsSync, statSync } from 'node:fs';
import { loadConfig } from '../lib/config.mjs';
import { SETS, SITE, certId, checkLink, client, hits, pdfPath, refuseIfBlocked, searchUrl, soundex } from '../lib/nycvital.mjs';
import { lock, oneLine, parseArgs, sleep } from '../lib/polite.mjs';

const usage = 'Usage: nycvital.mjs search SURNAME [--first F] [--type birth|death|marriage|all] [--borough B] [--years FROM-TO] [--soundex] [--count N] [--page N] | get CERTID LINK   [--config FILE]';
function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

async function main() {
  let a;
  try { a = parseArgs(process.argv.slice(2), ['soundex']); } catch (e) { fail(`${e.message}\n${usage}`); }
  const [cmd, ...rest] = a.args;
  const c = client();
  if (cmd === 'search' && rest.length) {
    const type = a.opt.type ?? 'all';
    const types = type === 'all' ? Object.keys(SETS) : [type];
    const o = { ...a.opt, surname: rest.join(' ') };
    let urls;
    try { urls = types.map(t => searchUrl(t, o)); } catch (e) { fail(e.message); }
    const count = Math.min(Number(a.opt.count ?? 50), 1000);
    let shown = 0;
    const full = [];
    for (let i = 0; i < types.length; i++) {
      if (i) await sleep(1000);
      refuseIfBlocked();
      const rows = await c.json(urls[i]);
      // In the marriage index both rows of a couple carry the groom's code: keep people whose own surname has it.
      const own = o.soundex ? rows.filter(r => soundex(r.last_name) === soundex(o.surname)) : rows;
      for (const h of hits(types[i], own)) {
        console.log([h.id, h.date || '?', h.type, h.name, h.borough, h.age && `age ${h.age}`].filter(Boolean).map(x => oneLine(x, 60)).join(' | '));
      }
      shown += own.length;
      if (rows.length >= count) full.push(types[i]);
    }
    const page = Number(a.opt.page ?? 1);
    const more = full.length ? ` More ${full.join(', ')} hits: --page ${page + 1}.` : '';
    const brides = o.soundex && types.includes('marriage') ? ' --soundex finds grooms only in marriages: search a bride by each spelling.' : '';
    console.log(`${shown} shown.${more}${brides} Index lines from NYC Open Data: leads, not proof. Get the certificate before using one.`);
  } else if (cmd === 'get' && rest[0] && rest[1]) {
    let cfg;
    try { cfg = a.opt.config ? loadConfig(a.opt.config) : loadConfig(); } catch (e) { fail(e.message); }
    let id, link, out;
    try {
      id = certId(rest[0]);
      link = checkLink(rest[1]);
      out = pdfPath(cfg.paths.archive, id.id);
    } catch (e) { fail(e.message); }
    if (!decodeURIComponent(new URL(link).pathname).endsWith(`/${id.id}.pdf`)) fail(`That link is for another certificate, not ${id.id}`);
    if (existsSync(out) && statSync(out).size > 0) return console.log(`already archived: ${out}`);
    refuseIfBlocked();
    const release = lock(SITE,'NYC Municipal Archives');
    try {
      const r = await c.image(link, out);
      if (r === 'HTTP 403') fail('HTTP 403: the link has expired. Get a fresh one with agentree.nyc.record()');
      if (r !== 'ok') fail(`${id.id}: ${r}`);
      console.log(`saved ${out}`);
    } finally { release(); }
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
