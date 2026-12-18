import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { cpSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildModel, kinTerm, relationTo, lifeLine } from '../viewer/model.js';
import { createLayout, defaultBase, NC } from '../viewer/layout.js';
import { drawFan, fanSlots, fanRings, fanThread, fanFit, fanFade, fanDeeps, fanLit, FAN } from '../viewer/fan.js';
import { kinStretches, bloodPath, kinWords, kinLayout } from '../viewer/connect.js';
import { buildViewer } from '../lib/viewer.mjs';
import { checkTree } from '../lib/tree.mjs';
import { pickPerson, relate } from '../lib/relate.mjs';

// Four generations of made-up Rossis. Marco and Anna are first cousins (Luca and Sara are brother and
// sister); their son Paolo is the youngest. Luca married twice.
const P = (id, name, sex, birth) => ({ id, name, sex, ...(birth ? { birth: { date: birth } } : {}) });
const TREE = {
  title: 'Rossi family',
  people: [
    P('giovanni', 'Giovanni Rossi', 'm', '1840'), P('maria', 'Maria Neri', 'f', '1842'),
    P('sara', 'Sara Rossi', 'f', '1870'), P('luca', 'Luca Rossi', 'm', '1866'), P('elena', 'Elena Verdi', 'f', '1868'),
    P('rosa', 'Rosa Gallo', 'f', '1880'), P('pietro', 'Pietro Bianchi', 'm', '1865'),
    P('marco', 'Marco Rossi', 'm', '1890'), P('dino', 'Dino Rossi', 'm', '1888'), P('ugo', 'Ugo Rossi', 'm', '1910'),
    P('anna', 'Anna Bianchi', 'f', '1892'), P('paolo', 'Paolo Rossi', 'm', '1915'),
    P('franco', 'Franco Verdi', 'm', '1840'), P('lia', 'Lia Conti', 'f', '1845'),
  ],
  families: [
    { id: 'f-giovanni', partners: ['maria', 'giovanni'], children: ['sara', 'luca'], marriage: { date: '1864' } },
    { id: 'f-luca-2', partners: ['luca', 'rosa'], children: ['ugo'], marriage: { date: '1905' } },
    { id: 'f-luca-1', partners: ['luca', 'elena'], children: ['marco', 'dino'], marriage: { date: '1887' } },
    { id: 'f-sara', partners: ['sara', 'pietro'], children: ['anna'] },
    { id: 'f-marco', partners: ['marco', 'anna'], children: ['paolo'] },
    { id: 'f-franco', partners: ['franco', 'lia'], children: ['elena'] },
  ],
  sources: [{ id: 's1', title: 'Town X births 1915, act 3', ledger: ['L001'], cites: [{ person: 'paolo', event: 'birth' }] }],
};
const measure = s => String(s).length * 7;
const setup = () => { const M = buildModel(TREE); return { M, L: createLayout(M, { measure }) }; };
const id = (M, x) => M.byId.get(x);

test('the test tree is a valid tree file', () => assert.deepEqual(checkTree(TREE), []));

test('model: parents father first, marriages oldest first, children in birth order', () => {
  const { M } = setup();
  assert.deepEqual(M.parentsOf(id(M, 'luca')).map(p => p.id), ['giovanni', 'maria']);
  assert.deepEqual(M.fams(id(M, 'luca')).map(f => f.spouse.id), ['elena', 'rosa']);
  assert.deepEqual(M.fams(id(M, 'luca'))[0].kids.map(k => k.id), ['dino', 'marco']);
  assert.deepEqual(M.fams(id(M, 'giovanni'))[0].kids.map(k => k.id), ['luca', 'sara']);
  assert.deepEqual(M.rankOf(id(M, 'marco')), { i: 2, of: 3 });
  assert.equal(M.surnameOf(id(M, 'anna')), 'Bianchi');
});

