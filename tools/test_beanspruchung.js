// Prüft den Rechenkern lib/beanspruchung.js an Beispielen aus den Kursunterlagen. Aufruf: node tools/test_beanspruchung.js
const B = require('../lib/beanspruchung.js');
const C = ['N', 'Q2', 'Q3', 'T', 'M2', 'M3'];
let fails = 0;
function check(name, model, expect) {
  const r = B.compute(model);
  if (r.fatal) { console.log('✗', name, '–', r.fatal, JSON.stringify(r.errors)); fails++; return r; }
  for (const [key, want] of Object.entries(expect)) {
    let got;
    if (key.startsWith('R:')) { const u = r.reactions.find(u => u.name === key.slice(2)); got = u ? B.fmtVal(r, u.vals, u.kind === 'M') : '(fehlt)'; }
    else { const [mi, ri, comp] = key.split('.'); const m = r.members[+mi], rg = m.ranges[+ri], c = C.indexOf(comp);
      got = B.fmtPoly(r, rg.loc.map(l => l[c]), c >= 3, m.v, m.off); }
    const ok = got === want; if (!ok) fails++;
    console.log(ok ? '✓' : '✗', name, key, '=', got, ok ? '' : '   erwartet: ' + want);
  }
  return r;
}

// Serie 12, Schnellübung A1: L-Träger, eingespannt in A, F in C in +y
check('Serie 12 A1', {
  mode: '3d', unit: { name: 'L' }, syms: [{ name: 'F', kind: 'F' }],
  nodes: [{ name: 'A', x: '0', y: '0', z: '0' }, { name: 'B', x: 'L', y: '0', z: '0' }, { name: 'C', x: 'L', y: '0', z: 'L' }],
  members: [{ a: 'A', b: 'B' }, { a: 'B', b: 'C' }],
  supports: [{ node: 'A', type: 'einspannung' }],
  loads: [{ type: 'F', at: 'C', val: '(0, F, 0)' }],
}, { 'R:A_y': '−F', 'R:M_Ax': 'FL', 'R:M_Az': '−FL', '0.0.N': '0', '0.0.Q2': 'F', '0.0.T': '−FL', '0.0.M3': 'F(L − x)', '1.0.Q2': 'F', '1.0.T': '0', '1.0.M3': 'F(L − z)' });

// Übungsheft Kap. 8, Aufgabe 1 (Abb. 8.5–8.9): Balken A–E, Festlager A, Loslager D
check('Übungsheft Abb. 8.9', {
  mode: '2d', unit: { name: 'a' }, syms: [{ name: 'P', kind: 'F' }],
  nodes: [{ name: 'A', x: '0', y: '0' }, { name: 'B', x: '3a', y: '0' }, { name: 'C', x: '6a', y: '0' }, { name: 'D', x: '9a', y: '0' }, { name: 'E', x: '11a', y: '0' }],
  members: [{ a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'E' }],
  supports: [{ node: 'A', type: 'fest' }, { node: 'D', type: 'los', dir: '+y' }],
  loads: [{ type: 'M', at: 'B', val: '(0, 0, 2a*P)' }, { type: 'F', at: 'C', val: '(0, 3P, 0)' }, { type: 'q', at: 'D-E', val: 'P/(2a)', dir: 'e2' }, { type: 'F', at: 'E', val: '(2P, 0, 0)' }],
}, { '0.0.N': '2P', '0.0.Q2': '2P/3', '0.0.M3': '−2Px/3', '1.0.M3': '−2Pa − 2Px/3', '2.0.Q2': '−7P/3', '2.0.M3': '−20Pa + 7Px/3', '3.0.Q2': 'P(11a − x)/(2a)', '3.0.M3': 'P(11a − x)²/(4a)' });

// Kragarm mit konstanter Streckenlast q0
check('Kragarm q0', {
  mode: '2d', unit: { name: 'L' }, syms: [{ name: 'q0', kind: 'q' }],
  nodes: [{ name: 'A', x: '0', y: '0' }, { name: 'B', x: 'L', y: '0' }], members: [{ a: 'A', b: 'B' }],
  supports: [{ node: 'A', type: 'einspannung' }], loads: [{ type: 'q', at: 'A-B', val: 'q0' }],
}, { 'R:A_y': '−q₀L', 'R:M_A': '−q₀L²/2', '0.0.Q2': 'q₀(L − x)', '0.0.M3': 'q₀(L − x)²/2' });

