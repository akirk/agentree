// Builds the tree viewer: one HTML file with the tree, the ledger lines its sources list, and the viewer code
// (viewer/model.js, layout.js, fan.js, connect.js, render.js, fanview.js, connectview.js, start.js) inside, so it opens straight from disk.
import { readFileSync } from 'node:fs';

const part = name => readFileSync(new URL(`../viewer/${name}`, import.meta.url), 'utf8');
// The viewer files are modules for the tests; in the page they run as one plain script.
const plain = js => js.replace(/^import .*$/gm, '').replace(/^export (?=(function|const|let|class) )/gm, '');

// tree: the tree file's contents. entries: ledger entries (checkLedger). crops: the crops folder as a path
// or URL relative to the HTML file, ending in "/", or '' for none. from: a person id to start from.
export function buildViewer({ tree, entries = [], crops = '', from = null, title }) {
  const wanted = new Set((tree.sources || []).flatMap(s => s.ledger || []));
  const ledger = {};
  for (const e of entries) {
    if (!wanted.has(e.id)) continue;
    const { id, ...rest } = e;
    ledger[id] = rest;
  }
  const data = { title: title || tree.title || 'Family tree', tree, ledger, crops, from };
  // "<" escaped so no value can close the script tag.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const app = ['model.js', 'layout.js', 'fan.js', 'connect.js', 'render.js', 'fanview.js', 'connectview.js', 'start.js'].map(f => plain(part(f))).join('\n');
  return part('page.html').replace('/*DATA*/', () => json).replace('/*APP*/', () => app);
}