test('model: relationships', () => {
  const { M } = setup();
  const r = (a, b) => relationTo(M, id(M, a), id(M, b));
  assert.equal(r('paolo', 'giovanni'), 'Paolo’s great-grandfather');
  assert.equal(r('paolo', 'ugo'), 'Paolo’s half-uncle');
  assert.equal(r('marco', 'anna'), 'Marco’s first cousin');
  assert.equal(r('dino', 'rosa'), 'Dino’s stepmother');
  assert.equal(r('paolo', 'franco'), 'Paolo’s great-grandfather');
  assert.equal(r('elena', 'pietro'), null);
  assert.equal(kinTerm({ a: 6, b: 0 }, 'f'), '4th-great-grandmother');
  assert.equal(lifeLine({ b: '~1840', d: '1901-02-03' }), '~1840 – 1901');
});

test('layout: starts from the deepest line, climbs the father’s side, no overlaps', () => {
  const { M, L } = setup();
  const S = L.S;
  S.base = defaultBase(M);
  assert.equal(S.base.id, 'paolo');
  L.build();
  assert.deepEqual(S.chain.map(p => p.id), ['paolo', 'marco', 'luca', 'giovanni']);
  // Each row's cards don't overlap.
  const rows = new Map();
  S.vis.forEach(v => { if (!rows.has(v.y)) rows.set(v.y, []); rows.get(v.y).push(v.x); });
  rows.forEach(xs => xs.sort((a, b) => a - b).forEach((x, i) => { if (i) assert.ok(x - xs[i - 1] >= NC.W, `overlap at ${x}`); }));
  // The trunk runs straight up: each parent on the line stands over the child.
  const at = n => S.at.get(id(M, n));
  assert.equal(at('marco').x, at('luca').x);
  assert.equal(at('luca').x, at('giovanni').x);
  // Labels on the line.
  assert.equal(S.vis.find(v => v.n.id === 'giovanni').rel, 'Paolo’s great-grandfather');
});

test('layout: siblings and children open and close from their buttons', () => {
  const { M, L } = setup();
  const S = L.S;
  S.base = id(M, 'paolo');
  L.build();
  const shown = x => S.placed.includes(id(M, x));
  // Marco's brother Dino shows (the base's parents' generation); Sara does too (the base's surname line).
  assert.ok(shown('dino'));
  assert.ok(shown('sara'));
  // Sara's daughter Anna is drawn beside Marco, not again under Sara: her children start closed.
  assert.ok(!S.vis.some(v => v.n.id === 'anna' && v.echo));
  L.flip('s:' + id(M, 'luca').uid);
  L.build();
  assert.ok(!shown('dino'));
  // Climb the mother's side: Elena's parents replace Luca's.
  L.flip('c:2:' + id(M, 'elena').uid);
  L.build();
  assert.deepEqual(S.chain.map(p => p.id), ['paolo', 'marco', 'elena', 'franco']);
  assert.ok(!shown('giovanni'));
});

test('layout: one family colour until the climb turns onto the other parent’s side', () => {
  const { M, L } = setup();
  const S = L.S;
  S.base = id(M, 'paolo');
  L.build();
  assert.deepEqual([...new Set(S.vis.map(v => v.seg))], [0]);
  L.flip('c:2:' + id(M, 'elena').uid);
  L.build();
  const segOf = x => S.vis.find(v => v.n.id === x).seg;
  // Elena's side, from her up, is the next family; Luca, the parent the climb left, keeps the first.
  assert.equal(segOf('elena'), 1);
  assert.equal(segOf('franco'), 1);
  assert.equal(segOf('lia'), 1);
  assert.equal(segOf('luca'), 0);
  assert.equal(segOf('marco'), 0);
  assert.equal(segOf('paolo'), 0);
});

test('layout: cousins who married are drawn once, joined by a dashed line to the other parents', () => {
  const { M, L } = setup();
  const S = L.S;
  S.base = id(M, 'paolo');
  L.build();
  L.flip('k:' + id(M, 'sara').uid);
  L.build();
  // Anna, met again under Sara on Marco's row: no second card, a dashed line to her card beside Marco.
  assert.ok(S.linked.has(id(M, 'anna')));
  assert.equal(S.vis.filter(v => v.n.id === 'anna').length, 1);
  const real = S.vis.filter(v => !v.echo).map(v => v.n);
  assert.equal(new Set(real).size, real.length, 'nobody drawn twice');
});

