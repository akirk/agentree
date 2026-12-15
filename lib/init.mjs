// Sets up a new research project: agentree.json, the research log and coverage file, an empty ledger,
// and the default folders. Never overwrites a file that already exists.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_NAME, loadConfig } from './config.mjs';

const TEMPLATES = fileURLToPath(new URL('../skills/research-method/templates/', import.meta.url));

// The starting config: every path at its default, both archives off, no surnames yet.
export const STARTER_CONFIG = {
  paths: {
    log: 'research/RESEARCH-LOG.md',
    coverage: 'research/COVERAGE.md',
    ledger: 'research/ledger.jsonl',
    registers: 'research/register-maps.json',
    archive: 'research/archive',
    crops: 'research/crops',
    downloads: '~/Downloads',
    nameIndex: 'research/name-index',
    tree: 'research/tree.json',
  },
  archives: {
    familysearch: { enabled: false, batchSize: 3, pauseSeconds: 10 },
    antenati: { enabled: false, batchSize: 10, pauseSeconds: 1 },
    ancestry: { enabled: false, batchSize: 10, pauseSeconds: 5 },
    matricula: { enabled: false, batchSize: 10, pauseSeconds: 2 },
    iiif: { enabled: false, batchSize: 3, pauseSeconds: 2 },
  },
  surnames: [],
  checks: { statusForbidden: [] },
  work: { priority: 'standard', readers: 3 },
  browser: 'safari',
};

// Returns the list of things created, as paths relative to dir.
export function init(dir, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const root = resolve(dir);
  for (const f of [join(root, CONFIG_NAME), join(root, '.claude', CONFIG_NAME)]) {
    if (existsSync(f)) throw new Error(`${f} already exists. This folder is already set up.`);
  }
  mkdirSync(root, { recursive: true });
  const created = [];
  const rel = p => relative(root, p).split(sep).join('/'); // shown with / on every system

  const configFile = join(root, CONFIG_NAME);
  writeFileSync(configFile, JSON.stringify(STARTER_CONFIG, null, 2) + '\n');
  created.push(CONFIG_NAME);
  const { paths } = loadConfig(configFile);

  const file = (path, write) => {
    if (existsSync(path)) return;
    mkdirSync(dirname(path), { recursive: true });
    write(path);
    created.push(rel(path));
  };
  // The log's Latest date starts at today, so the commit check passes on the first commit.
  file(paths.log, p => writeFileSync(p, readFileSync(join(TEMPLATES, 'RESEARCH-LOG.md'), 'utf8')
    .replace('**Latest (YYYY-MM-DD)', `**Latest (${today})`)));
  file(paths.coverage, p => copyFileSync(join(TEMPLATES, 'COVERAGE.md'), p));
  file(paths.ledger, p => writeFileSync(p, ''));

  for (const d of [paths.archive, paths.crops, paths.nameIndex]) {
    if (existsSync(d) || !d.startsWith(root)) continue;
    mkdirSync(d, { recursive: true });
    created.push(rel(d) + '/');
  }
  return created;
}
