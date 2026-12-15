#!/usr/bin/env node
// Arkivalieronline (Danish National Archives) image adapter. Doc: skills/research-method/arkivalieronline.md
// Usage:
//   arkivalieronline.mjs parishes NAME [--collection C]   find a parish's id (C: 5 all Denmark, the default; 47 South Jutland; 3; 12)
//   arkivalieronline.mjs registers PARISH_ID [--collection C]   the parish's registers (register ids)
//   arkivalieronline.mjs volumes REGISTER                 a register's volumes (volume ids); REGISTER is a register id or viewer link
//   arkivalieronline.mjs list VOLUME                      save the volume's image list to <archive>/arkivalieronline/<volume>/images.txt
//   arkivalieronline.mjs get VOLUME FROM TO [--prefix P]  download images FROM..TO not yet archived
//   arkivalieronline.mjs link VOLUME N                    the viewer link for image N (for the ledger or tree)
// VOLUME is a volume id (bsid), arkivalieronline/<id>, or a viewer link with bsid=.
// Settings: archives.arkivalieronline in agentree.json (batchSize, pauseSeconds). --config FILE to pick one.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { missing, ranges } from '../lib/archive.mjs';
import {
  COLLECTIONS, SITE, client, collectionUrl, describe, describeUrl, findParishes, imageList, imagesUrl, lock, parishList,
  refuseIfBlocked, seriesList, seriesUrl, viewerRef, viewerUrl, volumeList, volumesUrl,
} from '../lib/arkivalieronline.mjs';
import { loadConfig } from '../lib/config.mjs';
import { download, parseArgs, safeName } from '../lib/polite.mjs';

const usage = 'Usage: arkivalieronline.mjs parishes NAME | registers PARISH_ID | volumes REGISTER | list VOLUME | get VOLUME FROM TO [--prefix P] | link VOLUME N   [--collection C] [--config FILE]';
function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

// VOLUME as list/get/link take it: 123, arkivalieronline/123, bsid=123 or a viewer link.
function volumeId(s) {
  const t = String(s ?? '').replace(new RegExp(`^${SITE}/`), '');
  const r = viewerRef(t, 'bsid');
  if (!r.bsid) fail(`That is a register (epid), not a volume. Run: volumes ${s}`);
  return r.bsid;
}

async function main() {
  let a;
  try { a = parseArgs(process.argv.slice(2)); } catch (e) { fail(`${e.message}\n${usage}`); }
  const [cmd, ...rest] = a.args;
  const c = client();
  const collection = a.opt.collection ?? '5';
  if (!/^\d+$/.test(collection)) fail('--collection takes a number');
  const config = () => { try { return a.opt.config ? loadConfig(a.opt.config) : loadConfig(); } catch (e) { fail(e.message); } };
  const num = s => (/^\d+$/.test(s ?? '') && Number(s) >= 1 ? Number(s) : fail(`Not an image number: ${s}\n${usage}`));

  if (cmd === 'parishes' && rest.length) {
    refuseIfBlocked();
    const found = findParishes(parishList(await c.text(collectionUrl(collection))), rest.join(' '));
    for (const p of found) console.log(`${p.id}  ${p.parish}  (${p.counties.join(', ')})`);
    console.log(`${found.length} found in collection ${collection}${COLLECTIONS[collection] ? `, ${COLLECTIONS[collection]}` : ''}. Then: registers PARISH_ID${collection !== '5' ? ` --collection ${collection}` : ''}`);
  } else if (cmd === 'registers' && /^\d+$/.test(rest[0] ?? '')) {
    refuseIfBlocked();
    const list = seriesList(await c.text(seriesUrl(collection, rest[0])));
    for (const s of list) console.log(`${s.epid}  ${s.title}${s.note ? `  [${s.note}]` : ''}`);
    console.log(`${list.length} registers. Then: volumes REGISTER_ID`);
  } else if (cmd === 'volumes' && rest[0]) {
    const ref = viewerRef(rest[0]);
    refuseIfBlocked();
    const list = volumeList(await c.json(volumesUrl(ref)));
    for (const v of list) console.log(`${v.bsid}  ${v.title}`);
    console.log(`${list.length} volumes. Then: list VOLUME_ID`);
  } else if (cmd === 'list' && rest[0]) {
    const bsid = volumeId(rest[0]);
    const cfg = config();
    refuseIfBlocked();
    const { urls, ids } = imageList(await c.json(imagesUrl(bsid)));
    let label = '';
    try { label = describe(await c.json(describeUrl({ bsid }))); } catch {}
    const dir = join(cfg.paths.archive, SITE, String(bsid));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'images.txt'), urls.join('\n') + '\n');
    writeFileSync(join(dir, 'ids.txt'), ids.join('\n') + '\n');
    if (label) console.log(label);
    console.log(`${urls.length} images -> ${join(dir, 'images.txt')}  (get ${SITE}/${bsid} FROM TO)`);
    console.log(`Viewer: ${viewerUrl(bsid)}`);
  } else if (cmd === 'get' && rest.length >= 3) {
    const bsid = volumeId(rest[0]);
    const [from, to] = [num(rest[1]), num(rest[2])];
    if (to < from) fail('TO must not be below FROM');
    const cfg = config();
    const dir = join(cfg.paths.archive, SITE, String(bsid));
    const list = join(dir, 'images.txt');
    if (!existsSync(list)) fail(`${list} not found. Run: arkivalieronline.mjs list ${bsid}`);
    const urls = readFileSync(list, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
    const prefix = a.opt.prefix ?? String(bsid);
    if (!safeName(prefix)) fail('Use letters, digits, ".", "_" or "-" in the prefix');
    const todo = missing(dir, from, Math.min(to, urls.length), prefix);
    if (!todo.length) return console.log(`all of ${from}-${to} already archived`);
    refuseIfBlocked();
    const release = lock();
    try {
      const { batchSize = 3, pauseSeconds = 2 } = cfg.archives[SITE] ?? {};
      console.log(`${todo.length} to fetch (${ranges(todo)}), ${batchSize} at a time, ${pauseSeconds} s pause`);
      const r = await download(c, urls, todo, dir, prefix, { batchSize, pauseSeconds });
      console.log(`saved ${r.ok.length}${r.ok.length ? ` (${ranges(r.ok)})` : ''} to ${dir}`);
      if (r.failed.length) console.log(`failed: ${r.failed.join('; ')}`);
      if (r.stopped) fail(`STOPPED: ${r.stopped}`, 3);
    } finally { release(); }
  } else if (cmd === 'link' && rest.length >= 2) {
    const bsid = volumeId(rest[0]);
    const n = num(rest[1]);
    const ids = join(config().paths.archive, SITE, String(bsid), 'ids.txt');
    if (!existsSync(ids)) fail(`${ids} not found. Run: arkivalieronline.mjs list ${bsid}`);
    const id = readFileSync(ids, 'utf8').split('\n')[n - 1]?.trim();
    if (!id) fail(`No image ${n} in volume ${bsid}`);
    console.log(viewerUrl(bsid, id));
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
