/* Beanspruchung (Schnittgrössen) in Stabträgern aus geraden Bereichen.
   Rechenkern ohne DOM: werkzeuge/schnittgroessen.html benutzt ihn, tools/test_beanspruchung.js prüft ihn mit node.

   Konventionen (Übungsheft Kap. 8, Gl. 8.1/8.2, Abb. 8.1; Buch Kap. 14):
   - Jeder Bereich hat die lokale Basis e1 (entlang der Achse, vom Anfangs- zum Endknoten), e2, e3 = e1 × e2.
   - Die Beanspruchung {R, M_C} wirkt am positiven Schnittufer S_n' (äussere Normale +e1, Teil ' auf der Seite des
     Anfangsknotens): R = N e1 + Q2 e2 + Q3 e3, M_C = T e1 + M2 e2 + M3 e3.
   - Gleichgewicht von Teil '' (Seite des Endknotens): R = Σ F'' und M_C = Σ (r − r_C) × F'' + Σ M''.
   - Lagerreaktionen sind positiv in Richtung der globalen Achsen (bzw. der angegebenen Lagerrichtung).

   Symbolisch wird mit Superposition gerechnet: Längeneinheit L = 1 und jede Lastgrösse (F, q0, M0, …) einzeln = 1.
   Jedes Ergebnis ist dann ein Polynom in der Laufvariable mit Zahlenkoeffizienten pro Lastgrösse; die Potenz von L
   folgt aus den Einheiten (Kraft, Kraft/Länge, Kraft·Länge).
   Gekrümmte Bereiche sind noch nicht eingebaut; ein Bereich liefert seine Lage r(s) und Basis über pos()/basis(),
   damit ein Bogen später als weitere Bereichsart dazukommen kann. */
