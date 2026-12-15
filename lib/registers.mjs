// Register maps: where each register lives online, its image count, and calibration points.
// Format: skills/research-method/registers.md
import { readFileSync } from 'node:fs';

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isComment = k => k.startsWith('_');

// "12" -> [12, 12]; "12-15" -> [12, 15]; anything else -> null.
export function parseRange(key) {
  const m = /^(\d+)(?:-(\d+))?$/.exec(key);
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] === undefined ? a : Number(m[2]);
  return a >= 1 && b >= a ? [a, b] : null;
}

// Checks one register or part. Pushes errors; records prefixes in `prefixes` (prefix -> where).
function checkVolume(v, where, errors, prefixes) {
  if (v.where !== undefined && !(isObj(v.where) && Object.values(v.where).every(x => typeof x === 'string' || Number.isFinite(x)))) {
    errors.push(`${where}: "where" must be an object of strings or numbers`);
  }
  if (v.images !== undefined && !(Number.isInteger(v.images) && v.images > 0)) errors.push(`${where}: "images" must be a whole number above 0`);
  for (const k of ['prefix', 'note']) if (v[k] !== undefined && typeof v[k] !== 'string') errors.push(`${where}: "${k}" must be a string`);
  if (typeof v.prefix === 'string') {
    if (!v.prefix) errors.push(`${where}: "prefix" is empty`);
    else if (prefixes.has(v.prefix)) errors.push(`${where}: prefix "${v.prefix}" also used by ${prefixes.get(v.prefix)}`);
    else prefixes.set(v.prefix, where);
  }
  if (v.points !== undefined) {
    if (!isObj(v.points)) { errors.push(`${where}: "points" must be an object`); return; }
    for (const [k, text] of Object.entries(v.points)) {
      const r = parseRange(k);
      if (!r) errors.push(`${where}: point "${k}" must be an image number or range like "12" or "12-15"`);
      else if (Number.isInteger(v.images) && r[1] > v.images) errors.push(`${where}: point "${k}" is past the last image (${v.images})`);
      if (typeof text !== 'string' || !text.trim()) errors.push(`${where}: point "${k}" needs a text description`);
    }
  }
}

// Returns { registers, errors }. `registers` is the map without comment keys.
export function checkRegisters(data) {
  const errors = [];
  if (!isObj(data)) return { registers: {}, errors: ['top level must be an object'] };
  const registers = {};
  const prefixes = new Map();
  for (const [id, r] of Object.entries(data)) {
    if (isComment(id)) continue;
    if (!isObj(r)) { errors.push(`${id}: must be an object`); continue; }
    registers[id] = r;
    for (const k of ['archive', 'title']) {
      if (typeof r[k] !== 'string' || !r[k].trim()) errors.push(`${id}: "${k}" must be a non-empty string`);
    }
    checkVolume(r, id, errors, prefixes);
    if (r.parts !== undefined) {
      if (!isObj(r.parts)) { errors.push(`${id}: "parts" must be an object`); continue; }
      for (const [name, p] of Object.entries(r.parts)) {
        const where = `${id}/${name}`;
        if (!isObj(p)) { errors.push(`${where}: must be an object`); continue; }
        if (p.parts !== undefined) errors.push(`${where}: parts cannot have parts`);
        checkVolume(p, where, errors, prefixes);
      }
    }
  }
  return { registers, errors };
}

export function loadRegisters(file) {
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return { registers: {}, errors: [`not valid JSON (${e.message})`] }; }
  return checkRegisters(data);
}

// Points sorted by first image: [{ key, from, to, text }].
export function sortedPoints(points = {}) {
  return Object.entries(points)
    .map(([key, text]) => ({ key, range: parseRange(key), text }))
    .filter(p => p.range)
    .map(({ key, range, text }) => ({ key, from: range[0], to: range[1], text }))
    .sort((a, b) => a.from - b.from || a.to - b.to);
}
