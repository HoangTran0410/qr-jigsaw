import { ALNUM_SET, MASK_FN, GF_EXP, GF_LOG, gfMul, rsFor } from './tables.js';
import { buildTemplate, readFormat } from './template.js';

// Bộ giải mã QR có sửa lỗi Reed–Solomon (Berlekamp–Massey + Chien + Forney).

export const gfInv = x => GF_EXP[255 - GF_LOG[x]];
export const gfDiv = (a, b) => b === 0 ? 0 : (a === 0 ? 0 : GF_EXP[(GF_LOG[a] + 255 - GF_LOG[b]) % 255]);
export function gfPow(x, p) { const e = (((GF_LOG[x] * p) % 255) + 255) % 255; return GF_EXP[e]; }
export function polyScale(p, x) { return p.map(v => gfMul(v, x)); }
export function polyAdd(p, q) {
  const r = new Array(Math.max(p.length, q.length)).fill(0);
  for (let i = 0; i < p.length; i++) r[i + r.length - p.length] = p[i];
  for (let i = 0; i < q.length; i++) r[i + r.length - q.length] ^= q[i];
  return r;
}
export function polyMul(p, q) {
  const r = new Array(p.length + q.length - 1).fill(0);
  for (let j = 0; j < q.length; j++) for (let i = 0; i < p.length; i++) r[i + j] ^= gfMul(p[i], q[j]);
  return r;
}
export function polyEval(p, x) { let y = p[0]; for (let i = 1; i < p.length; i++) y = gfMul(y, x) ^ p[i]; return y; }

export function rsSyndromes(msg, nsym) {
  const s = [0];
  for (let i = 0; i < nsym; i++) s.push(polyEval(msg, gfPow(2, i)));
  return s;
}
export function rsErrorLocator(synd, nsym, eraseCount = 0) {
  let errLoc = [1], oldLoc = [1];
  const shift = synd.length > nsym ? synd.length - nsym : 0;
  for (let i = 0; i < nsym - eraseCount; i++) {
    const K = i + shift;
    let delta = synd[K];
    for (let j = 1; j < errLoc.length; j++) delta ^= gfMul(errLoc[errLoc.length - 1 - j], synd[K - j]);
    oldLoc = oldLoc.concat([0]);
    if (delta !== 0) {
      if (oldLoc.length > errLoc.length) {
        const newLoc = polyScale(oldLoc, delta);
        oldLoc = polyScale(errLoc, gfInv(delta));
        errLoc = newLoc;
      }
      errLoc = polyAdd(errLoc, polyScale(oldLoc, delta));
    }
  }
  while (errLoc.length && errLoc[0] === 0) errLoc.shift();
  return errLoc;
}
export function rsErrorPositions(errLoc, nmess) {
  const errs = errLoc.length - 1, pos = [];
  for (let i = 0; i < nmess; i++) if (polyEval(errLoc, gfPow(2, i)) === 0) pos.push(nmess - 1 - i);
  return pos.length === errs ? pos : null;
}
export function rsCorrect(msgIn, synd, errPos) {
  const msg = Array.from(msgIn);
  const coefPos = errPos.map(p => msg.length - 1 - p);
  let errLoc = [1];
  for (const i of coefPos) errLoc = polyMul(errLoc, polyAdd([1], [gfPow(2, i), 0]));
  const sr = synd.slice().reverse();
  let rem = polyMul(sr, errLoc);
  rem = rem.slice(rem.length - errLoc.length);
  const errEval = rem.slice().reverse();
  const X = coefPos.map(cp => gfPow(2, -(255 - cp)));
  const E = new Array(msg.length).fill(0);
  for (let i = 0; i < X.length; i++) {
    const Xinv = gfInv(X[i]);
    let prime = 1;
    for (let j = 0; j < X.length; j++) if (j !== i) prime = gfMul(prime, 1 ^ gfMul(Xinv, X[j]));
    if (prime === 0) return null;
    let y = polyEval(errEval.slice().reverse(), Xinv);
    y = gfMul(gfPow(X[i], 1), y);
    E[errPos[i]] = gfDiv(y, prime);
  }
  return polyAdd(msg, E);
}
/** syndrome đã khử phần do các ô bị xoá gây ra, để Berlekamp–Massey chỉ còn phải tìm lỗi thật */
export function rsForneySyndromes(synd, erasePos, nmess) {
  const fsynd = synd.slice(1);
  for (const p of erasePos) {
    const x = gfPow(2, nmess - 1 - p);
    for (let j = 0; j < fsynd.length - 1; j++) fsynd[j] = gfMul(fsynd[j], x) ^ fsynd[j + 1];
  }
  return fsynd;
}
export function rsDecodeBlock(block, nsym, erasePos = []) {
  if (erasePos.length > nsym) return null;
  const work = Array.from(block);
  for (const p of erasePos) work[p] = 0;      // giá trị không quan trọng, vị trí mới quan trọng
  const synd = rsSyndromes(work, nsym);
  if (synd.every(v => v === 0)) return { data: work, errors: 0, erasures: 0 };

  let pos = erasePos.slice();
  if (erasePos.length < nsym) {
    const fsynd = rsForneySyndromes(synd, erasePos, work.length);
    const errLoc = rsErrorLocator(fsynd, nsym, erasePos.length);
    const nerr = errLoc.length - 1;
    if (2 * nerr + erasePos.length > nsym) return null;
    if (nerr > 0) {
      const ep = rsErrorPositions(errLoc.slice().reverse(), work.length);
      if (!ep) return null;
      pos = pos.concat(ep);
    }
  }
  if (!pos.length) return null;
  if (new Set(pos).size !== pos.length) return null;   // lỗi trùng vị trí xoá thì đa thức định vị hỏng
  const fixed = rsCorrect(work, synd, pos);
  if (!fixed) return null;
  if (!rsSyndromes(fixed, nsym).every(v => v === 0)) return null;
  return { data: fixed, errors: pos.length - erasePos.length, erasures: erasePos.length };
}