test('layout: show() reaches anyone, from the base or a spouse', () => {
  const { M, L } = setup();
  const S = L.S;
  S.base = id(M, 'paolo');
  L.show(id(M, 'lia'));
  assert.ok(S.placed.includes(id(M, 'lia')));
  L.show(id(M, 'ugo'));
  assert.ok(S.placed.includes(id(M, 'ugo')));
});

test('fan: father left, mother right; cousins who married fill two slots; empty slots for parents not found', () => {
  const { M } = setup();
  const slots = fanSlots(M, id(M, 'paolo'));
  const at = (g, i) => { const s = slots.find(s => s.g === g && s.i === i); return s && s.n ? s.n.id : null; };
  assert.deepEqual([at(1, 0), at(1, 1)], ['marco', 'anna']);
  assert.deepEqual([0, 1, 2, 3].map(i => at(2, i)), ['luca', 'elena', 'pietro', 'sara']);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(i => at(3, i)), ['giovanni', 'maria', 'franco', 'lia', null, null, 'giovanni', 'maria']);
  const F = drawFan(M, id(M, 'paolo'), { home: id(M, 'paolo') });
  assert.match(F.svg, /Great-grandparent not yet found/);
  // Counted by slot per generation; the total counts each person once.
  assert.deepEqual(F.key.map(r => [r.g, r.found, r.of]), [[1, 2, 2], [2, 4, 4], [3, 6, 8]]);
  assert.equal(F.summary, '10 ancestors, 3 generations');
});

test('fan: colours follow the father’s line in from each great-grandparent', () => {
  const { M } = setup();
  const side = x => fanSlots(M, id(M, 'paolo')).find(s => s.n && s.n.id === x).side;
  assert.deepEqual(['paolo', 'marco', 'luca', 'giovanni'].map(side), [0, 0, 0, 0]);
  assert.equal(side('maria'), 1);
  assert.equal(side('elena'), 2);
  assert.equal(side('anna'), 4);
  assert.equal(side('sara'), 6);
});

test('fan: the thread runs from the middle down to the person the tree is from', () => {
  const { M } = setup();
  const ids = (root, home) => fanThread(M, id(M, root), id(M, home)).map(n => n.id);
  assert.deepEqual(ids('giovanni', 'paolo'), ['luca', 'marco', 'paolo']);
  assert.deepEqual(ids('paolo', 'paolo'), []);
  // Not an ancestor: straight down to them.
  assert.deepEqual(ids('rosa', 'paolo'), ['paolo']);
  // Through a spouse: Anna's line down to Marco, then to Marco.
  assert.deepEqual(ids('pietro', 'marco'), ['anna', 'marco']);
  assert.match(drawFan(M, id(M, 'giovanni'), { home: id(M, 'paolo') }).svg, /Back down to Paolo Rossi/);
});

// A line of made-up fathers 9 generations deep, each name longer than the last.
function deepTree() {
  const people = [], families = [];
  for (let g = 0; g < 9; g++) people.push({ id: 'p' + g, name: 'Rossi ' + 'Bartolomeo '.repeat(1 + (g >> 2)) + g, sex: 'm', birth: { date: String(1950 - 30 * g) } });
  for (let g = 0; g < 8; g++) families.push({ id: 'f' + g, partners: ['p' + (g + 1)], children: ['p' + g] });
  return buildModel({ people, families });
}

test('fan: each outer ring is as wide as its longest name needs', () => {
  const M = deepTree();
  const slots = fanSlots(M, M.byId.get('p0')), { radii, sizes } = fanRings(slots);
  for (let g = 1; g < radii.length; g++) assert.ok(radii[g] > radii[g - 1]);
  for (let g = FAN.RINGS.length; g <= 8; g++) {
    const longest = Math.max(...slots.filter(s => s.g === g && s.n).map(s => s.n.n.length));
    assert.ok(radii[g + 1] - radii[g] >= longest * sizes[g] * FAN.EM, 'ring ' + g);
  }
});

