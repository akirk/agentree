// IIIF adapter: any archive that publishes IIIF manifests (a JSON list of a register's images).
// Doc: skills/research-method/iiif.md. No sign-in: for archives whose images are open to all.
import * as polite from './polite.mjs';

export { USER_AGENT, RateLimited, download } from './polite.mjs';

// Short folder names for known hosts; any other host is used as is.
export const SITES = {
  'lbiiif.riksarkivet.se': 'riksarkivet',
  'nye.digitalarkivet.no': 'digitalarkivet',
  'iiif.archive.org': 'internetarchive',
};

// What the user pasted -> a manifest URL. Accepts a manifest URL, or a known viewer link.
export function manifestUrl(s) {
  const t = String(s ?? '').trim();
  // Internet Archive item page: archive.org/details/<id>[/page/...] -> its IIIF manifest.
  const ia = /^https?:\/\/(?:www\.)?archive\.org\/details\/([^/?#]+)/.exec(t);
  if (ia) return `https://iiif.archive.org/iiif/3/${ia[1]}/manifest.json`;
  // Riksarkivet viewer: sok.riksarkivet.se/bildvisning/R0001216_00005 -> the volume's manifest.
  const ra = /sok\.riksarkivet\.se\/bildvisning\/([A-Za-z0-9]+?)(?:_\d+)?(?:[?#].*)?$/.exec(t);
  if (ra) return `https://lbiiif.riksarkivet.se/arkis!${ra[1]}/manifest`;
  // Digitalarkivet viewer: nye.digitalarkivet.no/source/5940/..., or the old media.digitalarkivet.no/view/5940/5 or kb/contents/5940.
  const da = /(?:nye\.digitalarkivet\.no\/source|media\.digitalarkivet\.no\/(?:view|kb\/contents))\/(\d+)(?:[/?#].*)?$/.exec(t);
  if (da) return `https://nye.digitalarkivet.no/api/media-file/image/presentation/manifest/${da[1]}.json`;
  if (!/^https?:\/\//.test(t)) throw new Error(`Not a manifest URL: ${t}`);
  return t;
}

export function siteOf(url) {
  const h = new URL(url).hostname;
  return SITES[h] ?? h;
}

// A folder name for a manifest: the last path part that isn't "manifest" or "manifest.json".
export function volumeOf(url) {
  const parts = new URL(url).pathname.split('/').filter(Boolean).filter(p => !/^manifest(\.json)?$/i.test(p) && p !== 'iiif');
  const last = decodeURIComponent(parts.at(-1) ?? 'volume');
  return last.replace(/^arkis!/, '').replace(/\.json$/i, '').replace(/[^A-Za-z0-9._-]/g, '_');
}

// A IIIF label (v2 string/array/object, or v3 language map) as one string.
export function labelText(l) {
  if (l == null) return '';
  if (typeof l === 'string') return l;
  if (Array.isArray(l)) return l.map(labelText).filter(Boolean).join('; ');
  if (typeof l === 'object') {
    if ('@value' in l) return String(l['@value']);
    const v = l.en ?? l.none ?? Object.values(l)[0];
    return labelText(v);
  }
  return String(l);
}

// One image URL from an image service: the whole image at full size.
function serviceUrl(svc) {
  const id = String(svc['@id'] ?? svc.id ?? '').replace(/\/$/, '');
  if (!id) return null;
  const type = svc['@type'] ?? svc.type ?? '';
  const ctx = String(svc['@context'] ?? '');
  const v3 = type === 'ImageService3' || /image\/3/.test(ctx);
  return `${id}/full/${v3 ? 'max' : 'full'}/0/default.jpg`;
}

function imageUrl(body) {
  if (!body) return null;
  const svcs = [body.service ?? []].flat();
  for (const s of svcs) {
    const u = serviceUrl(s);
    if (u) return u;
  }
  return body['@id'] ?? body.id ?? null;
}

// A parsed manifest or collection.
// Manifest: { kind: 'manifest', label, images: [url] (index n-1 = image n), metadata: [[label, value]] }.
// Collection: { kind: 'collection', label, children: [{ id, label }] }.
export function parse(j) {
  const type = j['@type'] ?? j.type ?? '';
  const label = labelText(j.label);
  if (/Collection$/.test(type)) {
    const kids = [...(j.manifests ?? []), ...(j.collections ?? []), ...(j.members ?? []), ...(j.items ?? [])];
    return { kind: 'collection', label, children: kids.map(k => ({ id: k['@id'] ?? k.id, label: labelText(k.label) })) };
  }
  let images;
  if (j.sequences) {
    // v2: sequences[0].canvases[].images[0].resource
    images = (j.sequences[0]?.canvases ?? []).map(c => imageUrl(c.images?.[0]?.resource));
  } else {
    // v3: items[] (canvases) -> items[0] (annotation page) -> items[0] (annotation) -> body
    images = (j.items ?? []).map(c => {
      const a = c.items?.[0]?.items?.find(x => (x.motivation ?? 'painting') === 'painting') ?? c.items?.[0]?.items?.[0];
      const b = Array.isArray(a?.body) ? a.body[0] : a?.body;
      return imageUrl(b?.type === 'Choice' ? b.items?.[0] : b);
    });
  }
  // Metadata values may hold HTML (links, <br />): keep the text.
  const plain = s => s.replace(/<br\s*\/?>/gi, '; ').replace(/<[^>]+>/g, '').trim();
  const metadata = (j.metadata ?? []).map(m => [plain(labelText(m.label)), plain(labelText(m.value))]);
  return { kind: 'manifest', label, images, metadata };
}

// ---- state: 429 block and one-download lock, per host ----
const key = host => `iiif-${host}`;
export const blockedUntil = host => polite.blockedUntil(key(host));
export const lock = host => polite.lock(key(host), host);

// ---- client ----
export function client({ fetch } = {}) {
  const c = polite.client({ fetch, keyOf: u => key(new URL(u).hostname) });
  return {
    async manifest(url) {
      const raw = await c.text(url);
      let j;
      try { j = JSON.parse(raw); } catch {
        const bot = /Just a moment|challenge-platform|captcha/i.test(raw);
        throw new Error(`${url}: not JSON (${bot ? 'a bot check answered; stop and tell the user, don\'t try to get around it' : 'is this a manifest URL, or a viewer page?'})`);
      }
      return { raw, ...parse(j) };
    },
    image: (url, out) => c.image(url, out),
  };
}