/* ---------- đọc bit stream ---------- */
export function readSegments(bytes, version) {
  let bit = 0;
  const total = bytes.length * 8;
  const take = k => { let v = 0; for (let i = 0; i < k; i++) { if (bit >= total) throw new Error("hết bit"); v = (v << 1) | ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1); bit++; } return v; };
  const out = []; const raw = [];
  let ecl = null;
  while (total - bit >= 4) {
    const mode = take(4);
    if (mode === 0) break;
    if (mode === 7) { // ECI
      const b0 = take(8);
      if ((b0 & 0x80) === 0) ecl = b0;
      else if ((b0 & 0xC0) === 0x80) ecl = ((b0 & 0x3F) << 8) | take(8);
      else ecl = ((b0 & 0x1F) << 16) | take(16);
      continue;
    }
    const idx = version <= 9 ? 0 : version <= 26 ? 1 : 2;
    if (mode === 1) {
      const n = take([10, 12, 14][idx]);
      let s = "";
      for (let i = 0; i + 3 <= n; i += 3) s += String(take(10)).padStart(3, "0");
      const r = n % 3;
      if (r === 1) s += String(take(4));
      else if (r === 2) s += String(take(7)).padStart(2, "0");
      out.push(s);
    } else if (mode === 2) {
      const n = take([9, 11, 13][idx]);
      let s = "";
      for (let i = 0; i + 2 <= n; i += 2) { const v = take(11); s += ALNUM_SET[(v / 45) | 0] + ALNUM_SET[v % 45]; }
      if (n % 2) s += ALNUM_SET[take(6)];
      out.push(s);
    } else if (mode === 4) {
      const n = take([8, 16, 16][idx]);
      const buf = new Uint8Array(n);
      for (let i = 0; i < n; i++) buf[i] = take(8);
      raw.push(buf);
      out.push(null);
      out[out.length - 1] = { bytes: buf };
    } else if (mode === 8) {
      const n = take([8, 10, 12][idx]);
      for (let i = 0; i < n; i++) take(13);
      out.push("\uFFFD".repeat(n));
    } else throw new Error("chế độ không hỗ trợ: " + mode);
  }
  let text = "";
  for (const seg of out) {
    if (typeof seg === "string") text += seg;
    else {
      const dec = new TextDecoder(ecl === 3 ? "iso-8859-1" : "utf-8", { fatal: false });
      text += dec.decode(seg.bytes);
    }
  }
  return text;
}

