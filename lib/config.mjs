// Finds and loads a research project's agentree.json.
// Paths in the file are relative to the file's own folder (or absolute, or start with ~);
// the loader returns them absolute.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const CONFIG_NAME = 'agentree.json';

const DEFAULTS = {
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
    nara: { enabled: false, batchSize: 5, pauseSeconds: 3 },
    newspapers: { enabled: false, batchSize: 5, pauseSeconds: 5 },
    findmypast: { enabled: false, batchSize: 5, pauseSeconds: 5 },
    fold3: { enabled: false, batchSize: 3, pauseSeconds: 5 },
    iiif: { enabled: false, batchSize: 3, pauseSeconds: 2 },
    arkivalieronline: { enabled: false, batchSize: 3, pauseSeconds: 2 },
    chroniclingamerica: { enabled: false, batchSize: 1, pauseSeconds: 3 },
    // Search adapters: one request per command, so no download pace. Internet Archive downloads use iiif's.
    openarch: { enabled: false },
    internetarchive: { enabled: false },
    wikitree: { enabled: false },
    lastseen: { enabled: false },
    enslaved: { enabled: false },
    freebmd: { enabled: false },
    // Search on the command line; one PDF per get, from a link the browser helper reads.
    nycvital: { enabled: false },
    // Browser search adapter: one request per call, no downloads.
    slavevoyages: { enabled: false },
    findagrave: { enabled: false, batchSize: 5, pauseSeconds: 3 },
    ellisisland: { enabled: false, batchSize: 5, pauseSeconds: 3 },
  },
  surnames: [],
  checks: { statusForbidden: [] },
  // priority: which tasks come first ('standard' or 'bulk'); readers: reader subagents at once.
  work: { priority: 'standard', readers: 3 },
  // Unfinished features: built but never used for real. Off until the user turns them on.
  unfinished: { unattended: false },
  // The browser agentree drives for sites that need one: 'safari' (bin/safari.mjs), 'chrome'
  // (bin/chrome.mjs, or Claude in Chrome off a Mac) or 'none' (the user downloads images). The user picks at setup.
  browser: 'safari',
  // Where review.mjs opens the Document Reviewer for the user; unset = the same as browser.
  reviewBrowser: undefined,
};

export const PRIORITIES = ['standard', 'bulk'];
export const BROWSERS = ['safari', 'chrome', 'none'];

