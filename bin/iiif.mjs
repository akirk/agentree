#!/usr/bin/env node
// IIIF adapter: archives that publish IIIF manifests. Doc: skills/research-method/iiif.md
// Usage:
//   iiif.mjs list MANIFEST [VOLUME] [--site S]   a manifest: save its image list to <archive>/<site>/<volume>/images.txt
//                                              a collection: list the manifests in it
//   iiif.mjs get SITE/VOLUME FROM TO [--prefix P] download images FROM..TO not yet archived
// MANIFEST is a manifest URL, or a known viewer link (Riksarkivet bildvisning).
// Settings: archives.iiif in agentree.json (batchSize, pauseSeconds). --config FILE to pick one.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { missing, ranges } from '../lib/archive.mjs';
import { loadConfig } from '../lib/config.mjs';
import { blockedUntil, client, download, lock, manifestUrl, siteOf, volumeOf } from '../lib/iiif.mjs';

function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}
const usage = 'Usage: iiif.mjs list MANIFEST [VOLUME] [--site S] | get SITE/VOLUME FROM TO [--prefix P]   [--config FILE]';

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
const iiifCfg = cfg.archives.iiif ?? {};
const c = client();
const num = s => (/^\d+$/.test(s ?? '') && Number(s) >= 1 ? Number(s) : fail(`Not an image number: ${s}\n${usage}`));
const safe = s => /^[A-Za-z0-9._-]+$/.test(s ?? '') && s !== '.' && s !== '..';
const refuseIfBlocked = host => {
  const until = blockedUntil(host);
  if (until) fail(`Blocked: ${host} answered 429 recently. Wait until ${until.toLocaleTimeString()}, then test one image before any batch.`, 2);
};

async function main() {
  if (cmd === 'list' && rest[0]) {
    let url;
    try { url = manifestUrl(rest[0]); } catch (e) { fail(e.message); }
    refuseIfBlocked(new URL(url).hostname);
    const m = await c.manifest(url);
    if (m.kind === 'collection') {
      for (const k of m.children) console.log(`${k.id}\t${k.label}`);
      return console.log(`${m.label ? `${m.label}: ` : ''}a collection of ${m.children.length}; run list on one of the URLs above`);
    }
    const missingAt = m.images.map((u, i) => (u ? null : i + 1)).filter(Boolean);
    if (!m.images.length) fail(`${url}: no images in this manifest`);
    if (missingAt.length) fail(`${url}: no image URL for image ${ranges(missingAt)}; this manifest needs a closer look`);
    const site = opt.site ?? siteOf(url);
    const volume = rest[1] ?? volumeOf(url);
    if (!safe(site) || !safe(volume)) fail(`Use letters, digits, ".", "_" or "-" in the site and volume names (got ${site}/${volume})`);
    const dir = join(cfg.paths.archive, site, volume);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'images.txt'), m.images.join('\n') + '\n');
    writeFileSync(join(dir, 'manifest.json'), m.raw);
    if (m.label) console.log(m.label);
    for (const [k, v] of m.metadata.slice(0, 8)) console.log(`  ${k}: ${v.replace(/\s+/g, ' ').slice(0, 160)}`);
    console.log(`${m.images.length} images -> ${join(dir, 'images.txt')}  (get ${site}/${volume} FROM TO)`);
  } else if (cmd === 'get' && rest.length >= 3) {
    const [site, volume, extra] = rest[0].split('/');
    if (!safe(site) || !safe(volume) || extra !== undefined) fail(`Give the volume as SITE/VOLUME, as list printed it\n${usage}`);
    const [from, to] = [num(rest[1]), num(rest[2])];
    if (to < from) fail('TO must not be below FROM');
    const dir = join(cfg.paths.archive, site, volume);
    const list = join(dir, 'images.txt');
    if (!existsSync(list)) fail(`${list} not found. Run: iiif.mjs list MANIFEST ${volume} --site ${site}`);
    const urls = readFileSync(list, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
    const host = new URL(urls[0]).hostname;
    refuseIfBlocked(host);
    const prefix = opt.prefix ?? volume;
    const todo = missing(dir, from, Math.min(to, urls.length), prefix);
    if (!todo.length) return console.log(`all of ${from}-${to} already archived`);
    const release = lock(host);
    try {
      const { batchSize = 3, pauseSeconds = 2 } = iiifCfg;
      console.log(`${todo.length} to fetch (${ranges(todo)}), ${batchSize} at a time, ${pauseSeconds} s pause`);
      const r = await download(c, urls, todo, dir, prefix, { batchSize, pauseSeconds });
      console.log(`saved ${r.ok.length}${r.ok.length ? ` (${ranges(r.ok)})` : ''} to ${dir}`);
      if (r.failed.length) console.log(`failed: ${r.failed.join('; ')}`);
      if (r.stopped) fail(`STOPPED: ${r.stopped}`, 3);
    } finally { release(); }
  } else {
    fail(usage);
  }
}

main().catch(e => fail(e.message, e.constructor?.name === 'RateLimited' ? 3 : 1));
