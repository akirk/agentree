// "--years" values: 1700-1750, 1700-, -1750 or 1720. Returns { from, to } (either may be undefined), or null if bad.
export function parseYears(s) {
  const m = /^(\d{4})?(-?)(\d{4})?$/.exec(s);
  if (!m || (!m[1] && !m[3]) || (!m[2] && m[3])) return null;
  const from = m[1] ? Number(m[1]) : undefined;
  return { from, to: m[2] ? (m[3] ? Number(m[3]) : undefined) : from };
}