// Walk up from startDir to the nearest agentree.json or .claude/agentree.json. Returns its path, or null.
export function findConfig(startDir = process.cwd()) {
  let dir = resolve(startDir);
  while (true) {
    for (const candidate of [join(dir, CONFIG_NAME), join(dir, '.claude', CONFIG_NAME)]) {
      if (existsSync(candidate)) return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function loadConfig(file = findConfig()) {
  if (!file) throw new Error(`No ${CONFIG_NAME} found in this folder or any parent.`);
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file}: ${e.message}`);
  }
  const errors = validate(raw);
  if (errors.length) throw new Error(`${file}:\n  ${errors.join('\n  ')}`);

  const root = dirname(resolve(file));
  const paths = { ...DEFAULTS.paths, ...raw.paths };
  for (const k of Object.keys(paths)) paths[k] = resolve(root, expandHome(paths[k]));

  const archives = {};
  for (const name of new Set([...Object.keys(DEFAULTS.archives), ...Object.keys(raw.archives ?? {})])) {
    archives[name] = { ...DEFAULTS.archives[name], ...raw.archives?.[name] };
  }

  const surnames = (raw.surnames ?? []).map(s => ({ name: s.name, variants: s.variants ?? [], ...(s.note ? { note: s.note } : {}) }));
  const givenNames = raw.givenNames ?? [];
  const checks = { ...DEFAULTS.checks, ...raw.checks };
  const work = { ...DEFAULTS.work, ...raw.work };
  const unfinished = { ...DEFAULTS.unfinished, ...raw.unfinished };
  const browser = raw.browser ?? DEFAULTS.browser;
  const reviewBrowser = raw.reviewBrowser ?? browser;
  return { file: resolve(file), root, paths, archives, surnames, givenNames, checks, work, unfinished, browser, reviewBrowser };
}

// "~" or "~/x" -> the home folder. Lets a path (e.g. a shared archive) sit outside the project.
export function expandHome(p) {
  return p === '~' || p.startsWith('~/') ? join(homedir(), p.slice(1)) : p;
}

function validate(raw) {
  const errors = [];
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(raw)) return ['top level must be an object'];

  if (raw.paths !== undefined) {
    if (!isObj(raw.paths)) errors.push('paths must be an object');
    else for (const [k, v] of Object.entries(raw.paths)) {
      if (typeof v !== 'string' || !v) errors.push(`paths.${k} must be a non-empty string`);
    }
  }

  if (raw.archives !== undefined) {
    if (!isObj(raw.archives)) errors.push('archives must be an object');
    else for (const [k, v] of Object.entries(raw.archives)) {
      if (!isObj(v)) { errors.push(`archives.${k} must be an object`); continue; }
      if (v.enabled !== undefined && typeof v.enabled !== 'boolean') errors.push(`archives.${k}.enabled must be true or false`);
      for (const n of ['batchSize', 'pauseSeconds']) {
        if (v[n] !== undefined && !(Number.isFinite(v[n]) && v[n] > 0)) errors.push(`archives.${k}.${n} must be a positive number`);
      }
    }
  }

  if (raw.surnames !== undefined) {
    if (!Array.isArray(raw.surnames)) errors.push('surnames must be a list');
    else raw.surnames.forEach((s, i) => {
      if (!isObj(s) || typeof s.name !== 'string' || !s.name) errors.push(`surnames[${i}].name must be a non-empty string`);
      else if (s.variants !== undefined && !(Array.isArray(s.variants) && s.variants.every(x => typeof x === 'string'))) {
        errors.push(`surnames[${i}].variants must be a list of strings`);
      }
      if (isObj(s) && s.note !== undefined && typeof s.note !== 'string') errors.push(`surnames[${i}].note must be a string`);
    });
  }
  if (raw.givenNames !== undefined && !(Array.isArray(raw.givenNames) &&
    raw.givenNames.every(g => Array.isArray(g) && g.length > 1 && g.every(x => typeof x === 'string' && x)))) {
    errors.push('givenNames must be a list of lists, each two or more forms of one name, e.g. [["Giuseppe", "Joseph"]]');
  }
  if (raw.checks !== undefined) {
    if (!isObj(raw.checks)) errors.push('checks must be an object');
    else if (raw.checks.statusForbidden !== undefined &&
      !(Array.isArray(raw.checks.statusForbidden) && raw.checks.statusForbidden.every(x => typeof x === 'string'))) {
      errors.push('checks.statusForbidden must be a list of strings');
    }
  }
  if (raw.browser !== undefined && !BROWSERS.includes(raw.browser)) errors.push(`browser must be one of: ${BROWSERS.join(', ')}`);
  if (raw.reviewBrowser !== undefined && !BROWSERS.includes(raw.reviewBrowser)) errors.push(`reviewBrowser must be one of: ${BROWSERS.join(', ')}`);
  if (raw.work !== undefined) {
    if (!isObj(raw.work)) errors.push('work must be an object');
    else {
      if (raw.work.priority !== undefined && !PRIORITIES.includes(raw.work.priority)) {
        errors.push(`work.priority must be one of: ${PRIORITIES.join(', ')}`);
      }
      if (raw.work.readers !== undefined && !(Number.isInteger(raw.work.readers) && raw.work.readers > 0)) {
        errors.push('work.readers must be a whole number above 0');
      }
    }
  }
  if (raw.unfinished !== undefined) {
    if (!isObj(raw.unfinished)) errors.push('unfinished must be an object');
    else for (const [k, v] of Object.entries(raw.unfinished)) {
      if (typeof v !== 'boolean') errors.push(`unfinished.${k} must be true or false`);
    }
  }
  return errors;
}
