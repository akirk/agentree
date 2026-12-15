// agentree NYC historical vital records helper (a860-historicalvitalrecords.nyc.gov): open one certificate's
// page and return its details and the signed link to its PDF. Paste browser/page.js first, then this file,
// each as ONE evaluate call, in a tab on the site (any page). No sign-in needed.
//
// window.agentree.nyc:
//   record(certId)   { id, name, soundex, age, type, borough, date, number, view, pdf }
//                    certId as bin/nycvital.mjs search printed it (B-K-1905-0001234). pdf is a signed link that
//                    expires in about a day: save it right away with `nycvital.mjs get CERTID LINK`.
// The page can't download the PDF itself (the storage server refuses scripts from this site).
// One request per call; pause a couple of seconds between calls.
(() => {
  const A = window.agentree;
  if (!A) throw new Error('paste browser/page.js first');
  const SITE = 'https://a860-historicalvitalrecords.nyc.gov';
  const TYPES = { B: 'birth', D: 'death', M: 'marriage' };
  const COUNTIES = { M: 'manhattan', K: 'kings', B: 'bronx', Q: 'queens', R: 'richmond' };

  const parse = id => {
    const m = /^([BDM])-([MKBQR])-(\d{4})-(\d{1,7})$/i.exec(String(id ?? '').trim());
    if (!m) throw new Error('not a certificate id like B-K-1905-0001234: ' + id);
    const [, t, b, year, num] = m;
    return { type: TYPES[t.toUpperCase()], county: COUNTIES[b.toUpperCase()], year, number: String(Number(num)), id: `${t}-${b}-${year}-${num.padStart(7, '0')}`.toUpperCase() };
  };

  A.nyc = {
    async record(certId) {
      const c = parse(certId);
      const q = new URLSearchParams({ certificate_type: c.type, number: c.number, county: c.county, year: c.year, submit: 'Search' });
      const r = await A.fetchT('/browse-all?' + q);
      if (r.status === 429) return 'HTTP 429 (too many requests): stop and wait 30 minutes';
      if (!r.ok) return 'HTTP ' + r.status;
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      const pdf = doc.querySelector('#blob-url')?.textContent.trim();
      if (!pdf) return `no certificate ${c.id} on the site (not digitized yet, or a different number)`;
      const field = label => {
        const b = [...doc.querySelectorAll('main p b')].find(x => x.textContent.trim().toLowerCase() === label);
        return b ? b.parentElement.textContent.replace(b.textContent, '').replace(/^\s*:\s*/, '').trim() : '';
      };
      const view = /\/view\/\d+/.exec(r.url ?? '')?.[0];
      return {
        id: doc.querySelector('main h1')?.textContent.trim() || c.id,
        name: field('name'),
        soundex: field('soundex'),
        age: field('age'),
        type: field('type'),
        borough: field('borough'),
        date: field('date'),
        number: field('certificate'),
        view: view ? SITE + view : '',
        pdf,
      };
    },
  };
})();
return 'agentree nycvital helpers ready';
