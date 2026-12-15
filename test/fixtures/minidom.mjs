// Just enough DOMParser for browser adapters that read a site's HTML pages, so tests run them in Node.
// Parses tags, attributes, text and entities; skips <script> and <style>. Selectors: tag, .class, #id, [attr],
// [attr="v"], [attr*="v"], [attr^="v"], combined (a.b[c]) and with descendant spaces (div .b i). No commas.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—' };
const decode = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m);

class Text {
  constructor(t, parent) { this.nodeType = 3; this.textContent = t; this.parentElement = parent; }
}

class Element {
  constructor(tag, attrs, parent) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.attrs = attrs;
    this.parentElement = parent;
    this.childNodes = [];
  }
  get id() { return this.attrs.id ?? ''; }
  get className() { return this.attrs.class ?? ''; }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get textContent() { return this.childNodes.map(n => n.textContent).join(''); }
  get innerText() { return this.textContent; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  *all() { for (const c of this.children) { yield c; yield* c.all(); } }
  matches(sel) { return matchChain(this, parse(sel)); }
  querySelectorAll(sel) { const chain = parse(sel); return [...this.all()].filter(e => matchChain(e, chain)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  closest(sel) { for (let e = this; e; e = e.parentElement) if (e.matches?.(sel)) return e; return null; }
}

// 'div.a#b[c="d"] i' -> [[{tag, ids, classes, attrs}], ...] from the outermost to the element itself.
function parse(sel) {
  return sel.trim().split(/\s+(?![^[]*\])/).map(part => {
    const c = { tag: null, id: null, classes: [], attrs: [] };
    const re = /^([a-z][\w-]*|\*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([*^$]?=)"?([^"\]]*)"?)?\]/gi;
    let m;
    let pos = 0;
    while ((m = re.exec(part)) && m.index === pos) {
      pos = re.lastIndex;
      if (m[1] && m[1] !== '*') c.tag = m[1].toUpperCase();
      else if (m[2]) c.id = m[2];
      else if (m[3]) c.classes.push(m[3]);
      else if (m[4]) c.attrs.push({ k: m[4], op: m[5], v: m[6] });
      if (pos === part.length) break;
    }
    if (pos !== part.length) throw new Error('minidom: selector not supported: ' + sel);
    return c;
  });
}
function matchOne(e, c) {
  if (c.tag && e.tagName !== c.tag) return false;
  if (c.id && e.id !== c.id) return false;
  const cls = e.className.split(/\s+/);
  if (!c.classes.every(x => cls.includes(x))) return false;
  return c.attrs.every(({ k, op, v }) => {
    const a = e.getAttribute(k);
    if (a == null) return false;
    return !op || (op === '=' ? a === v : op === '*=' ? a.includes(v) : op === '^=' ? a.startsWith(v) : a.endsWith(v));
  });
}
function matchChain(e, chain) {
  if (!matchOne(e, chain.at(-1))) return false;
  let i = chain.length - 2;
  for (let p = e.parentElement; p && i >= 0; p = p.parentElement) if (p.nodeType === 1 && matchOne(p, chain[i])) i--;
  return i < 0;
}

export function parseHTML(html) {
  const root = new Element('#document', {}, null);
  let cur = root;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+|<)/gi;
  for (const m of html.matchAll(re)) {
    if (m[2]) {
      const tag = m[2].toUpperCase();
      for (let e = cur; e !== root; e = e.parentElement) {
        if (e.tagName === tag) { cur = e.parentElement; break; }
      }
    } else if (m[3]) {
      const attrs = {};
      for (const a of m[4].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      const el = new Element(m[3], attrs, cur);
      cur.childNodes.push(el);
      if (!VOID.has(m[3].toLowerCase()) && !m[5]) cur = el;
    } else if (m[6]) {
      cur.childNodes.push(new Text(decode(m[6]), cur));
    }
  }
  root.getElementById = id => root.querySelector('#' + id);
  root.body = root.querySelector('body') ?? root;
  return root;
}

export class DOMParser {
  parseFromString(html) { return parseHTML(html); }
}