// Einfeldträger mit Dreieckslast 0..q0
check('Dreieckslast', {
  mode: '2d', unit: { name: 'L' }, syms: [{ name: 'q0', kind: 'q' }],
  nodes: [{ name: 'A', x: '0', y: '0' }, { name: 'B', x: 'L', y: '0' }], members: [{ a: 'A', b: 'B' }],
  supports: [{ node: 'A', type: 'fest' }, { node: 'B', type: 'los' }], loads: [{ type: 'q', at: 'A-B', val: '0..q0' }],
}, { 'R:A_y': '−q₀L/6', 'R:B_y': '−q₀L/3', '0.0.Q2': 'q₀L/6 − q₀x²/(2L)' });

// Einzelkraft auf dem Bereich (Stelle L/3) und Zahlenwerte
check('Einzelkraft L/3', {
  mode: '2d', unit: { name: 'L' }, syms: [{ name: 'F', kind: 'F' }],
  nodes: [{ name: 'A', x: '0', y: '0' }, { name: 'B', x: 'L', y: '0' }], members: [{ a: 'A', b: 'B' }],
  supports: [{ node: 'A', type: 'fest' }, { node: 'B', type: 'los' }], loads: [{ type: 'F', at: 'A-B', pos: 'L/3', val: '(0, F, 0)' }],
}, { '0.0.Q2': '2F/3', '0.0.M3': '−2Fx/3', '0.1.Q2': '−F/3', '0.1.M3': '−F(L − x)/3' });

// Buch Fig. 14.4: Kragarm, exzentrische Kraft als F und Torsionsmoment M0 = eF
check('Buch Fig. 14.4', {
  mode: '3d', unit: { name: 'L' }, syms: [{ name: 'F', kind: 'F' }, { name: 'M0', kind: 'M' }],
  nodes: [{ name: 'A', x: '0', y: '0', z: '0' }, { name: 'E', x: 'L', y: '0', z: '0' }], members: [{ a: 'A', b: 'E' }],
  supports: [{ node: 'A', type: 'einspannung' }], loads: [{ type: 'F', at: 'E', val: '(0, F, 0)' }, { type: 'M', at: 'E', val: '(-M0, 0, 0)' }],
}, { '0.0.Q2': 'F', '0.0.T': '−M₀', '0.0.M3': 'F(L − x)', 'R:M_Az': '−FL' });

// statisch unbestimmt
{ const r = B.compute({ mode: '2d', unit: { name: 'L' }, syms: [{ name: 'F', kind: 'F' }], nodes: [{ name: 'A', x: '0', y: '0' }, { name: 'B', x: 'L', y: '0' }], members: [{ a: 'A', b: 'B' }],
  supports: [{ node: 'A', type: 'einspannung' }, { node: 'B', type: 'los' }], loads: [{ type: 'F', at: 'B', val: '(0,F,0)' }] });
  const ok = r.status && r.status.kind === 'unbestimmt'; if (!ok) fails++; console.log(ok ? '✓' : '✗', 'unbestimmt erkannt', r.fatal); }
// Gelenk macht Gerberträger bestimmt
{ const r = B.compute({ mode: '2d', unit: { name: 'L' }, syms: [{ name: 'F', kind: 'F' }], nodes: [{ name: 'A', x: '0', y: '0' }, { name: 'G', x: 'L', y: '0' }, { name: 'B', x: '2L', y: '0' }],
  members: [{ a: 'A', b: 'G' }, { a: 'G', b: 'B' }], supports: [{ node: 'A', type: 'einspannung' }, { node: 'G', type: 'gelenk' }, { node: 'B', type: 'los' }], loads: [{ type: 'q', at: 'G-B', val: 'F/L' }] });
  const ok = !r.fatal && Math.abs(r.reactions.find(u => u.name === 'B_y').vals[0] + 0.5) < 1e-9; if (!ok) fails++; console.log(ok ? '✓' : '✗', 'Gelenk: B_y = −F/2', r.fatal || ''); }

console.log(fails ? fails + ' Fehler' : 'alles ok'); process.exit(fails ? 1 : 0);
