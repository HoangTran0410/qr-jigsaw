import { ALIGN_TABLE } from './tables.js';

// Khuôn hoa văn cố định của chuẩn QR + mã BCH của format information.

/* ---------- step 3: template of fixed QR patterns ---------- */
export function buildTemplate(version, quiet, moduleSize) {
  const n = version * 4 + 17, M = n + 2 * quiet;
  const tpl = new Int8Array(M * M).fill(-1);
  const set = (r, c, v) => { if (r >= 0 && r < n && c >= 0 && c < n) tpl[(r + quiet) * M + (c + quiet)] = v; };

  for (let i = 0; i < M; i++) for (let j = 0; j < M; j++)
    if (i < quiet || j < quiet || i >= M - quiet || j >= M - quiet) tpl[i * M + j] = 0;

  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]])
    for (let dr = -1; dr < 8; dr++) for (let dc = -1; dc < 8; dc++) {
      const d = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
      set(r0 + dr, c0 + dc, (d === 0 || d === 1 || d === 3) ? 1 : 0);
    }

  for (let i = 8; i < n - 8; i++) { const v = i % 2 === 0 ? 1 : 0; set(6, i, v); set(i, 6, v); }

  const ac = ALIGN_TABLE[version] ? ALIGN_TABLE[version].split(" ").filter(Boolean).map(Number) : [];
  const last = ac[ac.length - 1];
  for (const a of ac) for (const b of ac) {
    if ((a === 6 && b === 6) || (a === 6 && b === last) || (a === last && b === 6)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const d = Math.max(Math.abs(dr), Math.abs(dc));
      set(a + dr, b + dc, (d === 0 || d === 2) ? 1 : 0);
    }
  }

  set(4 * version + 9, 8, 1);

  if (version >= 7) {
    let d = version << 12;
    for (let i = 17; i >= 12; i--) if ((d >>> i) & 1) d ^= 0x1F25 << (i - 12);
    const vi = ((version << 12) | (d & 0xFFF)) >>> 0;
    for (let i = 0; i < 18; i++) {
      const b = (vi >>> i) & 1;
      set(Math.floor(i / 3), n - 11 + (i % 3), b);
      set(n - 11 + (i % 3), Math.floor(i / 3), b);
    }
  }

  // expand to pixel resolution
  const W = M * moduleSize;
  const tplPix = new Uint8Array(W * W), mskPix = new Uint8Array(W * W);
  for (let r = 0; r < M; r++) for (let c = 0; c < M; c++) {
    const v = tpl[r * M + c]; if (v < 0) continue;
    for (let dy = 0; dy < moduleSize; dy++) {
      const row = (r * moduleSize + dy) * W + c * moduleSize;
      for (let dx = 0; dx < moduleSize; dx++) { tplPix[row + dx] = v; mskPix[row + dx] = 1; }
    }
  }
  let known = 0; for (let i = 0; i < mskPix.length; i++) known += mskPix[i];
  return { tplPix, mskPix, tplMod: tpl, M, n, W, moduleSize, knownRatio: known / mskPix.length };
}

/* ---------- step 8: format information readout ---------- */
export function formatCodeword(data5) {
  let d = data5 << 10;
  for (let i = 14; i >= 10; i--) if ((d >>> i) & 1) d ^= 0x537 << (i - 10);
  return (((data5 << 10) | (d & 0x3FF)) ^ 0x5412) & 0x7FFF;
}
const popcount15 = v => { let c = 0; while (v) { c += v & 1; v >>>= 1; } return c; };

export function readFormat(mods, M, quiet, n, known = null) {
  const at = (r, c) => mods[(r + quiet) * M + (c + quiet)];
  const kn = (r, c) => known ? known[(r + quiet) * M + (c + quiet)] : 1;
  const seqA = [];
  for (let i = 0; i <= 5; i++) seqA.push([8, i]);
  seqA.push([8, 7], [8, 8], [7, 8]);
  for (let i = 5; i >= 0; i--) seqA.push([i, 8]);
  const seqB = [];
  for (let i = 0; i <= 6; i++) seqB.push([n - 1 - i, 8]);
  for (let k = 0; k <= 7; k++) seqB.push([8, n - 8 + k]);
  // đọc mỗi bản sao thành giá trị 15 bit kèm mặt nạ các bit đã biết
  const readCopy = seq => {
    let val = 0, msk = 0;
    seq.forEach((p, k) => {
      const bit = 14 - k;
      if (kn(p[0], p[1])) { msk |= 1 << bit; val |= at(p[0], p[1]) << bit; }
    });
    return { val, msk };
  };
  const A = readCopy(seqA), B = readCopy(seqB);
  const knownBits = popcount15(A.msk) + popcount15(B.msk);
  const EC = { 1: "L", 0: "M", 3: "Q", 2: "H" };

  // biết đủ cả 30 ô: giữ nguyên đường cũ từng chữ một
  if (A.msk === 0x7FFF && B.msk === 0x7FFF) {
    const table = new Map();
    for (let d5 = 0; d5 < 32; d5++) table.set(formatCodeword(d5), d5);
    const a = A.val, b = B.val;
    const d5 = table.has(a) ? table.get(a) : (table.has(b) ? table.get(b) : null);
    const strict = table.has(a) && table.has(b) && a === b;
    const valid = table.has(a) || table.has(b);
    return {
      strict, valid, score: (strict ? 2 : 0) + (valid ? 1 : 0),
      matchA: table.has(a), matchB: table.has(b), equal: a === b,
      ec: d5 === null ? null : EC[(d5 >> 3) & 3],
      mask: d5 === null ? null : (d5 & 7),
      knownBits: 30, fmtDist: valid ? 0 : 15
    };
  }

  // thiếu ô: chấm cả 32 giá trị hợp lệ, chỉ tính trên bit đã biết
  let best = null, bestDist = Infinity, ties = 0;
  for (let d5 = 0; d5 < 32; d5++) {
    const cw = formatCodeword(d5);
    const dist = popcount15((cw ^ A.val) & A.msk) + popcount15((cw ^ B.val) & B.msk);
    if (dist < bestDist) { bestDist = dist; best = d5; ties = 1; }
    else if (dist === bestDist) ties++;
  }
  // còn quá ít bit thì nhiều giá trị hợp lệ cùng khớp; đoán bừa một cái sẽ cho mặt nạ
  // sai và làm hỏng toàn bộ dữ liệu, nên thà báo không đọc được
  const ambiguous = ties > 1;
  const usable = knownBits > 0 && bestDist === 0 && !ambiguous;
  return {
    strict: false, valid: usable, score: usable ? 1 : 0,
    matchA: false, matchB: false, equal: false,
    ec: usable ? EC[(best >> 3) & 3] : null,
    mask: usable ? (best & 7) : null,
    knownBits, fmtDist: knownBits === 0 ? 15 : bestDist, ambiguous
  };
}
