// Text for the Document Reviewer: escaping, the ledger's notes (which may hold a judgement call's
// test → pass/fail → evidence table) and readings with their unclear parts marked.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');

// "Anna [?]oni" → HTML with each [?] marked.
export function markUnclear(s) {
  return esc(s).replace(/\[\?\]/g, '<mark class="unclear">[?]</mark>');
}

const isRow = l => /^\s*\|.*\|\s*$/.test(l);
const isRule = l => /^\s*\|[\s:|-]+\|\s*$/.test(l) && l.includes('-');
const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

// Notes → HTML: paragraphs, "- " lists, numbered lines, and Markdown-style tables.
export function renderNotes(text) {
  const lines = String(text ?? '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (isRow(l)) {
      const rows = [];
      while (i < lines.length && isRow(lines[i])) { if (!isRule(lines[i])) rows.push(cells(lines[i])); i++; }
      const [head, ...body] = rows;
      out.push(`<table class="tests"><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
        body.map(r => `<tr>${r.map(c => `<td class="${/^(pass|yes|✓)(\b|$)/i.test(c) ? 'pass' : /^(fail|no|✗)(\b|$)/i.test(c) ? 'fail' : ''}">${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (/^\s*[-*] /.test(l)) {
      const items = [];
      while (i < lines.length && /^\s*[-*] /.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*] /, ''));
      out.push(`<ul>${items.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`);
      continue;
    }
    if (/^\s*\d+\. /.test(l)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\. /.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+\. /, ''));
      out.push(`<ol>${items.map(x => `<li>${inline(x)}</li>`).join('')}</ol>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !isRow(lines[i]) && !/^\s*([-*]|\d+\.) /.test(lines[i])) para.push(lines[i++]);
    out.push(`<p>${para.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}

// What each answer means, by kind: [answer, button label, what it does].
export const CHOICES = {
  review: [['holds', 'Holds', 'Stays on the tree'], ['wrong', 'Wrong', 'Comes off the tree']],
  judgement: [['confirm', 'Confirm', 'Meets the standard: add to the tree'], ['lead', 'Keep as lead', 'Not proven yet'], ['reject', 'Reject', 'Not this person']],
  reading: [['reading', 'Save reading', 'Use the words as typed'], ['unsure', "Can't tell", 'Leave it unclear']],
};

export const KIND_LABEL = { review: 'Research Review', judgement: 'Judgement Call', reading: 'Confirm a Reading' };