test('fan: zoomed out, a mark says how far back a line goes; names fade in as you zoom', () => {
  const M = deepTree();
  const F = drawFan(M, M.byId.get('p0'));
  const v = fanFit(F, 1000, 800);
  const marks = fanDeeps(F, v, 1000, 800);
  assert.match(marks, /6× ←|→ 6×/);
  assert.match(marks, /line goes back to 6× great-grandparents/);
  // Zoomed far in, the deepest names can be read, so no mark points past them.
  const far = fanDeeps(F, { x: 500, y: 400, k: F.kMax }, 1e9, 1e9);
  assert.doesNotMatch(far, /6×/);
  assert.equal(fanFade(F.sizes[8], .01, true), 0);
  assert.equal(fanFade(F.sizes[8], FAN.CLEAR / F.sizes[8], true), 1);
  assert.ok(fanFade(F.sizes[8], 1000, true) === 0, 'too big to use: faded out');
  // Lighting a generation lights the wedges from the middle out to it.
  assert.deepEqual([...fanLit(F, 3).lit].sort(), ['0:0', '1:0', '2:0', '3:0']);
});

test('fan: names are escaped', () => {
  const M = buildModel({ people: [P('a', 'Dino O\'Rossi <b>', 'm'), P('b', 'Ugo Rossi', 'm')], families: [{ id: 'f', partners: ['b'], children: ['a'] }] });
  const { svg } = drawFan(M, M.byId.get('a'));
  assert.ok(!svg.includes("O'Rossi") && !svg.includes('<b>'));
  assert.match(svg, /O&#39;Rossi &lt;b&gt;/);
});

test('connect: the path between two people, in words', () => {
  const { M } = setup();
  const say = (a, b) => { const p = kinStretches(M, id(M, a), id(M, b)); return p && kinWords(M, id(M, a), id(M, b), p); };
  const ends = p => p.map(([s, e]) => s.id + '-' + e.id).join(' x ');
  assert.equal(say('marco', 'anna').head, 'Marco and Anna are first cousins');
  assert.equal(say('paolo', 'giovanni').head, 'Giovanni is Paolo’s great-grandfather');
  assert.equal(say('marco', 'dino').head, 'Marco and Dino are brothers');
  assert.equal(say('marco', 'ugo').head, 'Marco and Ugo are half-brothers');
  assert.equal(say('paolo', 'paolo').head, 'That’s the same person');
  // Fewest marriages first: Elena's son Marco married Pietro's daughter Anna.
  assert.equal(ends(kinStretches(M, id(M, 'elena'), id(M, 'pietro'))), 'elena-marco x anna-pietro');
  assert.deepEqual(say('elena', 'pietro'), { head: 'Elena and Pietro are related by marriage', say: 'Elena’s son, Marco, married Anna, Pietro’s daughter.' });
  assert.deepEqual(say('dino', 'rosa'), { head: 'Dino and Rosa are related by marriage', say: 'Dino’s father, Luca, married Rosa.' });
  assert.equal(say('luca', 'rosa').head, 'Luca and Rosa married');
  // Nothing joins them.
  const lone = buildModel({ people: [P('a', 'Ada Rossi', 'f'), P('b', 'Bea Neri', 'f')] });
  assert.equal(kinStretches(lone, lone.byId.get('a'), lone.byId.get('b')), null);
});

test('connect: cousin explanations name the recorded ancestors and generation distances', () => {
  const tree = structuredClone(TREE);
  tree.people.push(P('child', 'Ada Bianchi', 'f'));
  tree.families.push({ id: 'f-anna-child', partners: ['anna'], children: ['child'] });
  const M = buildModel(tree);
  const words = (a, b) => kinWords(M, id(M, a), id(M, b), kinStretches(M, id(M, a), id(M, b)));
  assert.deepEqual(words('marco', 'anna'), {
    head: 'Marco and Anna are first cousins',
    say: 'Recorded common ancestors: Giovanni Rossi and Maria Neri. Marco is 2 generations below these ancestors; Anna is 2 generations below these ancestors.',
  });
  assert.deepEqual(words('marco', 'child'), {
    head: 'Marco and Ada are first cousins once removed',
    say: 'Recorded common ancestors: Giovanni Rossi and Maria Neri. Marco is 2 generations below these ancestors; Ada is 3 generations below these ancestors.',
  });
  assert.deepEqual(words('child', 'marco'), {
    head: 'Ada and Marco are first cousins once removed',
    say: 'Recorded common ancestors: Giovanni Rossi and Maria Neri. Ada is 3 generations below these ancestors; Marco is 2 generations below these ancestors.',
  });
  // One recorded common ancestor is still useful evidence for the explanation.
  tree.families[0].partners = ['giovanni'];
  const single = buildModel(tree), a = id(single, 'marco'), b = id(single, 'child');
  assert.equal(kinWords(single, a, b, kinStretches(single, a, b)).say,
    'Recorded common ancestor: Giovanni Rossi. Marco is 2 generations below this ancestor; Ada is 3 generations below this ancestor.');
});

test('connect: every step is a real parent, child or marriage, and no two cards share a place', () => {
  const { M } = setup();
  for (const a of M.people) for (const b of M.people) {
    if (a === b) continue;
    const who = a.id + '/' + b.id, p = kinStretches(M, a, b);
    if (!p) continue;
    assert.equal(p[0][0], a, who);
    assert.equal(p[p.length - 1][1], b, who);
    assert.equal(!!M.blood(a, b), p.length === 1, who);
    p.forEach(([s, e], i) => {
      if (i) assert.ok(M.spousesOf(p[i - 1][1]).includes(s), who + ': not married');
      const bp = bloodPath(M, s, e);
      for (const side of [bp.left, bp.right]) side.slice(1).forEach((n, j) => assert.ok(M.parentsOf(side[j]).includes(n), who + ': not a parent'));
      assert.equal(bp.left.at(-1), bp.right.at(-1), who);
    });
    assert.doesNotMatch(Object.values(kinWords(M, a, b, p)).join(' '), /undefined|null|NaN/, who);
    const K = kinLayout(M, p), at = K.cards.map(k => k.c + ',' + k.y);
    assert.equal(new Set(at).size, at.length, who + ': two cards in one place');
    for (const w of K.weds) assert.ok(w.a.y === w.b.y && w.b.c - w.a.c === 1, who + ': marriage not side by side');
  }
  // First cousins: both lines up to the shared couple, who sit over them, the husband on the left.
  const K = kinLayout(M, kinStretches(M, id(M, 'marco'), id(M, 'anna')));
  assert.deepEqual(K.cards.filter(k => k.y === 0).map(k => k.n.id), ['giovanni', 'maria']);
  assert.equal(K.rows, 3);
});

test('buildViewer: one page with the data and only the listed ledger lines', () => {
  const tree = structuredClone(TREE);
  tree.people[0].name = 'Giovanni </script> Rossi';
  const html = buildViewer({ tree, entries: [{ id: 'L001', verbatim: 'Paolo figlio di Marco', crop: 'a.jpg' }, { id: 'L002', verbatim: 'not listed' }], crops: 'crops/' });
  assert.ok(!html.includes('/*DATA*/') && !html.includes('/*APP*/'));
  assert.ok(html.includes('Paolo figlio di Marco'));
  assert.ok(!html.includes('not listed'));
  assert.equal(html.match(/<\/script>/g).length, 1, 'a name cannot close the script tag');
  assert.ok(!/^export |^import /m.test(html));
  const js = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Script(js), 'the page script compiles');
});