/* ---------- giải mã một ma trận ---------- */
export function decodeQR(mods, M, quiet, known = null) {
  const n = M - 2 * quiet;
  if ((n - 17) % 4 !== 0) throw new Error("kích thước không hợp lệ");
  const version = (n - 17) / 4;
  if (version < 1 || version > 40) throw new Error("version ngoài phạm vi");

  const g = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) g[r * n + c] = mods[(r + quiet) * M + (c + quiet)];

  const gKnown = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
    gKnown[r * n + c] = known ? known[(r + quiet) * M + (c + quiet)] : 1;

  const fmt = readFormat(mods, M, quiet, n, known);
  if (fmt.ec === null) throw new Error("không đọc được format info");
  const mask = fmt.mask, ec = fmt.ec;

  const fixed = buildTemplate(version, 0, 1).tplMod;
  const reserved = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) reserved[i] = fixed[i] >= 0 ? 1 : 0;
  const seqA = [];
  for (let i = 0; i <= 5; i++) seqA.push([8, i]);
  seqA.push([8, 7], [8, 8], [7, 8]);
  for (let i = 5; i >= 0; i--) seqA.push([i, 8]);
  for (const p of seqA) reserved[p[0] * n + p[1]] = 1;
  for (let i = 0; i <= 6; i++) reserved[(n - 1 - i) * n + 8] = 1;
  for (let k = 0; k <= 7; k++) reserved[8 * n + (n - 8 + k)] = 1;

  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
    if (!reserved[r * n + c] && MASK_FN[mask](r, c)) g[r * n + c] ^= 1;

  const bits = [], bitKnown = [];
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) for (let k = 0; k < 2; k++) {
      const c = right - k, up = ((right + 1) & 2) === 0, r = up ? n - 1 - vert : vert;
      if (reserved[r * n + c]) continue;
      bits.push(g[r * n + c]);
      bitKnown.push(gKnown[r * n + c]);
    }
  }
  const stream = [], streamKnown = [];
  for (let i = 0; i + 7 < bits.length; i += 8) {
    let v = 0, k = 1;
    for (let b = 0; b < 8; b++) { v = (v << 1) | bits[i + b]; if (!bitKnown[i + b]) k = 0; }
    stream.push(v); streamKnown.push(k);
  }

  const p = rsFor(ec, version);
  const lens = [];
  for (let i = 0; i < p.b1; i++) lens.push(p.d1);
  for (let i = 0; i < p.b2; i++) lens.push(p.d2);
  const dataBlocks = lens.map(l => new Array(l));
  const dataKnown = lens.map(l => new Array(l));
  let pos = 0;
  const maxD = Math.max(p.d1, p.d2 || 0);
  for (let i = 0; i < maxD; i++) for (let b = 0; b < lens.length; b++)
    if (i < lens[b]) { dataBlocks[b][i] = stream[pos]; dataKnown[b][i] = streamKnown[pos]; pos++; }
  const ecBlocks = lens.map(() => new Array(p.ecPerBlock));
  const ecKnown = lens.map(() => new Array(p.ecPerBlock));
  for (let i = 0; i < p.ecPerBlock; i++) for (let b = 0; b < lens.length; b++) {
    ecBlocks[b][i] = stream[pos]; ecKnown[b][i] = streamKnown[pos]; pos++;
  }

  let errors = 0, erasures = 0, margin = Infinity;
  const blocks = [];
  const dataOut = [];
  for (let b = 0; b < lens.length; b++) {
    const full = dataBlocks[b].concat(ecBlocks[b]);
    const fullK = dataKnown[b].concat(ecKnown[b]);
    if (full.some(v => v === undefined)) throw new Error("thiếu dữ liệu");
    const erasePos = [];
    for (let i = 0; i < fullK.length; i++) if (!fullK[i]) erasePos.push(i);
    const r = rsDecodeBlock(full, p.ecPerBlock, erasePos);
    if (!r) throw new Error(`khối ${b + 1} vượt khả năng sửa lỗi`);
    errors += r.errors;
    erasures += r.erasures;
    const m = p.ecPerBlock - 2 * r.errors - r.erasures;
    if (m < margin) margin = m;
    blocks.push({ nsym: p.ecPerBlock, errors: r.errors, erasures: r.erasures });
    dataOut.push(...r.data.slice(0, lens[b]));
  }
  const text = readSegments(Uint8Array.from(dataOut), version);
  return { text, errors, erasures, margin, blocks, version, ec, mask, formatKnownBits: fmt.knownBits };
}
