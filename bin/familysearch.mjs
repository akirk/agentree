#!/usr/bin/env node
// FamilySearch adapter. Doc: skills/research-method/familysearch.md
// Usage:
//   familysearch.mjs film FILM                        save the film's image list to <archive>/familysearch/FILM/images.txt
//   familysearch.mjs waypoint ID COLLECTION [VOLUME]  list sub-waypoints; with VOLUME, save its image list there
//   familysearch.mjs get VOLUME FROM TO [--prefix P]  download images FROM..TO not yet archived
//   familysearch.mjs ark ARK [OUTFILE]                one image by ARK (default <archive>/familysearch/<singleFolder or by-id>/<ARK>.jpg)
//   familysearch.mjs info ARK                         film and image fields of one image ARK
//   familysearch.mjs access ARK [ARK...]              who may see each image (no download)
//   familysearch.mjs access FILM|VOLUME [N...]        the same for images N of a film or saved list (default image 10)
//   familysearch.mjs search 'q.surname=X&...' [--collection C] [--place P]
//   familysearch.mjs catalog PLACE                    catalog titles for a place (id, title)
//   familysearch.mjs item ID                          films of a catalog item (film, contents)
//   familysearch.mjs token [safari]                   copy the session token from a signed-in Safari tab (macOS)
//   familysearch.mjs token download                   file the token saved by agentree.fs.saveToken() (any browser)
//   familysearch.mjs token -                          read the token from stdin
// Settings: archives.familysearch in agentree.json (batchSize, pauseSeconds, tokenFile, singleFolder). --config FILE to pick one.
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { missing, ranges } from '../lib/archive.mjs';
import { loadConfig } from '../lib/config.mjs';
import { arkOf, blockedUntil, checkAccess, cleanToken, client, download, filmId, lock, tokenFile, tokenFromSafari, writeToken } from '../lib/familysearch.mjs';

function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}
const usage = `Usage: familysearch.mjs film FILM | waypoint ID COLLECTION [VOLUME] | get VOLUME FROM TO [--prefix P] | ark ARK [OUT] | info ARK | access ARK... | access FILM|VOLUME [N...] | search QUERY [--collection C] [--place P] | catalog PLACE | item ID | token [safari|download|-]   [--config FILE]`;

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length;) {
  if (!args[i].startsWith('--')) { i++; continue; }
  if (args[i + 1] === undefined) fail(`${args[i]} needs a value\n${usage}`);
  opt[args[i].slice(2)] = args[i + 1];
  args.splice(i, 2);
}
const [cmd, ...rest] = args;

let cfg;
try { cfg = opt.config ? loadConfig(opt.config) : loadConfig(); } catch (e) { fail(e.message); }
const fsCfg = cfg.archives.familysearch ?? {};
const tf = tokenFile(fsCfg);
const site = join(cfg.paths.archive, 'familysearch');
const fs = client({ tokenFile: tf });
const num = s => (/^\d+$/.test(s ?? '') && Number(s) >= 1 ? Number(s) : fail(`Not an image number: ${s}\n${usage}`));
const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, local
// Access text for an image whose download was refused. A 200 from the viewer means it opens there but won't download.
const refused = r => (r.status === 200 ? 'viewer opens it, but the download was refused' : r.text);

