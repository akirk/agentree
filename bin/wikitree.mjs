#!/usr/bin/env node
// WikiTree search adapter. Doc: skills/research-method/wikitree.md
// Usage:
//   wikitree.mjs search LAST [FIRST] [--born YEAR] [--died YEAR] [--place P] [--count N] [--page N]
//   wikitree.mjs person ID [--full]  facts, parents, spouses, children, siblings, biography (first 4000 characters) and its sources
//   wikitree.mjs ancestors ID [--depth N]   ancestors in Ahnentafel order (default 4 generations, at most 10)
import { ancestors, ancestorsUrl, bio, bioUrl, client, line, matches, refuseIfBlocked, relatives, relativesUrl, searchUrl, wikiId, day } from '../lib/wikitree.mjs';
import { parseArgs, sleep } from '../lib/polite.mjs';

const usage = 'Usage: wikitree.mjs search LAST [FIRST] [--born YEAR] [--died YEAR] [--place P] [--count N] [--page N] | person ID | ancestors ID [--depth N]';
function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}
const PAUSE_MS = 1000;
const BIO_CHARS = 4000;

async function main() {
  let a;
  try { a = parseArgs(process.argv.slice(2), ['full']); } catch (e) { fail(`${e.message}\n${usage}`); }
  const [cmd, ...rest] = a.args;
  const c = client();
  if (cmd === 'search' && rest[0]) {
    const u = searchUrl({ ...a.opt, last: rest[0], first: rest.slice(1).join(' ') || undefined });
    refuseIfBlocked();
    const r = matches(await c.json(u));
    for (const p of r.people) console.log(line(p));
    console.log(`${r.total} found${r.total > r.people.length ? `, showing ${r.people.length} (--page for more)` : ''}. Profiles are leads: check their sources.`);
  } else if (cmd === 'person' && rest[0]) {
    const id = wikiId(rest[0]);
    refuseIfBlocked();
    const r = relatives(await c.json(relativesUrl(id)));
    await sleep(PAUSE_MS);
    const b = bio(await c.json(bioUrl(id)));
    console.log(line(r.person));
    console.log(`https://www.wikitree.com/wiki/${encodeURIComponent(id)}`);
    for (const [label, list] of [['Parents', r.parents], ['Spouses', r.spouses], ['Children', r.children], ['Siblings', r.siblings]]) {
      if (!list.length) continue;
      console.log(`${label}:`);
      for (const p of list) {
        const m = p.marriage_date || p.marriage_location ? `  m. ${[day(p.marriage_date), p.marriage_location].filter(Boolean).join(', ')}` : '';
        console.log(`  ${line(p)}${m}`);
      }
    }
    const max = a.opt.full ? Infinity : BIO_CHARS;
    if (b.text) console.log(`\nBiography:\n${b.text.length > max ? `${b.text.slice(0, max)}…\n(cut at ${max} of ${b.text.length} characters; --full for all)` : b.text}`);
    if (b.sources.length) {
      console.log('\nSources:');
      b.sources.forEach((s, i) => console.log(`  [${i + 1}] ${s}`));
    }
  } else if (cmd === 'ancestors' && rest[0]) {
    const id = wikiId(rest[0]);
    const depth = Number(a.opt.depth ?? 4);
    if (!(Number.isInteger(depth) && depth >= 1 && depth <= 10)) fail('--depth takes a whole number from 1 to 10');
    refuseIfBlocked();
    const list = ancestors(await c.json(ancestorsUrl(id, depth)), id);
    for (const x of list) console.log(`${String(x.n).padStart(4)}  ${'  '.repeat(x.gen)}${line(x.person)}`);
    console.log(`${list.length - 1} ancestors on WikiTree, ${depth} generations asked. Numbers: father of n is 2n, mother 2n+1.`);
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