(function (root) {
  'use strict';
  const EPS = 1e-9;

  // ---------- Vektoren ----------
  const add = (a, b) => a.map((x, i) => x + b[i]);
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const mul = (a, k) => a.map(x => x * k);
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => Math.sqrt(dot(a, a));
  const unit = a => { const n = norm(a); return n < 1e-12 ? null : mul(a, 1 / n); };

  // ---------- Polynome in einer Variablen: p[j] · s^j ----------
  const P = {
    add(a, b) { const r = []; for (let i = 0; i < Math.max(a.length, b.length); i++) r[i] = (a[i] || 0) + (b[i] || 0); return r; },
    sub(a, b) { return P.add(a, P.scale(b, -1)); },
    scale: (a, k) => a.map(x => x * k),
    mul(a, b) { const r = new Array(a.length + b.length - 1).fill(0); a.forEach((x, i) => b.forEach((y, j) => { r[i + j] += x * y; })); return r; },
    integ: a => [0, ...a.map((c, j) => c / (j + 1))],
    deriv: a => a.slice(1).map((c, j) => c * (j + 1)),
    ev: (a, x) => { let v = 0; for (let j = a.length - 1; j >= 0; j--) v = v * x + a[j]; return v; },
    // q(x) = a(x + h)
    shift(a, h) { let r = [0]; for (let j = a.length - 1; j >= 0; j--) r = P.add(P.mul(r, [h, 1]), [a[j]]); return r; },
    pow(a, n) { let r = [1]; for (let i = 0; i < n; i++) r = P.mul(r, a); return r; },
    clean(a, tol = 1e-10) { const r = a.map(c => (Math.abs(c) < tol ? 0 : c)); while (r.length > 1 && r[r.length - 1] === 0) r.pop(); return r; },
    isZero: (a, tol = 1e-10) => a.every(c => Math.abs(c) < tol),
    isConst: a => a.slice(1).every(c => Math.abs(c) < 1e-12),
  };
  const zero3 = () => [[0], [0], [0]];

  // ---------- Ausdrücke: "2L", "q0*L/2", "F*cos(30)", "q0*(1 - x/L)" → Polynom in der Laufvariable ----------
  const FN = { sqrt: Math.sqrt, sin: x => Math.sin(x * Math.PI / 180), cos: x => Math.cos(x * Math.PI / 180), tan: x => Math.tan(x * Math.PI / 180), abs: Math.abs };
  function normSrc(src) {
    return String(src).replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/[·×]/g, '*').replace(/[−–]/g, '-').replace(/²/g, '^2').replace(/³/g, '^3')
      .replace(/[₀-₉]/g, c => String(c.charCodeAt(0) - 0x2080)).replace(/°/g, '').trim();
  }
  function tokenize(s) {
    const toks = []; let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (/[0-9.]/.test(ch)) { let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++; const v = parseFloat(s.slice(i, j)); if (isNaN(v)) throw new Error('Zahl?'); toks.push({ t: 'n', v }); i = j; continue; }
      if (/[a-zA-Z_]/.test(ch)) { let j = i; while (j < s.length && /[a-zA-Z_0-9]/.test(s[j])) j++; toks.push({ t: 'id', v: s.slice(i, j) }); i = j; continue; }
      if ('+-*/^()'.includes(ch)) { toks.push({ t: ch }); i++; continue; }
      throw new Error('Zeichen „' + ch + '“');
    }
    return toks;
  }
  // env: { name: Polynom }; Rückgabe: Polynom
  function evalPoly(src, env) {
    const s = normSrc(src); if (!s) throw new Error('leer');
    const toks = tokenize(s); let p = 0;
    const peek = () => toks[p], eat = t => (toks[p] && toks[p].t === t ? (p++, true) : false);
    const constOf = (a, what) => { if (!P.isConst(a)) throw new Error(what + ' nur mit Zahlen'); return a[0]; };
    const expr = () => { let a = term(); for (;;) { if (eat('+')) a = P.add(a, term()); else if (eat('-')) a = P.sub(a, term()); else return a; } };
    const term = () => { let a = unary(); for (;;) {
      if (eat('*')) a = P.mul(a, unary());
      else if (eat('/')) { const b = unary(); const d = constOf(b, 'Division'); if (Math.abs(d) < 1e-15) throw new Error('Division durch 0'); a = P.scale(a, 1 / d); }
      else if (peek() && ['n', 'id', '('].includes(peek().t)) a = P.mul(a, power());
      else return a; } };
    const unary = () => { if (eat('-')) return P.scale(unary(), -1); if (eat('+')) return unary(); return power(); };
    const power = () => { const a = primary(); if (eat('^')) { const b = unary(); const n = constOf(b, 'Exponent');
      if (P.isConst(a)) return [Math.pow(a[0], n)];
      if (n < 0 || Math.round(n) !== n || n > 8) throw new Error('Exponent der Laufvariable: 0, 1, 2, …'); return P.pow(a, n); } return a; };
    const primary = () => {
      const k = peek(); if (!k) throw new Error('unvollständig');
      if (k.t === 'n') { p++; return [k.v]; }
      if (k.t === '(') { p++; const a = expr(); if (!eat(')')) throw new Error('„)“ fehlt'); return a; }
      if (k.t === 'id') { p++; const n = k.v;
        if (FN[n.toLowerCase()]) { if (!eat('(')) throw new Error(n + '(…) braucht Klammern'); const a = expr(); if (!eat(')')) throw new Error('„)“ fehlt'); return [FN[n.toLowerCase()](constOf(a, n))]; }
        if (n === 'pi') return [Math.PI];
        if (Object.prototype.hasOwnProperty.call(env, n)) return env[n].slice();
        throw new Error('unbekannt: ' + n); }
      throw new Error('unerwartet: ' + k.t);
    };
    const r = expr(); if (p < toks.length) throw new Error('unerwartet: ' + (toks[p].v || toks[p].t));
    if (r.some(c => !isFinite(c))) throw new Error('keine Zahl');
    return r;
  }
  function splitTop(s, sep) {
    const out = []; let d = 0, cur = '';
    for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === sep && d === 0) { out.push(cur); cur = ''; } else cur += ch; }
    out.push(cur); return out;
  }
  const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  // Richtung: "+x", "-y", "e_z", "(1,0,1)"; lokale Basis "e1"/"e2"/"e3" → { local: 0..2, sign }
  function parseDir(src, allowLocal) {
    let s = normSrc(src).replace(/\s/g, '');
    let sign = 1; if (s[0] === '-') { sign = -1; s = s.slice(1); } else if (s[0] === '+') s = s.slice(1);
    let m = /^(?:e_?)?([xyz])$/.exec(s); if (m) return { v: mul(AXES[m[1]], sign) };
    m = /^e_?([123])$/.exec(s); if (m) { if (!allowLocal) throw new Error('hier nur globale Richtung'); return { local: +m[1] - 1, sign }; }
    if (/^\(.*\)$/.test(s)) { const parts = splitTop(s.slice(1, -1), ','); if (parts.length < 2 || parts.length > 3) throw new Error('(x, y, z)');
      const v = parts.map(t => { const r = evalPoly(t, { pi: [Math.PI] }); if (!P.isConst(r)) throw new Error('Zahl erwartet'); return r[0]; }); while (v.length < 3) v.push(0);
      const u = unit(v); if (!u) throw new Error('Nullvektor'); return { v: mul(u, sign) }; }
    throw new Error('Richtung: +x, -y, e2 oder (x, y, z)');
  }
  // Vektor aus Ausdrücken: "(0, F, 0)" oder "-F e_y" / "F*(1,0,0)"; env ohne Laufvariable
  function parseVec(src, env) {
    const s = normSrc(src);
    if (/^\(.*\)$/.test(s) && splitTop(s.slice(1, -1), ',').length > 1) {
      const parts = splitTop(s.slice(1, -1), ','); if (parts.length > 3) throw new Error('höchstens 3 Komponenten');
      const v = parts.map(t => { const r = evalPoly(t, env); if (!P.isConst(r)) throw new Error('Laufvariable nicht erlaubt'); return r[0]; }); while (v.length < 3) v.push(0); return v;
    }
    let m = /^(.*?)\s*\*?\s*([+-]?)\s*e_?([xyz])$/.exec(s);
    if (m) { const k = m[1].trim() ? evalPoly(m[1].trim() === '-' ? '-1' : m[1].trim() === '+' ? '1' : m[1], env) : [1]; return mul(AXES[m[3]], k[0] * (m[2] === '-' ? -1 : 1)); }
    m = /^(.*?)\s*\*\s*(\(.*\))$/.exec(s);
    if (m) { const k = evalPoly(m[1], env)[0]; const d = parseVec(m[2], env); return mul(d, k); }
    throw new Error('Vektor als (x, y, z) oder F e_y');
  }

  // ---------- Modell → Ergebnis ----------
  const KIND_EXP = { F: 0, q: -1, M: 1 };     // Lastgrösse ~ Kraft · L^k

  function compute(model) {
    const errors = [];      // { where, msg }
    const err = (where, msg) => { errors.push({ where, msg }); };
    const dim = model.mode === '2d' ? 2 : 3;
    const Lname = (model.unit && model.unit.name || 'L').trim() || 'L';
    const numeric = !!model.numeric;
    const syms = (model.syms || []).filter(s => s.name && s.name.trim()).map(s => ({ name: s.name.trim(), kind: s.kind in KIND_EXP ? s.kind : 'F', val: s.val }));
    // Basis der Superposition
    let Lval = 1; const symVals = {};
    if (numeric) {
      Lval = numVal(model.unit && model.unit.val, 'unit.val', 1);
      syms.forEach((s, i) => { symVals[s.name] = numVal(s.val, 'syms.' + i + '.val', 1); });
    }
    function numVal(src, where, def) { if (src == null || String(src).trim() === '') return def; try { const r = evalPoly(src, {}); return r[0]; } catch (e) { err(where, e.message); return def; } }
    const basis = numeric ? [{ name: '', kind: 'F' }] : syms;
    const K = basis.length;
    // Umgebung für Geometrie (nur Längeneinheit) und Lasten (Basis k)
    const geoEnv = { [Lname]: [Lval] };
    const loadEnv = k => { const e = { [Lname]: [Lval] }; syms.forEach(s => { e[s.name] = [numeric ? symVals[s.name] : (s === basis[k] ? 1 : 0)]; }); return e; };
    const zeroEnv = () => { const e = { [Lname]: [Lval] }; syms.forEach(s => { e[s.name] = [0]; }); return e; };
    const geo = (src, where) => { try { const r = evalPoly(src === '' || src == null ? '0' : src, geoEnv); if (!P.isConst(r)) throw new Error('Zahl erwartet'); return r[0]; } catch (e) { err(where, e.message); return NaN; } };

    // Knoten
    const nodes = {}, nodeList = [];
    (model.nodes || []).forEach((n, i) => {
      const name = (n.name || '').trim(); if (!name) { err('nodes.' + i + '.name', 'Name fehlt'); return; }
      if (nodes[name]) { err('nodes.' + i + '.name', 'doppelt'); return; }
      const p = [geo(n.x, 'nodes.' + i + '.x'), geo(n.y, 'nodes.' + i + '.y'), dim === 2 ? 0 : geo(n.z, 'nodes.' + i + '.z')];
      nodes[name] = { name, p, i, members: [] }; nodeList.push(nodes[name]);
    });
    // Bereiche (gerade)
    const members = [];
    (model.members || []).forEach((m, i) => {
      const A = nodes[(m.a || '').trim()], B = nodes[(m.b || '').trim()];
      if (!A) { err('members.' + i + '.a', 'Knoten?'); return; } if (!B) { err('members.' + i + '.b', 'Knoten?'); return; }
      if (A === B) { err('members.' + i + '.b', 'gleicher Knoten'); return; }
      if (A.p.some(isNaN) || B.p.some(isNaN)) return;
      const d = sub(B.p, A.p), len = norm(d); if (len < 1e-12) { err('members.' + i + '.b', 'Länge 0'); return; }
      const e1 = mul(d, 1 / len);
      let e2 = null;
      if (m.e2 && String(m.e2).trim()) {
        try { const r = parseDir(m.e2, false).v; e2 = unit(sub(r, mul(e1, dot(r, e1)))); if (!e2) throw new Error('parallel zu e1'); } catch (e) { err('members.' + i + '.e2', e.message); }
      }
      if (!e2) {
        if (dim === 2) e2 = cross([0, 0, 1], e1);
        else { const y = [0, 1, 0]; e2 = unit(sub(y, mul(e1, dot(y, e1)))) || [1, 0, 0]; }
      }
      if (dim === 2 && Math.abs(e2[2]) > 1e-9) { err('members.' + i + '.e2', 'in 2D in der x-y-Ebene'); e2 = cross([0, 0, 1], e1); }
      const e3 = cross(e1, e2);
      const axis = ['x', 'y', 'z'].find((a, j) => Math.abs(Math.abs(e1[j]) - 1) < 1e-9);
      const mem = { i, a: A.name, b: B.name, A: A.p, B: B.p, len, e1, e2, e3, kind: 'gerade', varAuto: !(m.v && m.v.trim()), v: (m.v && m.v.trim()) || axis || 's', off: 0,
        pos: s => add(A.p, mul(e1, s)), basis: () => [e1, e2, e3] };
      // Laufvariable läuft durch, wenn der Bereich einen früheren geradlinig fortsetzt
      if (m.off != null && String(m.off).trim() !== '') mem.off = geo(m.off, 'members.' + i + '.off') || 0;
      else { const prev = members.find(q => q.b === mem.a && norm(sub(q.e1, e1)) < 1e-9 && q.v === mem.v); if (prev) mem.off = prev.off + prev.len; }
      A.members.push(mem); B.members.push(mem); members.push(mem);
    });
    const result = { errors, dim, Lname, numeric, Lval, basis, nodes, nodeList, members, reactions: [], loads: [], fatal: null, status: null };
    if (!members.length) { result.fatal = 'Mindestens einen Bereich (Träger zwischen zwei Knoten) eingeben.'; return result; }
    // zusammenhängend und ohne geschlossene Schleife
    {
      const seen = new Set([members[0].a]), stack = [members[0].a];
      while (stack.length) { const n = stack.pop(); for (const m of nodes[n].members) { const o = m.a === n ? m.b : m.a; if (!seen.has(o)) { seen.add(o); stack.push(o); } } }
      const loose = members.filter(m => !seen.has(m.a) || !seen.has(m.b)); if (loose.length) { result.fatal = 'Der Träger ist nicht zusammenhängend.'; return result; }
      const used = nodeList.filter(n => n.members.length); if (members.length !== used.length - 1) { result.fatal = 'Geschlossener Rahmen (Schleife): innerlich statisch unbestimmt, das Werkzeug rechnet nur offene Träger.'; return result; }
    }
    // Teil '' eines Bereichs: Knoten auf der Seite des Endknotens
    const sideNodes = (m, from) => { const set = new Set([from]), stack = [from]; while (stack.length) { const n = stack.pop(); for (const q of nodes[n].members) { if (q === m) continue; const o = q.a === n ? q.b : q.a; if (!set.has(o)) { set.add(o); stack.push(o); } } } return set; };
    members.forEach(m => { m.down = sideNodes(m, m.b); m.downMembers = new Set(members.filter(q => q !== m && m.down.has(q.a) && m.down.has(q.b))); });
    const findMember = (src, where) => {
      const t = normSrc(src).replace(/\s/g, ''); const parts = t.split(/-|–|—/); if (parts.length !== 2) { err(where, 'Bereich als A-B'); return null; }
      const m = members.find(q => (q.a === parts[0] && q.b === parts[1]) || (q.a === parts[1] && q.b === parts[0])); if (!m) { err(where, 'kein Bereich ' + parts.join('–')); return null; }
      return m;
    };
    // Laufvariable des Bereichs (mit Versatz) → Abstand t vom Anfangsknoten
    const varEnv = (m, extra) => ({ ...extra, [m.v]: [m.off, 1], s: [m.off, 1] });

    // Lasten
    const pointLoads = [], lineLoads = [];
    (model.loads || []).forEach((l, i) => {
      const w = 'loads.' + i;
      const at = (l.at || '').trim(); if (!at) { err(w + '.at', 'Ort fehlt'); return; }
      if (l.type === 'F' || l.type === 'M') {
        let node = nodes[at] ? at : null, mem = null, t = 0;
        if (!node) { mem = findMember(at, w + '.at'); if (!mem) return;
          if (!l.pos || !String(l.pos).trim()) { err(w + '.pos', 'Stelle auf dem Bereich'); return; }
          try { const r = evalPoly(l.pos, geoEnv); t = r[0] - mem.off; } catch (e) { err(w + '.pos', e.message); return; }
          if (t < -1e-9 || t > mem.len + 1e-9) { err(w + '.pos', 'ausserhalb des Bereichs'); return; }
          if (t < 1e-9) { node = mem.a; mem = null; } else if (t > mem.len - 1e-9) { node = mem.b; mem = null; } }
        if (node && !nodes[node].members.length) { err(w + '.at', 'Knoten liegt auf keinem Bereich'); return; }
        const vals = [];
        try {
          const z = parseVec(l.val, zeroEnv()); if (!numeric && norm(z) > 1e-12) throw new Error('Last ohne Lastgrösse (' + syms.map(s => s.name).join(', ') + ')');
          for (let k = 0; k < K; k++) vals.push(parseVec(l.val, loadEnv(k)));
        } catch (e) { err(w + '.val', e.message); return; }
        if (dim === 2) { const bad = vals.some(v => (l.type === 'F' ? Math.abs(v[2]) : Math.hypot(v[0], v[1])) > 1e-12); if (bad) { err(w + '.val', l.type === 'F' ? 'in 2D: Kraft (Fx, Fy)' : 'in 2D: Moment um z, (0, 0, M)'); return; } }
        const r = node ? nodes[node].p : mem.pos(t);
        pointLoads.push({ i, type: l.type, node, mem, t, r, vals, label: l.name || labelOf(l.val) });
      } else if (l.type === 'q') {
        const mem = findMember(at, w + '.at'); if (!mem) return;
        let t1 = 0, t2 = mem.len;
        if (l.pos && String(l.pos).trim()) {
          const pr = String(l.pos).split('..'); if (pr.length !== 2) { err(w + '.pos', 'von..bis, z. B. 0..L/2'); return; }
          try { t1 = pr[0].trim() ? evalPoly(pr[0], geoEnv)[0] - mem.off : 0; t2 = pr[1].trim() ? evalPoly(pr[1], geoEnv)[0] - mem.off : mem.len; } catch (e) { err(w + '.pos', e.message); return; }
          if (t1 > t2) [t1, t2] = [t2, t1];
          if (t1 < -1e-9 || t2 > mem.len + 1e-9 || t2 - t1 < 1e-9) { err(w + '.pos', 'ausserhalb des Bereichs'); return; }
        }
        let dir;
        try { dir = parseDir(l.dir && String(l.dir).trim() ? l.dir : (dim === 2 ? 'e2' : 'e2'), true); } catch (e) { err(w + '.dir', e.message); return; }
        const u = dir.local != null ? mul(mem.basis()[dir.local], dir.sign) : dir.v;
        if (dim === 2 && Math.abs(u[2]) > 1e-9) { err(w + '.dir', 'in 2D in der x-y-Ebene'); return; }
        // Verlauf: "q0" konstant, "q0..0" linear von Anfang bis Ende, oder Formel in der Laufvariable
        const vs = String(l.val || '').split('..');
        const qs = [];
        try {
          for (let k = -1; k < K; k++) {
            const env = varEnv(mem, k < 0 ? zeroEnv() : loadEnv(k)); let q;
            if (vs.length === 2) { const a = evalPoly(vs[0], env), b = evalPoly(vs[1], env); if (!P.isConst(a) || !P.isConst(b)) throw new Error('Anfangs- und Endwert ohne Laufvariable');
              q = [a[0] - (b[0] - a[0]) / (t2 - t1) * t1, (b[0] - a[0]) / (t2 - t1)]; }
            else if (vs.length === 1) { q = evalPoly(vs[0], env); q = P.shift(q, 0); }
            else throw new Error('Wert oder Anfang..Ende');
            // q in t: evalPoly lieferte q(t) direkt, weil die Laufvariable als off + t eingesetzt wurde
            if (k < 0) { if (!numeric && !P.isZero(q, 1e-12)) throw new Error('Last ohne Lastgrösse (' + syms.map(s => s.name).join(', ') + ')'); }
            else qs.push(P.clean(q, 1e-14));
          }
        } catch (e) { err(w + '.val', e.message); return; }
        lineLoads.push({ i, mem, t1, t2, u, dir, qs, label: l.name || labelOf(vs.length === 2 && /^\s*[-+]?0*\.?0*\s*$/.test(vs[0]) ? vs[1] : vs[0]) });
      } else err(w + '.type', 'Art?');
    });
    // Beschriftung einer Last: die eine Komponente ungleich 0 ohne Vorzeichen ("(0, 3P, 0)" → "3P"), sonst der ganze Ausdruck
    function labelOf(src) {
      let s = normSrc(src || '').replace(/\s+/g, '');
      if (/^\(.*\)$/.test(s)) { const c = splitTop(s.slice(1, -1), ',').filter(t => !/^[+-]?0*\.?0*$/.test(t)); if (c.length === 1) s = c[0]; }
      const r = s.split('..'); if (r.length === 2) s = /^[+-]?0*\.?0*$/.test(r[1]) ? r[0] : r[1];
      s = s.replace(/^[+-]/, '').replace(/e_?[xyz]$/, '').replace(/\*$/, '').replace(/(\d)\*(?=[A-Za-z(])/g, '$1').replace(/\*/g, '');
      return s.length > 16 ? s.slice(0, 15) + '…' : s;
    }

    // Lager und Gelenke → Unbekannte
    const unknowns = [], hinges = [];
    (model.supports || []).forEach((s, i) => {
      const w = 'supports.' + i, n = nodes[(s.node || '').trim()];
      if (!n) { err(w + '.node', 'Knoten?'); return; } if (!n.members.length) { err(w + '.node', 'Knoten liegt auf keinem Bereich'); return; }
      const F = d => ({ node: n.name, r: n.p, kind: 'F', d }), M = d => ({ node: n.name, r: n.p, kind: 'M', d });
      const nm = n.name, list = [];
      switch (s.type) {
        case 'einspannung': list.push(Object.assign(F(AXES.x), { name: nm + '_x' }), Object.assign(F(AXES.y), { name: nm + '_y' }));
          if (dim === 3) list.push(Object.assign(F(AXES.z), { name: nm + '_z' }), Object.assign(M(AXES.x), { name: 'M_' + nm + 'x' }), Object.assign(M(AXES.y), { name: 'M_' + nm + 'y' }), Object.assign(M(AXES.z), { name: 'M_' + nm + 'z' }));
          else list.push(Object.assign(M(AXES.z), { name: 'M_' + nm }));
          break;
        case 'fest': case 'kugel': list.push(Object.assign(F(AXES.x), { name: nm + '_x' }), Object.assign(F(AXES.y), { name: nm + '_y' }));
          if (dim === 3) list.push(Object.assign(F(AXES.z), { name: nm + '_z' })); break;
        case 'los': { let d; try { d = parseDir(s.dir && String(s.dir).trim() ? s.dir : '+y', false).v; } catch (e) { err(w + '.dir', e.message); return; }
          if (dim === 2 && Math.abs(d[2]) > 1e-9) { err(w + '.dir', 'in 2D in der x-y-Ebene'); return; }
          const ax = ['x', 'y', 'z'].find((a, j) => Math.abs(Math.abs(d[j]) - 1) < 1e-9);
          if (ax) d = AXES[ax];
          list.push(Object.assign(F(d), { name: ax ? nm + '_' + ax : nm })); break; }
        case 'eigen': { const toks = String(s.dir || '').split(/[\s,;]+/).filter(Boolean); if (!toks.length) { err(w + '.dir', 'z. B. Fx Fy Mz'); return; }
          for (const t of toks) { const m = /^([FM])_?([xyz])$/i.exec(t); if (!m) { err(w + '.dir', 'unbekannt: ' + t); return; }
            const ax = m[2].toLowerCase(), isF = m[1].toUpperCase() === 'F';
            if (dim === 2 && (isF ? ax === 'z' : ax !== 'z')) { err(w + '.dir', t + ' gibt es in 2D nicht'); return; }
            list.push(isF ? Object.assign(F(AXES[ax]), { name: nm + '_' + ax }) : Object.assign(M(AXES[ax]), { name: 'M_' + nm + (dim === 3 ? ax : '') })); }
          break; }
        case 'gelenk': if (n.members.length !== 2) { err(w + '.node', 'Gelenk braucht genau zwei Bereiche am Knoten'); return; } hinges.push(n); break;
        default: err(w + '.type', 'Art?'); return;
      }
      list.forEach(u => { u.support = i; unknowns.push(u); });
    });
    if (errors.length) { result.fatal = 'Eingabe prüfen (rot markiert).'; return result; }
    result.pointLoads = pointLoads; result.lineLoads = lineLoads;

    // Gleichgewicht: Zeilen = Komponenten; je Zeile Koeffizienten der Unbekannten und rechte Seite pro Basis k
    const FR = dim === 2 ? [0, 1] : [0, 1, 2], MR = dim === 2 ? [2] : [0, 1, 2];
    // äussere Lasten eines Gebiets: Kraft und Moment bezüglich O pro Basis k
    const loadResultant = (inNode, inMember, O, k) => {
      let F = [0, 0, 0], M = [0, 0, 0];
      for (const pl of pointLoads) { const inside = pl.node ? inNode(pl.node) : inMember(pl.mem); if (!inside) continue; const v = pl.vals[k];
        if (pl.type === 'F') { F = add(F, v); M = add(M, cross(sub(pl.r, O), v)); } else M = add(M, v); }
      for (const ll of lineLoads) { if (!inMember(ll.mem)) continue; const q = ll.qs[k], I0 = P.integ(q), I1 = P.integ(P.mul(q, [0, 1]));
        const Q0 = P.ev(I0, ll.t2) - P.ev(I0, ll.t1), Q1 = P.ev(I1, ll.t2) - P.ev(I1, ll.t1);
        const f = mul(ll.u, Q0); F = add(F, f); M = add(M, add(cross(sub(ll.mem.A, O), f), mul(cross(ll.mem.e1, ll.u), Q1))); }
      return { F, M };
    };
    const rows = [], rhs = [];
    const all = () => true;
    for (const c of FR) { rows.push(unknowns.map(u => (u.kind === 'F' ? u.d[c] : 0))); rhs.push(basis.map((b, k) => loadResultant(all, all, [0, 0, 0], k).F[c])); }
    for (const c of MR) { rows.push(unknowns.map(u => (u.kind === 'F' ? cross(u.r, u.d)[c] : u.d[c]))); rhs.push(basis.map((b, k) => loadResultant(all, all, [0, 0, 0], k).M[c])); }
    for (const h of hinges) {
      const m1 = h.members[0], far = m1.a === h.name ? m1.b : m1.a;
      const side = sideNodes(m1, far); side.delete(h.name);
      const sideMembers = new Set(members.filter(q => (side.has(q.a) || q.a === h.name) && (side.has(q.b) || q.b === h.name) && (q === m1 || !(q.a === h.name || q.b === h.name))));
      const inNode = n => side.has(n), inMem = m => sideMembers.has(m);
      for (const c of MR) { rows.push(unknowns.map(u => (side.has(u.node) ? (u.kind === 'F' ? cross(sub(u.r, h.p), u.d)[c] : u.d[c]) : 0)));
        rhs.push(basis.map((b, k) => loadResultant(inNode, inMem, h.p, k).M[c])); }
    }
    const sol = solve(rows, rhs.map(r => r.map(x => -x)), unknowns.length, K);
    const nEq = rows.length, nU = unknowns.length;
    result.status = { unknowns: nU, equations: nEq, rank: sol.rank, hinges: hinges.length };
    if (sol.rank < nU) {
      result.status.kind = 'unbestimmt'; result.status.degree = nU - sol.rank;
      result.fatal = `Statisch unbestimmt: ${nU} Lagerunbekannte, aber nur ${sol.rank} unabhängige Gleichgewichtsbedingungen` + (sol.inconsistent ? ' (und zugleich beweglich)' : '') + '. Lager oder Gelenke anpassen.';
      return result;
    }
    if (sol.inconsistent) { result.status.kind = 'beweglich'; result.fatal = `Beweglich (Mechanismus): Mit ${nU} Lagerunbekannten ist das Gleichgewicht für diese Lasten nicht möglich. Fehlende Lager ergänzen.`; return result; }
    result.status.kind = sol.rank < nEq ? 'ausnahme' : 'bestimmt';
    unknowns.forEach((u, j) => { u.vals = sol.x[j].map(v => (Math.abs(v) < 1e-11 ? 0 : v)); });
    result.reactions = unknowns;

    // Schnittgrössen pro Bereich und Abschnitt
    for (const m of members) {
      const br = [0, m.len];
      pointLoads.forEach(pl => { if (pl.mem === m) br.push(pl.t); });
      lineLoads.forEach(ll => { if (ll.mem === m) br.push(ll.t1, ll.t2); });
      br.sort((a, b) => a - b);
      const cuts = br.filter((t, j) => j === 0 || t - br[j - 1] > 1e-9 * Math.max(1, m.len));
      m.ranges = [];
      for (let j = 0; j + 1 < cuts.length; j++) {
        const t0 = cuts[j], t1 = cuts[j + 1], tm = (t0 + t1) / 2;
        const R = [], M = [], parts = [];
        for (let k = 0; k < K; k++) {
          let r = zero3(), mm = zero3();
          const addF = (pos, F) => { // Kraft F in pos: Moment um P(s) = (pos − A) × F − s e1 × F
            const c0 = cross(sub(pos, m.A), F), c1 = cross(m.e1, F);
            for (let i = 0; i < 3; i++) { r[i] = P.add(r[i], [F[i]]); mm[i] = P.add(mm[i], [c0[i], -c1[i]]); } };
          const addM = Mv => { for (let i = 0; i < 3; i++) mm[i] = P.add(mm[i], [Mv[i]]); };
          for (const pl of pointLoads) {
            const inside = pl.node ? m.down.has(pl.node) : (pl.mem === m ? pl.t > tm : m.downMembers.has(pl.mem)); if (!inside) continue;
            if (k === 0) parts.push({ kind: pl.type, label: pl.label, at: pl.node || (pl.mem.a + '–' + pl.mem.b), load: pl });
            if (pl.type === 'F') addF(pl.r, pl.vals[k]); else addM(pl.vals[k]);
          }
          for (const u of unknowns) { if (!m.down.has(u.node)) continue; if (k === 0) parts.push({ kind: 'R', label: u.name, at: u.node, react: u });
            const v = mul(u.d, u.vals[k]); if (u.kind === 'F') addF(u.r, v); else addM(v); }
          for (const ll of lineLoads) {
            const q = ll.qs[k], I0 = P.integ(q), I1 = P.integ(P.mul(q, [0, 1]));
            if (ll.mem !== m) { if (!m.downMembers.has(ll.mem)) continue;
              const Q0 = P.ev(I0, ll.t2) - P.ev(I0, ll.t1), Q1 = P.ev(I1, ll.t2) - P.ev(I1, ll.t1);
              if (k === 0) parts.push({ kind: 'q', label: ll.label, at: ll.mem.a + '–' + ll.mem.b, line: ll });
              addF(ll.mem.A, mul(ll.u, Q0)); addM(mul(cross(ll.mem.e1, ll.u), Q1)); continue; }
            if (ll.t2 <= t0 + 1e-12) continue;
            if (k === 0) parts.push({ kind: 'q', label: ll.label, at: m.a + '–' + m.b, line: ll, partial: ll.t1 < tm });
            if (ll.t1 >= t1 - 1e-12) { const Q0 = P.ev(I0, ll.t2) - P.ev(I0, ll.t1), Q1 = P.ev(I1, ll.t2) - P.ev(I1, ll.t1); addF(m.A, mul(ll.u, Q0)); addM(mul(cross(m.e1, ll.u), Q1)); continue; }
            // Teil der Streckenlast von s bis t2
            const Q0 = P.sub([P.ev(I0, ll.t2)], I0), Q1 = P.sub([P.ev(I1, ll.t2)], I1);
            const mom = P.sub(Q1, P.mul([0, 1], Q0)), eu = cross(m.e1, ll.u);
            for (let i = 0; i < 3; i++) { r[i] = P.add(r[i], P.scale(Q0, ll.u[i])); mm[i] = P.add(mm[i], P.scale(mom, eu[i])); }
          }
          R.push(r.map(p => P.clean(p))); M.push(mm.map(p => P.clean(p)));
        }
        const proj = (v, e) => P.clean(P.add(P.add(P.scale(v[0], e[0]), P.scale(v[1], e[1])), P.scale(v[2], e[2])));
        const loc = R.map((r, k) => [proj(r, m.e1), proj(r, m.e2), proj(r, m.e3), proj(M[k], m.e1), proj(M[k], m.e2), proj(M[k], m.e3)]);
        m.ranges.push({ t0, t1, R, M, loc, parts });
      }
    }
    return result;
  }

  // Gauss mit Spaltenpivot; A: m × n, B: m × K → { x: n × K, rank, inconsistent }
  function solve(A, B, n, K) {
    const m = A.length; const M = A.map((r, i) => [...r, ...B[i]]);
    const scale = Math.max(1e-12, ...A.flat().map(Math.abs));
    const tol = 1e-9 * scale; let row = 0; const piv = [];
    for (let c = 0; c < n && row < m; c++) {
      let best = row; for (let i = row + 1; i < m; i++) if (Math.abs(M[i][c]) > Math.abs(M[best][c])) best = i;
      if (Math.abs(M[best][c]) < tol) continue;
      [M[row], M[best]] = [M[best], M[row]];
      const p = M[row][c]; for (let j = c; j < n + K; j++) M[row][j] /= p;
      for (let i = 0; i < m; i++) if (i !== row && Math.abs(M[i][c]) > 0) { const f = M[i][c]; for (let j = c; j < n + K; j++) M[i][j] -= f * M[row][j]; }
      piv.push(c); row++;
    }
    const bscale = Math.max(1, ...B.flat().map(Math.abs));
    let inconsistent = false; for (let i = row; i < m; i++) for (let k = 0; k < K; k++) if (Math.abs(M[i][n + k]) > 1e-8 * bscale) inconsistent = true;
    const x = Array.from({ length: n }, () => new Array(K).fill(0));
    piv.forEach((c, i) => { for (let k = 0; k < K; k++) x[c][k] = M[i][n + k]; });
    return { x, rank: piv.length, inconsistent };
  }

  // ---------- Formatierung ----------
  const SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
  const sup = n => (n === 1 ? '' : String(n).split('').map(c => SUP[c]).join(''));
  const SUBD = '₀₁₂₃₄₅₆₇₈₉';
  const pretty = name => String(name).replace(/^([A-Za-z]+)_?(\d+)$/, (m, a, d) => a + d.split('').map(c => SUBD[+c]).join(''));
  // c ≈ p·√r / q ?
  function nice(c) {
    const a = Math.abs(c);
    for (const r of [1, 2, 3]) { const x = a / Math.sqrt(r);
      for (let q = 1; q <= 36; q++) { const p = Math.round(x * q); if (p > 0 && p <= 100000 && Math.abs(x * q - p) < 1e-7 * Math.max(1, x * q)) { const g = gcd(p, q); return { p: p / g, q: q / g, r, neg: c < 0 }; } } }
    return null;
  }
  function gcd(a, b) { while (b) [a, b] = [b, a % b]; return a; }
  const fmtDec = x => { const r = Number(Math.abs(x).toPrecision(4)); return String(r).replace(/e\+?(-?\d+)/, (m, e) => '·10' + sup(+e)); };
  // Koeffizient + Faktoren: liefert { sign, num, den } mit num ohne Vorzeichen
  function coefParts(c, factors, denFactors) {
    const n = nice(c), neg = c < 0;
    let num, den = '';
    if (n) { const rt = n.r > 1 ? '√' + n.r : ''; num = (n.p === 1 && (rt || factors) ? '' : String(n.p)) + rt; if (n.q > 1) den = String(n.q); }
    else num = fmtDec(c);
    num += factors; den += denFactors;
    if (!num) num = '1';
    if (den) { const multi = (n && n.q > 1 && denFactors) || /[^0-9]/.test(den) && den.length > 1 && /\d/.test(den); den = multi ? '(' + den + ')' : den; }
    return { neg, s: num + (den ? '/' + den : '') };
  }
  const Lpow = (L, e) => (e > 0 ? L + sup(e) : '');
  const Lden = (L, e) => (e < 0 ? L + sup(-e) : '');
  const Vpow = (v, j) => (j > 0 ? v + sup(j) : '');
  // Eine Lastgrösse: Polynom c[j] x^j mal Sym · L^(base − j)
  function fmtGroup(c, sym, base, L, v) {
    const js = []; c.forEach((x, j) => { if (Math.abs(x) > 1e-10) js.push(j); }); if (!js.length) return null;
    const S = pretty(sym);
    if (js.length === 1) { const j = js[0], e = base - j; const t = coefParts(c[j], S + Lpow(L, e) + Vpow(v, j), Lden(L, e)); return t; }
    // Potenzform a·(rL − x)^n
    const n = js[js.length - 1];
    if (js[0] === 0 && n >= 1) {
      const a = c[n], r = -(c[n - 1] || 0) / (n * a);
      let ok = Math.abs(r) > 1e-12; for (let j = 0; j <= n && ok; j++) { const ex = a * binom(n, j) * Math.pow(-r, n - j); if (Math.abs((c[j] || 0) - ex) > 1e-9 * Math.max(1, Math.abs(ex))) ok = false; }
      const rn = ok ? nice(r) : null;
      if (ok && rn && (n >= 2 || (r > 0 && rn.q === 1 && rn.r === 1))) {
        const rs = coefParts(Math.abs(r), L, '').s;
        const aa = r > 0 ? a * Math.pow(-1, n) : a;
        const inner = r > 0 ? '(' + rs + ' − ' + v + ')' : '(' + v + ' + ' + rs + ')';
        const e = base - n;
        return coefParts(aa, S + Lpow(L, e) + inner + sup(n), Lden(L, e));
      }
    }
    // ausmultipliziert: ein Glied pro Potenz der Laufvariable (wie im Übungsheft: −20aP + 7/3 P x)
    const terms = js.map(j => { const e = base - j; return coefParts(c[j], S + Lpow(L, e) + Vpow(v, j), Lden(L, e)); });
    let s = ''; terms.forEach((t, i) => { s += i ? (t.neg ? ' − ' : ' + ') + t.s : t.s; });
    return { neg: terms[0].neg, s };
  }
  function binom(n, k) { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; }
  function joinGroups(gs) { let s = ''; gs.filter(Boolean).forEach((g, i) => { s += i ? (g.neg ? ' − ' : ' + ') + g.s : (g.neg ? '−' : '') + g.s; }); return s || '0'; }
  // Polynom-Ergebnis (pro Basis k ein Polynom in t) als Text in der Laufvariable v (mit Versatz off)
  // isMoment: Kraft·Länge statt Kraft
  function fmtPoly(res, polys, isMoment, v, off) {
    const shifted = polys.map(p => P.clean(off ? P.shift(p, -off) : p, 1e-10));
    if (res.numeric) {
      const sum = shifted.reduce((a, b) => P.add(a, b), [0]);
      const ts = []; sum.forEach((c, j) => { if (Math.abs(c) > 1e-10) ts.push({ neg: c < 0, s: (j && Math.abs(Math.abs(c) - 1) < 1e-12 ? '' : fmtNum(Math.abs(c))) + Vpow(pretty(v), j) }); });
      return joinGroups(ts);
    }
    return joinGroups(res.basis.map((b, k) => fmtGroup(shifted[k], b.name, (isMoment ? 1 : 0) - KIND_EXP[b.kind], res.Lname, pretty(v))));
  }
  // Wert (pro Basis k eine Zahl); dimExp: 0 Kraft, 1 Moment
  function fmtVal(res, vals, isMoment) {
    if (res.numeric) { const s = vals.reduce((a, b) => a + b, 0); return Math.abs(s) < 1e-10 ? '0' : (s < 0 ? '−' : '') + fmtNum(Math.abs(s)); }
    return joinGroups(res.basis.map((b, k) => fmtGroup([vals[k]], b.name, (isMoment ? 1 : 0) - KIND_EXP[b.kind], res.Lname, '')));
  }
  // Länge in Einheiten von L (Bereichsgrenzen)
  function fmtLen(res, x) {
    if (Math.abs(x) < 1e-12) return '0';
    if (res.numeric) return (x < 0 ? '−' : '') + fmtNum(Math.abs(x));
    const t = coefParts(x, res.Lname, ''); return (t.neg ? '−' : '') + t.s;
  }
  function fmtNum(x) { const r = Math.round(x * 1e4) / 1e4; return String(r); }

  const api = { compute, evalPoly, parseVec, parseDir, P, fmtPoly, fmtVal, fmtLen, nice, pretty, KIND_EXP, vec: { add, sub, mul, dot, cross, norm, unit } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Beanspruchung = api;
})(typeof window !== 'undefined' ? window : this);
