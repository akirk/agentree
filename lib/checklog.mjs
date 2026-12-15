// Is the Status block at the top of the research log current?
// Problems found:
//   1. no Status block (<!-- status:start --> … <!-- status:end -->), or no "**Latest (YYYY-MM-DD" in it;
//   2. "Latest" is older than the newest dated "## …" heading;
//   3. "Latest" is older than the newest ledger entry;
//   4. "**Next options" lists a question the open-questions table marks answered or done;
//   5. a confirmed ledger entry is not cited in the open-questions table (by id, or in a range like L010–L015);
//   6. the Status block contains a forbidden phrase (config checks.statusForbidden; plain text, any case).

export function checkLog(log, ledger, { statusForbidden = [] } = {}) {
  const problems = [];
  const m = log.match(/<!-- status:start -->([\s\S]*?)<!-- status:end -->/);
  if (!m) return ['No Status block (<!-- status:start --> … <!-- status:end -->) at the top.'];
  const status = m[1];

  const latest = (status.match(/\*\*Latest \((\d{4}-\d{2}-\d{2})/) || [])[1];
  if (!latest) problems.push('Status block has no "**Latest (YYYY-MM-DD" line.');

  const newestHeading = [...log.matchAll(/^##+ .*?(\d{4}-\d{2}-\d{2})/gm)].map(x => x[1]).sort().at(-1);
  if (latest && newestHeading && newestHeading > latest)
    problems.push(`Status "Latest" is ${latest} but the newest dated entry is ${newestHeading}.`);

  const newestLedger = ledger.map(e => String(e.date_logged ?? '').slice(0, 10)).sort().at(-1);
  if (latest && newestLedger && newestLedger > latest)
    problems.push(`Status "Latest" is ${latest} but the ledger has entries logged ${newestLedger}.`);

  const table = log.split('\n').filter(l => /^\| Q\d+ \|/.test(l));
  const closed = new Set(table
    .filter(r => /answered|^\s*done\s*$/i.test(r.split('|')[3] ?? ''))
    .map(r => r.match(/^\| (Q\d+) /)[1]));
  const nextOpts = (status.match(/\*\*Next options[\s\S]*/) || [''])[0];
  for (const q of new Set(nextOpts.match(/\bQ\d+\b/g) || []))
    if (closed.has(q)) problems.push(`Next options list ${q}, which the open-questions table marks answered or done.`);

  const cited = citedIds(table.join('\n'));
  const missing = ledger.filter(e => String(e.status ?? '').trim() === 'confirmed' && !cited.has(e.id)).map(e => e.id);
  if (missing.length) problems.push(`Confirmed ledger entries not cited in the open-questions table: ${missing.join(', ')}.`);

  const lower = status.toLowerCase();
  for (const phrase of statusForbidden)
    if (phrase && lower.includes(phrase.toLowerCase())) problems.push(`Status block mentions "${phrase}" (checks.statusForbidden).`);

  return problems;
}

// Ids like L042, and every id in a range like L040–L045 (keeps the zero padding of the first).
export function citedIds(text) {
  const cited = new Set();
  for (const r of text.matchAll(/\bL(\d+)\s*[–-]\s*L(\d+)\b/g)) {
    const width = r[1].length;
    for (let n = +r[1]; n <= +r[2]; n++) cited.add('L' + String(n).padStart(width, '0'));
  }
  for (const r of text.matchAll(/\bL\d+\b/g)) cited.add(r[0]);
  return cited;
}