test('the demo tree is valid and its page is built from the current viewer', () => {
  const dir = new URL('../examples/demo-tree/', import.meta.url);
  const tree = JSON.parse(readFileSync(new URL('tree.json', dir), 'utf8'));
  assert.deepEqual(checkTree(tree), []);
  assert.equal(readFileSync(new URL('tree.html', dir), 'utf8'), buildViewer({ tree, from: 'anna-roosevelt-halsted-1906' }),
    'examples/demo-tree/tree.html is out of date: rebuild it (examples/demo-tree/README.md)');
});

test('tree.mjs view writes the page next to the tree', () => {
  const tmp = join(realpathSync(mkdtempSync(join(tmpdir(), 'agentree-view-'))), 'p');
  cpSync(fileURLToPath(new URL('../examples/sample-project/', import.meta.url)), tmp, { recursive: true });
  const bin = fileURLToPath(new URL('../bin/tree.mjs', import.meta.url));
  const r = spawnSync('node', [bin, 'view'], { cwd: tmp, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /tree\.html: 3 people/);
  const html = readFileSync(join(tmp, 'research/tree.html'), 'utf8');
  assert.match(html, /"crops":"crops\/"/);
  assert.match(html, /è comparso Antonio Corvino/); // L001's words, listed by the births source
  const bad = spawnSync('node', [bin, 'view', '--from', 'nobody'], { cwd: tmp, encoding: 'utf8' });
  assert.equal(bad.status, 1);
});

test('relate: kin word, shared ancestors and the line between two people', () => {
  assert.deepEqual(relate(TREE, 'marco', 'anna'), {
    relation: 'Marco’s first cousin',
    shared: ['Giovanni Rossi (giovanni)', 'Maria Neri (maria)'],
    line: 'Marco Rossi (marco) → Luca Rossi (luca) → Giovanni Rossi (giovanni) ← Sara Rossi (sara) ← Anna Bianchi (anna)',
  });
  assert.equal(relate(TREE, 'paolo', 'ugo').shared.join(), 'Luca Rossi (luca)');
  assert.equal(relate(TREE, 'paolo', 'giovanni').line, 'Paolo Rossi (paolo) → Marco Rossi (marco) → Luca Rossi (luca) → Giovanni Rossi (giovanni)');
  assert.deepEqual(relate(TREE, 'paolo', 'giovanni').shared, []);
  assert.equal(relate(TREE, 'dino', 'rosa').line, 'Dino Rossi (dino) → Luca Rossi (luca) × Rosa Gallo (rosa)');
  assert.equal(relate(TREE, 'marco', 'pietro').line, 'Marco Rossi (marco) → Luca Rossi (luca) → Giovanni Rossi (giovanni) ← Sara Rossi (sara) × Pietro Bianchi (pietro)');
  assert.equal(relate(TREE, 'elena', 'pietro').relation, null);
  assert.equal(pickPerson(TREE, 'luca').person.id, 'luca');
  assert.equal(pickPerson(TREE, 'anna bianchi').person.id, 'anna');
  assert.equal(pickPerson(TREE, 'Bianchi').matches.length, 2);
});

test('tree.mjs relate', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-relate-')));
  const file = join(dir, 'tree.json');
  writeFileSync(file, JSON.stringify(TREE));
  const run = (...a) => spawnSync('node', [fileURLToPath(new URL('../bin/tree.mjs', import.meta.url)), 'relate', ...a, '--file', file], { encoding: 'utf8' });
  const r = run('Marco Rossi', 'anna');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Anna Bianchi (anna): Marco’s first cousin\nNearest shared ancestors: Giovanni Rossi (giovanni) and Maria Neri (maria)\n' +
    'Marco Rossi (marco) → Luca Rossi (luca) → Giovanni Rossi (giovanni) ← Sara Rossi (sara) ← Anna Bianchi (anna)\n');
  assert.match(run('elena', 'pietro').stdout, /not related on the tree/);
  const amb = run('Rossi', 'anna');
  assert.equal(amb.status, 1);
  assert.match(amb.stderr, /Rossi: \d+ people match; use an id/);
  assert.equal(run('nobody', 'anna').status, 1);
  assert.equal(run('anna').status, 1);
});