async function main() {
  if (cmd === 'token') {
    const how = rest[0] ?? 'safari';
    let t;
    if (how === 'safari') {
      t = tokenFromSafari();
      if (!t) fail('No signed-in familysearch.org tab found in Safari (or Develop > Allow JavaScript from Apple Events is off).\nIn another browser: run agentree.fs.saveToken() in a signed-in tab, then familysearch.mjs token download.');
    } else if (how === 'download') {
      // Browsers add " (1)" to repeated names: take the newest, delete them all.
      const dir = cfg.paths.downloads;
      const files = (existsSync(dir) ? readdirSync(dir) : []).filter(f => /^agentree-familysearch-token( ?\(\d+\))?\.txt$/.test(f))
        .map(f => join(dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
      if (!files.length) fail(`No agentree-familysearch-token.txt in ${dir}. Run agentree.fs.saveToken() in a signed-in familysearch.org tab first.`);
      t = readFileSync(files[0], 'utf8');
      for (const f of files) rmSync(f);
    } else if (how === '-') {
      t = readFileSync(0, 'utf8');
    } else fail(usage);
    t = cleanToken(t);
    if (!t) fail('That is not a FamilySearch session token.');
    writeToken(tf, t);
    return console.log(`token saved to ${tf}`);
  }
  const until = blockedUntil();
  if (until && ['film', 'waypoint', 'get', 'ark', 'info', 'access', 'search', 'catalog', 'item'].includes(cmd)) {
    fail(`Blocked: FamilySearch answered 429 recently. Wait until ${until.toLocaleTimeString()}, then test one image before any batch.`, 2);
  }

  if (cmd === 'film' && rest[0]) {
    const film = filmId(rest[0]);
    const arks = await fs.film(film);
    if (!arks.length) fail(`Film ${film}: no images returned (restricted, or not a digital film number?)`);
    const dir = join(site, film);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'images.txt'), arks.join('\n') + '\n');
    console.log(`${arks.length} images -> ${join(dir, 'images.txt')}`);
  } else if (cmd === 'waypoint' && rest[0] && rest[1]) {
    const { children, arks } = await fs.waypoint(rest[0], rest[1]);
    for (const c of children) console.log(`${c.id}\t${c.title}`);
    if (rest[2]) {
      if (!arks.length) fail('No images at this waypoint; pick one of the sub-waypoints above.');
      const dir = join(site, rest[2]);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'images.txt'), arks.join('\n') + '\n');
      console.log(`${arks.length} images -> ${join(dir, 'images.txt')}`);
    } else {
      console.log(`${children.length} sub-waypoints, ${arks.length} images (add a VOLUME name to save the image list)`);
    }
  } else if (cmd === 'get' && rest.length >= 3) {
    const volume = rest[0];
    const [from, to] = [num(rest[1]), num(rest[2])];
    if (to < from) fail('TO must not be below FROM');
    const dir = join(site, volume);
    const list = join(dir, 'images.txt');
    if (!existsSync(list)) fail(`${list} not found. Run: familysearch.mjs film ${volume}  (or waypoint ... ${volume})`);
    const arks = readFileSync(list, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
    const prefix = opt.prefix ?? volume;
    const todo = missing(dir, from, Math.min(to, arks.length), prefix);
    if (!todo.length) return console.log(`all of ${from}-${to} already archived`);
    const release = lock();
    try {
      const { batchSize = 3, pauseSeconds = 10 } = fsCfg;
      console.log(`${todo.length} to fetch (${ranges(todo)}), ${batchSize} at a time, ${pauseSeconds} s pause`);
      const r = await download(fs, arks, todo, dir, prefix, { batchSize, pauseSeconds });
      console.log(`saved ${r.ok.length}${r.ok.length ? ` (${ranges(r.ok)})` : ''} to ${dir}`);
      if (r.failed.length) console.log(`failed: ${r.failed.join('; ')}`);
      if (r.stopped) fail(`STOPPED: ${r.stopped}`, 3);
      // Refused images: ask who may see each one, one call at a time.
      const no = r.failed.map(f => /^(\d+): HTTP 403$/.exec(f)?.[1]).filter(Boolean).map(Number);
      if (no.length) {
        console.log(`checking access for ${no.length} refused image(s), one at a time`);
        const a = await checkAccess(fs, no.map(n => arks[n - 1]), { pauseSeconds, pauseFirst: true });
        const by = new Map();
        a.results.forEach((x, k) => by.set(refused(x), [...(by.get(refused(x)) ?? []), no[k]]));
        for (const [text, ns] of by) console.log(`access ${ranges(ns)}: ${text} (checked ${today()})`);
        if (a.stopped) fail(`STOPPED: ${a.stopped}`, 3);
      }
    } finally { release(); }
  } else if (cmd === 'ark' && rest[0]) {
    const out = rest[1] ?? join(site, fsCfg.singleFolder ?? 'by-id', `${rest[0].replace(/[^A-Za-z0-9-]/g, '_')}.jpg`);
    const s = await fs.image(rest[0], out);
    if (s === 'HTTP 403') fail(`${rest[0]}: refused (HTTP 403). Access: ${refused(await fs.access(rest[0]))} (checked ${today()})`);
    if (s !== 'ok' && s !== 'exists') fail(`${rest[0]}: ${s}`);
    console.log(`${s}: ${out}`);
  } else if (cmd === 'info' && rest[0]) {
    for (const [p, v] of await fs.info(rest[0])) console.log(`${p}: ${v}`);
  } else if (cmd === 'access' && rest[0]) {
    // ARKs as given; or images N of a saved list or film (image 10 by default, as a sample).
    let items;
    if (arkOf(rest[0])) {
      items = rest.map(a => ({ label: arkOf(a) ?? fail(`Not an ARK: ${a}\n${usage}`), ark: arkOf(a) }));
    } else {
      const list = join(site, rest[0], 'images.txt');
      const arks = existsSync(list) ? readFileSync(list, 'utf8').split('\n').map(s => s.trim()).filter(Boolean) : await fs.film(filmId(rest[0]));
      if (!arks.length) fail(`${rest[0]}: no image list (not a film number or saved volume, or the film itself is restricted)`);
      const nums = rest.length > 1 ? rest.slice(1).map(num) : [Math.min(10, arks.length)];
      items = nums.map(n => ({ label: `${rest[0]} image ${n}`, ark: arks[n - 1] ?? fail(`${rest[0]} has ${arks.length} images; no image ${n}`) }));
    }
    const a = await checkAccess(fs, items.map(i => i.ark), { pauseSeconds: fsCfg.pauseSeconds ?? 10 });
    a.results.forEach((x, k) => console.log(`${items[k].label}\t${items[k].ark}\t${x.text} (checked ${today()})`));
    if (a.stopped) fail(`STOPPED: ${a.stopped}`, 3);
  } else if (cmd === 'search' && rest[0]) {
    const { total, rows } = await fs.search(rest[0], { collection: opt.collection, place: opt.place });
    for (const r of rows) console.log(`${r.people.join(' | ')} >> ${r.ark ?? '-'}`);
    console.log(`${rows.length} shown${opt.place ? ` (place "${opt.place}")` : ''}; ${total} matches in all`);
  } else if (cmd === 'catalog' && rest.length) {
    // Town names with spaces work with or without quotes.
    const hits = await fs.catalog(rest.join(' '));
    for (const h of hits) console.log(`${h.id}\t${h.title}`);
    console.log(`${hits.length} catalog titles`);
  } else if (cmd === 'item' && rest[0]) {
    const films = await fs.item(rest[0]);
    for (const f of films) console.log(`${f.film}\t${f.text}`);
    console.log(films.length ? `${films.length} films; list one with: familysearch.mjs film FILM` : 'no digital films in this item');
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
