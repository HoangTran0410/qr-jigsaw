import { CCI, MODE_BITS, ALNUM_SET, MASK_FN, GF_EXP, gfMul, rsFor } from './tables.js';
import { buildTemplate, formatCodeword } from './template.js';

// Bộ mã hoá QR: chọn chế độ, sinh Reed–Solomon, chọn mặt nạ, đặt module.

export function rsGenerator(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= gfMul(poly[j], GF_EXP[i]);
      next[j + 1] ^= poly[j];
    }
    poly = next;
  }
  return poly;
}
export function rsRemainder(data, deg) {
  const gen = rsGenerator(deg).reverse(), rem = new Uint8Array(deg);
  for (const b of data) {
    const factor = b ^ rem[0];
    rem.copyWithin(0, 1); rem[deg - 1] = 0;
    for (let i = 0; i < deg; i++) rem[i] ^= gfMul(gen[i + 1], factor);
  }
  return rem;
}

/* ---- mode + capacity ---- */

export function pickMode(text) {
  if (/^[0-9]*$/.test(text)) return "num";
  if ([...text].every(ch => ALNUM_SET.includes(ch))) return "alnum";
  return "byte";
}
export function utf8(text) { return [...new TextEncoder().encode(text)]; }
export function cciBits(mode, ver) { return CCI[mode][ver <= 9 ? 0 : ver <= 26 ? 1 : 2]; }
export function dataBitLength(mode, text) {
  if (mode === "num") { const n = text.length; return 10 * ((n / 3) | 0) + (n % 3 === 1 ? 4 : n % 3 === 2 ? 7 : 0); }
  if (mode === "alnum") { const n = text.length; return 11 * ((n / 2) | 0) + (n % 2 ? 6 : 0); }
  return utf8(text).length * 8;
}

/* ---- bit writer ---- */
export function makeBits() {
  const arr = [];
  return {
    arr,
    push(val, len) { for (let i = len - 1; i >= 0; i--) arr.push((val >> i) & 1); },
    get length() { return arr.length; }
  };
}

export function encodeData(text, mode, ver, ec) {
  const p = rsFor(ec, ver), cap = p.dataCodewords * 8;
  const bs = makeBits();
  bs.push(MODE_BITS[mode], 4);
  if (mode === "byte") {
    const bytes = utf8(text);
    bs.push(bytes.length, cciBits(mode, ver));
    for (const b of bytes) bs.push(b, 8);
  } else if (mode === "num") {
    bs.push(text.length, cciBits(mode, ver));
    for (let i = 0; i < text.length; i += 3) {
      const chunk = text.substr(i, 3);
      bs.push(parseInt(chunk, 10), chunk.length * 3 + 1);
    }
  } else {
    bs.push(text.length, cciBits(mode, ver));
    for (let i = 0; i < text.length; i += 2) {
      if (i + 1 < text.length) bs.push(ALNUM_SET.indexOf(text[i]) * 45 + ALNUM_SET.indexOf(text[i + 1]), 11);
      else bs.push(ALNUM_SET.indexOf(text[i]), 6);
    }
  }
  if (bs.length > cap) return null;
  for (let i = 0; i < 4 && bs.length < cap; i++) bs.arr.push(0);
  while (bs.length % 8) bs.arr.push(0);
  const cw = [];
  for (let i = 0; i < bs.arr.length; i += 8) {
    let v = 0; for (let k = 0; k < 8; k++) v = (v << 1) | bs.arr[i + k];
    cw.push(v);
  }
  const pads = [0xEC, 0x11];
  for (let i = 0; cw.length < p.dataCodewords; i++) cw.push(pads[i % 2]);

  // split into blocks, compute ECC, interleave
  const blocks = [], eccs = [];
  let pos = 0;
  for (let i = 0; i < p.b1; i++) { blocks.push(cw.slice(pos, pos + p.d1)); pos += p.d1; }
  for (let i = 0; i < p.b2; i++) { blocks.push(cw.slice(pos, pos + p.d2)); pos += p.d2; }
  for (const b of blocks) eccs.push(rsRemainder(b, p.ecPerBlock));
  const out = [];
  const maxD = Math.max(p.d1, p.d2);
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < p.ecPerBlock; i++) for (const e of eccs) out.push(e[i]);
  return out;
}

/* ---- masking ---- */

