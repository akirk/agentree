#!/usr/bin/env node
// FreeBMD search adapter: the GRO birth, marriage and death indexes for England and Wales.
// Doc: skills/research-method/freebmd.md
// Usage:
//   freebmd.mjs search SURNAME [--given G] [--type births|deaths|marriages|all] [--years FROM-TO] [--quarter Q]
//                      [--spouse SURNAME] [--spouse-given G] [--age A] [--district D] [--county C]
//                      [--vol V] [--pg P] [--exact] [--soundex] [--links] [--count N] [--page N]
//   freebmd.mjs page TYPE YEAR QUARTER VOL PAGE [SURNAME]   everyone on one index page (a marriage's other party)
import { client, form, FORM_URL, infoUrl, refuseIfBlocked, results, searchUrl, when } from '../lib/freebmd.mjs';
import { oneLine, parseArgs, sleep } from '../lib/polite.mjs';

const usage = 'Usage: freebmd.mjs search SURNAME [--given G] [--type births|deaths|marriages] [--years FROM-TO] [--quarter Q] [--spouse SURNAME] [--district D] [--county C] [--age A] [--exact] [--soundex] [--links] [--count N] [--page N] | page TYPE YEAR QUARTER VOL PAGE [SURNAME]';
function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

const LETTER = { Births: 'B', Deaths: 'D', Marriages: 'M' };

async function run(c, opts, { links, count, page }) {
  refuseIfBlocked();
  const f = form(await c.text(FORM_URL));
  const url = searchUrl(opts, f);
  await sleep(Number(process.env.AGENTREE_TEST_BASE ? 0 : 1000));
  const r = results(await c.text(url));
  if (r.message) fail(`FreeBMD: ${r.message}`);
  const from = (page - 1) * count;
  const shown = r.hits.slice(from, from + count);
  for (const h of shown) {
    const extra = h.extra ? `${h.extraLabel || 'note'} ${h.extra}` : '';
    const line = [LETTER[h.type], when(h), `${h.surname} ${h.given}`.trim(), extra, h.district + (h.districtDoubt ? ' (district in doubt)' : ''), `${h.vol} ${h.page}`.trim(), h.scan ? 'scan' : ''];
    console.log(line.filter(Boolean).map(x => oneLine(x, 60)).join(' | '));
    if (links) console.log(`  ${infoUrl(h, r.db)}`);
  }
  const range = shown.length ? `${from + 1}-${from + shown.length}` : 'none';
  console.log(`${r.hits.length} found, showing ${range}${r.hits.length > from + count ? ` (--page ${page + 1} for more)` : ''}. Index entries via FreeBMD (freebmd.org.uk), not records.`);
}

async function main() {
  let a;
  try { a = parseArgs(process.argv.slice(2), ['exact', 'soundex', 'links']); } catch (e) { fail(`${e.message}\n${usage}`); }
  const [cmd, ...rest] = a.args;
  const o = a.opt;
  const count = Number(o.count ?? 50);
  const page = Number(o.page ?? 1);
  if (!(count >= 1) || !(page >= 1)) fail('--count and --page take numbers from 1');
  const c = client();
  if (cmd === 'search' && rest.length === 1) {
    await run(c, {
      surname: rest[0], given: o.given, type: o.type, years: o.years, quarter: o.quarter,
      spouseSurname: o.spouse, spouseGiven: o['spouse-given'], age: o.age, district: o.district, county: o.county,
      vol: o.vol, pg: o.pg, exact: o.exact, soundex: o.soundex,
    }, { links: o.links, count, page });
  } else if (cmd === 'search' && rest.length > 1) {
    fail('Give the surname alone; given names go in --given');
  } else if (cmd === 'page' && rest.length >= 5) {
    const [type, year, quarter, vol, pg, surname] = rest;
    if (!/^\d{4}$/.test(year)) fail(`YEAR must be four digits (got ${year})`);
    await run(c, { surname: surname ?? '*', type, years: year, quarter, vol, pg }, { links: o.links, count, page });
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
