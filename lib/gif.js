/* Kleiner GIF89a-Encoder für animierte Exporte (ohne Abhängigkeiten).
 * Eine gemeinsame Palette (bis 255 Farben, nach Häufigkeit aus Musterbildern),
 * Index 255 = transparent: jedes Bild nach dem ersten enthält nur das veränderte Rechteck,
 * unveränderte Pixel darin sind transparent. Das hält Dateien mit wanderndem Schnitt klein.
 *
 *   const enc = GifEncoder(w, h);
 *   enc.palette([imageData1, imageData2, …]);   // Musterbilder für die Palette
 *   enc.add(imageData, delayMs);                // beliebig oft
 *   const bytes = enc.finish();                 // Uint8Array
 */
(function (root) {
  'use strict';
  function Bytes() {
    let buf = new Uint8Array(1 << 16), n = 0;
    const grow = k => { if (n + k > buf.length) { let m = buf.length * 2; while (m < n + k) m *= 2; const b = new Uint8Array(m); b.set(buf.subarray(0, n)); buf = b; } };
    return {
      byte(b) { grow(1); buf[n++] = b; },
      word(w) { grow(2); buf[n++] = w & 255; buf[n++] = (w >> 8) & 255; },
      str(s) { grow(s.length); for (let i = 0; i < s.length; i++) buf[n++] = s.charCodeAt(i); },
      arr(a, len) { grow(len); buf.set(a.subarray(0, len), n); n += len; },
      get size() { return n; },
      out() { return buf.slice(0, n); },
    };
  }

  // LZW mit minCodeSize 8; Wörterbuch über Generationsmarken statt Löschen
  const DICT = 4096 * 256;
  let dCode = null, dGen = null, gen = 0;
  function lzw(out, idx, len) {
    if (!dCode) { dCode = new Int16Array(DICT); dGen = new Uint16Array(DICT); }
    const CLEAR = 256, EOI = 257;
    let size = 9, next = 258, acc = 0, nb = 0;
    const blk = new Uint8Array(255); let bl = 0;
    const flushBlk = () => { if (bl) { out.byte(bl); out.arr(blk, bl); bl = 0; } };
    const emit = c => { acc |= c << nb; nb += size; while (nb >= 8) { blk[bl++] = acc & 255; if (bl === 255) flushBlk(); acc >>>= 8; nb -= 8; } };
    const reset = () => { gen++; if (gen === 65536) { dGen.fill(0); gen = 1; } size = 9; next = 258; };
    out.byte(8); reset(); emit(CLEAR);
    let pre = idx[0];
    for (let i = 1; i < len; i++) {
      const k = idx[i], key = (pre << 8) | k;
      if (dGen[key] === gen) { pre = dCode[key]; continue; }
      emit(pre);
      if (next < 4096) { dGen[key] = gen; dCode[key] = next++; if (next === (1 << size) + 1 && size < 12) size++; }
      else { emit(CLEAR); reset(); }
      pre = k;
    }
    emit(pre); emit(EOI);
    if (nb > 0) { blk[bl++] = acc & 255; if (bl === 255) flushBlk(); }
    flushBlk(); out.byte(0);
  }

  function GifEncoder(W, H) {
    const out = Bytes(), TR = 255;
    let pal = null, lut = null, prev = null, frames = 0, cur = new Uint8Array(W * H);
    const key = (d, i) => ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
    function palette(samples) {
      const cnt = new Float64Array(32768), sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768);
      for (const im of samples) { const d = im.data; for (let i = 0; i < d.length; i += 4) { const k = key(d, i); cnt[k]++; sr[k] += d[i]; sg[k] += d[i + 1]; sb[k] += d[i + 2]; } }
      const used = []; for (let k = 0; k < 32768; k++) if (cnt[k]) used.push(k);
      used.sort((a, b) => cnt[b] - cnt[a]);
      // häufigste Farben zuerst, aber ähnliche (Kantenglättung) nur, wenn noch Platz ist
      const P = [];
      const far = c => P.every(p => Math.abs(p[0] - c[0]) + Math.abs(p[1] - c[1]) + Math.abs(p[2] - c[2]) > 18);
      for (let pass = 0; pass < 2 && P.length < 255; pass++)
        for (const k of used) { if (P.length >= 255) break; const c = [sr[k] / cnt[k], sg[k] / cnt[k], sb[k] / cnt[k]].map(Math.round); if (P.some(p => p[0] === c[0] && p[1] === c[1] && p[2] === c[2])) continue; if (pass || far(c)) P.push(c); }
      if (!P.length) P.push([255, 255, 255]);
      pal = P; lut = new Int16Array(32768).fill(-1);
    }
    function near(k) {
      const r = ((k >> 10) << 3) + 4, g = (((k >> 5) & 31) << 3) + 4, b = ((k & 31) << 3) + 4;
      let best = 0, bd = 1e9;
      for (let j = 0; j < pal.length; j++) { const p = pal[j], dr = p[0] - r, dg = p[1] - g, db = p[2] - b, d = 2 * dr * dr + 4 * dg * dg + db * db; if (d < bd) { bd = d; best = j; } }
      return (lut[k] = best);
    }
    function header() {
      out.str('GIF89a'); out.word(W); out.word(H);
      out.byte(0xF7); out.byte(0); out.byte(0);                 // globale Palette mit 256 Einträgen
      for (let j = 0; j < 256; j++) { const p = pal[j] || [0, 0, 0]; out.byte(p[0]); out.byte(p[1]); out.byte(p[2]); }
      out.byte(0x21); out.byte(0xFF); out.byte(11); out.str('NETSCAPE2.0'); out.byte(3); out.byte(1); out.word(0); out.byte(0); // endlos
    }
    function add(im, delayMs) {
      if (!pal) palette([im]);
      if (!frames) header();
      const d = im.data, n = W * H;
      for (let p = 0, i = 0; p < n; p++, i += 4) { const k = key(d, i); const v = lut[k]; cur[p] = v >= 0 ? v : near(k); }
      // verändertes Rechteck gegenüber dem letzten Bild
      let x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1;
      if (prev) {
        x0 = W; y0 = H; x1 = -1; y1 = -1;
        for (let y = 0; y < H; y++) { const o = y * W; for (let x = 0; x < W; x++) if (cur[o + x] !== prev[o + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; } }
        if (x1 < 0) { x0 = y0 = x1 = y1 = 0; }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, idx = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) { const o = (y + y0) * W + x0; for (let x = 0; x < w; x++) { const c = cur[o + x]; idx[y * w + x] = prev && prev[o + x] === c ? TR : c; } }
      const cs = Math.max(2, Math.round(delayMs / 10));
      out.byte(0x21); out.byte(0xF9); out.byte(4); out.byte(prev ? (1 << 2) | 1 : (1 << 2)); out.word(cs); out.byte(TR); out.byte(0);
      out.byte(0x2C); out.word(x0); out.word(y0); out.word(w); out.word(h); out.byte(0);
      lzw(out, idx, w * h);
      if (!prev) prev = new Uint8Array(n);
      const t = prev; prev = cur; cur = t; frames++;
    }
    return { palette, add, finish() { out.byte(0x3B); return out.out(); }, get size() { return out.size; }, get frames() { return frames; } };
  }
  if (typeof module === 'object' && module.exports) module.exports = GifEncoder; else root.GifEncoder = GifEncoder;
})(typeof self !== 'undefined' ? self : this);