export function penalty(g, n) {
  const at = (r, c) => g[r * n + c];
  let score = 0;
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < n; i++) {
      let run = 1, prev = k ? at(0, i) : at(i, 0);
      const hist = [];
      for (let j = 1; j < n; j++) {
        const v = k ? at(j, i) : at(i, j);
        if (v === prev) run++;
        else { if (run >= 5) score += 3 + run - 5; hist.push(run); run = 1; prev = v; }
      }
      if (run >= 5) score += 3 + run - 5;
      hist.push(run);
      // rule 3: 1:1:3:1:1 with 4 light modules on one side
      const line = [];
      for (let j = 0; j < n; j++) line.push(k ? at(j, i) : at(i, j));
      const s = line.join("");
      const pat1 = "10111010000", pat2 = "00001011101";
      let idx = -1;
      while ((idx = s.indexOf(pat1, idx + 1)) >= 0) score += 40;
      idx = -1;
      while ((idx = s.indexOf(pat2, idx + 1)) >= 0) score += 40;
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) {
    const v = at(i, j);
    if (v === at(i, j + 1) && v === at(i + 1, j) && v === at(i + 1, j + 1)) score += 3;
  }
  let dark = 0; for (let i = 0; i < n * n; i++) dark += g[i];
  const pct = dark * 100 / (n * n);
  score += 10 * Math.floor(Math.abs(pct - 50) / 5);
  return score;
}

/* ---- main ---- */
export function makeQR(text, { ec = "M", version = 0, mask = -1, quiet = 4 } = {}) {
  const mode = pickMode(text);
  let ver = version;
  if (!ver) {
    for (ver = 1; ver <= 40; ver++) {
      const cap = rsFor(ec, ver).dataCodewords * 8;
      if (4 + cciBits(mode, ver) + dataBitLength(mode, text) <= cap) break;
    }
    if (ver > 40) throw new Error("Nội dung quá dài cho QR (tối đa version 40).");
  }
  const codewords = encodeData(text, mode, ver, ec);
  if (!codewords) throw new Error(`Nội dung quá dài cho version ${ver} mức ${ec}. Hãy tăng version hoặc giảm mức sửa lỗi.`);

  const n = ver * 4 + 17;
  const tplInfo = buildTemplate(ver, 0, 1);           // module-level fixed patterns, no quiet zone
  const fixed = tplInfo.tplMod;                        // Int8Array n*n, -1 = free
  const reserved = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) reserved[i] = fixed[i] >= 0 ? 1 : 0;
  // reserve format-info cells
  const fmtCells = [];
  for (let i = 0; i <= 5; i++) fmtCells.push([8, i]);
  fmtCells.push([8, 7], [8, 8], [7, 8]);
  for (let i = 9; i <= 14; i++) fmtCells.push([14 - i, 8]);
  for (let i = 0; i <= 6; i++) fmtCells.push([n - 1 - i, 8]);
  for (let k = 0; k <= 7; k++) fmtCells.push([8, n - 8 + k]);
  for (const [r, c] of fmtCells) reserved[r * n + c] = 1;

  const grid = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) if (fixed[i] > 0) grid[i] = 1;

  // zig-zag data placement
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  const getBit = k => k < totalBits ? (codewords[k >> 3] >> (7 - (k & 7))) & 1 : 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      for (let k = 0; k < 2; k++) {
        const c = right - k;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? n - 1 - vert : vert;
        if (reserved[r * n + c]) continue;
        if (bitIdx < totalBits) grid[r * n + c] = getBit(bitIdx);
        bitIdx++;
      }
    }
  }

  // choose mask
  let bestMask = mask, bestScore = Infinity, bestGrid = null;
  const masks = mask >= 0 ? [mask] : [0, 1, 2, 3, 4, 5, 6, 7];
  for (const m of masks) {
    const g = Uint8Array.from(grid);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
      if (!reserved[r * n + c] && MASK_FN[m](r, c)) g[r * n + c] ^= 1;
    applyFormat(g, n, ec, m, fmtCells);
    const s = penalty(g, n);
    if (s < bestScore) { bestScore = s; bestMask = m; bestGrid = g; }
  }

  // wrap with quiet zone
  const M = n + 2 * quiet;
  const mods = new Uint8Array(M * M);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
    mods[(r + quiet) * M + (c + quiet)] = bestGrid[r * n + c];
  return { mods, M, n, version: ver, ec, mask: bestMask, quiet, mode };
}

export function applyFormat(g, n, ec, mask, fmtCells) {
  const ECBITS = { L: 1, M: 0, Q: 3, H: 2 };
  const data5 = (ECBITS[ec] << 3) | mask;
  const cw = formatCodeword(data5);
  const bit = i => (cw >> i) & 1;
  const put = (r, c, v) => { g[r * n + c] = v; };
  const seqA = [];
  for (let i = 0; i <= 5; i++) seqA.push([8, i]);
  seqA.push([8, 7], [8, 8], [7, 8]);
  for (let i = 5; i >= 0; i--) seqA.push([i, 8]);
  seqA.forEach((p, k) => put(p[0], p[1], bit(14 - k)));
  for (let i = 0; i <= 6; i++) put(n - 1 - i, 8, bit(14 - i));
  for (let k = 0; k <= 7; k++) put(8, n - 8 + k, bit(7 - k));
  put(n - 8, 8, 1);   // dark module
}
