/* ===== src/core/tables.js ===== */
// Bảng tra cứu và số học GF(256) dùng chung cho mã hoá, giải mã và ghép mảnh.

const ALIGN_TABLE = ["", "",
  "6 18", "6 22", "6 26", "6 30", "6 34",
  "6 22 38", "6 24 42", "6 26 46", "6 28 50", "6 30 54", "6 32 58", "6 34 62",
  "6 26 46 66", "6 26 48 70", "6 26 50 74", "6 30 54 78", "6 30 56 82", "6 30 58 86", "6 34 62 90",
  "6 28 50 72 94", "6 26 50 74 98", "6 30 54 78 102", "6 28 54 80 106", "6 32 58 84 110", "6 30 58 86 114", "6 34 62 90 118",
  "6 26 50 74 98 122", "6 30 54 78 102 126", "6 26 52 78 104 130", "6 30 56 82 108 134", "6 34 60 86 112 138", "6 30 58 86 114 142", "6 34 62 90 118 146",
  "6 30 54 78 102 126 150", "6 24 50 76 102 128 154", "6 28 54 80 106 132 158", "6 32 58 84 110 136 162", "6 26 54 82 110 138 166", "6 30 58 86 114 142 170"
];

const TRANSFORM_NAMES = ["gốc", "xoay 90°", "xoay 180°", "xoay 270°",
  "lật + 0°", "lật + 90°", "lật + 180°", "lật + 270°"];

const RS_PARAMS = {
  L: "7,1,19,0,0 10,1,34,0,0 15,1,55,0,0 20,1,80,0,0 26,1,108,0,0 18,2,68,0,0 20,2,78,0,0 24,2,97,0,0 30,2,116,0,0 18,2,68,2,69 20,4,81,0,0 24,2,92,2,93 26,4,107,0,0 30,3,115,1,116 22,5,87,1,88 24,5,98,1,99 28,1,107,5,108 30,5,120,1,121 28,3,113,4,114 28,3,107,5,108 28,4,116,4,117 28,2,111,7,112 30,4,121,5,122 30,6,117,4,118 26,8,106,4,107 28,10,114,2,115 30,8,122,4,123 30,3,117,10,118 30,7,116,7,117 30,5,115,10,116 30,13,115,3,116 30,17,115,0,0 30,17,115,1,116 30,13,115,6,116 30,12,121,7,122 30,6,121,14,122 30,17,122,4,123 30,4,122,18,123 30,20,117,4,118 30,19,118,6,119",
  M: "10,1,16,0,0 16,1,28,0,0 26,1,44,0,0 18,2,32,0,0 24,2,43,0,0 16,4,27,0,0 18,4,31,0,0 22,2,38,2,39 22,3,36,2,37 26,4,43,1,44 30,1,50,4,51 22,6,36,2,37 22,8,37,1,38 24,4,40,5,41 24,5,41,5,42 28,7,45,3,46 28,10,46,1,47 26,9,43,4,44 26,3,44,11,45 26,3,41,13,42 26,17,42,0,0 28,17,46,0,0 28,4,47,14,48 28,6,45,14,46 28,8,47,13,48 28,19,46,4,47 28,22,45,3,46 28,3,45,23,46 28,21,45,7,46 28,19,47,10,48 28,2,46,29,47 28,10,46,23,47 28,14,46,21,47 28,14,46,23,47 28,12,47,26,48 28,6,47,34,48 28,29,46,14,47 28,13,46,32,47 28,40,47,7,48 28,18,47,31,48",
  Q: "13,1,13,0,0 22,1,22,0,0 18,2,17,0,0 26,2,24,0,0 18,2,15,2,16 24,4,19,0,0 18,2,14,4,15 22,4,18,2,19 20,4,16,4,17 24,6,19,2,20 28,4,22,4,23 26,4,20,6,21 24,8,20,4,21 20,11,16,5,17 30,5,24,7,25 24,15,19,2,20 28,1,22,15,23 28,17,22,1,23 26,17,21,4,22 30,15,24,5,25 28,17,22,6,23 30,7,24,16,25 30,11,24,14,25 30,11,24,16,25 30,7,24,22,25 28,28,22,6,23 30,8,23,26,24 30,4,24,31,25 30,1,23,37,24 30,15,24,25,25 30,42,24,1,25 30,10,24,35,25 30,29,24,19,25 30,44,24,7,25 30,39,24,14,25 30,46,24,10,25 30,49,24,10,25 30,48,24,14,25 30,43,24,22,25 30,34,24,34,25",
  H: "17,1,9,0,0 28,1,16,0,0 22,2,13,0,0 16,4,9,0,0 22,2,11,2,12 28,4,15,0,0 26,4,13,1,14 26,4,14,2,15 24,4,12,4,13 28,6,15,2,16 24,3,12,8,13 28,7,14,4,15 22,12,11,4,12 24,11,12,5,13 24,11,12,7,13 30,3,15,13,16 28,2,14,17,15 28,2,14,19,15 26,9,13,16,14 28,15,15,10,16 30,19,16,6,17 24,34,13,0,0 30,16,15,14,16 30,30,16,2,17 30,22,15,13,16 30,33,16,4,17 30,12,15,28,16 30,11,15,31,16 30,19,15,26,16 30,23,15,25,16 30,23,15,28,16 30,19,15,35,16 30,11,15,46,16 30,59,16,1,17 30,22,15,41,16 30,2,15,64,16 30,24,15,46,16 30,42,15,32,16 30,10,15,67,16 30,20,15,61,16"
};

const CCI = { num: [10, 12, 14], alnum: [9, 11, 13], byte: [8, 16, 16] };
const MODE_BITS = { num: 1, alnum: 2, byte: 4 };
const ALNUM_SET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

/* ---- GF(256) ---- */
const GF_EXP = new Uint8Array(512), GF_LOG = new Uint8Array(256);
(function () {
  let x = 1;
  for (let i = 0; i < 255; i++) { GF_EXP[i] = x; GF_LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();
const gfMul = (a, b) => (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];

function rsFor(ec, ver) {
  const [e, b1, d1, b2, d2] = RS_PARAMS[ec].split(" ")[ver - 1].split(",").map(Number);
  return { ecPerBlock: e, b1, d1, b2, d2, dataCodewords: b1 * d1 + b2 * d2, blocks: b1 + b2 };
}

const MASK_FN = [
  (i, j) => (i + j) % 2 === 0,
  (i, j) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (((i / 2) | 0) + ((j / 3) | 0)) % 2 === 0,
  (i, j) => (i * j) % 2 + (i * j) % 3 === 0,
  (i, j) => ((i * j) % 2 + (i * j) % 3) % 2 === 0,
  (i, j) => ((i + j) % 2 + (i * j) % 3) % 2 === 0
];

/* ===== src/core/geometry.js ===== */
// Suy ra hình học ảnh gốc từ kích thước các mảnh, và các phép biến đổi dihedral.

/* ---------- small helpers ---------- */
function gcd(a, b) { while (b) { const t = a % b; a = b; b = t; } return a; }

function rot90cw(src, w, h) {
  const dst = new Uint8Array(w * h), nw = h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dst[x * nw + (h - 1 - y)] = src[y * w + x];
  return { bits: dst, w: h, h: w };
}

/** t: 0-3 = rotations; 4-7 = mirror-then-rotate */
function applyTransform(src, w, h, t) {
  let bits = src, bw = w, bh = h;
  if (t >= 4) {
    const m = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = src[y * w + (w - 1 - x)];
    bits = m;
  }
  for (let k = 0; k < (t % 4); k++) { const r = rot90cw(bits, bw, bh); bits = r.bits; bw = r.w; bh = r.h; }
  return { bits, w: bw, h: bh };
}

/* ---------- step 1: module size ---------- */
function detectModuleSize(tiles) {
  let g = 0;
  for (const t of tiles) {
    const push = (n) => { g = g ? gcd(g, n) : n; };
    for (let y = 0; y < t.h; y++) {
      let start = 0;
      for (let x = 1; x <= t.w; x++) {
        if (x === t.w || t.bits[y * t.w + x] !== t.bits[y * t.w + x - 1]) {
          if (start > 0 && x < t.w) push(x - start);   // skip clipped edge runs
          start = x;
        }
      }
    }
    for (let x = 0; x < t.w; x++) {
      let start = 0;
      for (let y = 1; y <= t.h; y++) {
        if (y === t.h || t.bits[y * t.w + x] !== t.bits[(y - 1) * t.w + x]) {
          if (start > 0 && y < t.h) push(y - start);
          start = y;
        }
      }
    }
    if (g === 1) return 1;
  }
  return g || 1;
}

/* ---------- step 2: geometry ---------- */
function detectGeometry(tiles, moduleSize, preferQuiet, opts = {}) {
  const { lossy = false, minCoverage = 0.5, maxCandidates = 24, version = 0, maxSkip = 0 } = opts;
  let area = 0, maxDim = 0;
  for (const t of tiles) { area += t.w * t.h; if (t.w > maxDim) maxDim = t.w; if (t.h > maxDim) maxDim = t.h; }
  const pref = (typeof preferQuiet === "number" && preferQuiet >= 0) ? preferQuiet : 4;

  if (!lossy) {
    const W = Math.round(Math.sqrt(area));
    if (W * W !== area) throw new Error(`Tổng diện tích ${area} px không tạo được ảnh vuông. Các mảnh có thể bị thiếu, thừa hoặc đã bị thay đổi kích thước.`);
    if (W % moduleSize !== 0) throw new Error(`Cạnh ảnh ${W} px không chia hết cho cỡ module ${moduleSize} px.`);
    const total = W / moduleSize;
    const options = [];
    for (let q = 0; q <= 8; q++) {
      const size = total - 2 * q;
      if (size >= 21 && (size - 17) % 4 === 0) {
        const v = (size - 17) / 4;
        if (v >= 1 && v <= 40 && (version === 0 || v === version))
          options.push({ version: v, quiet: q, size, W, total, coverage: 1 });
      }
    }
    if (!options.length) throw new Error(`Không có phiên bản QR nào khớp với ${total} module mỗi cạnh.`);
    options.sort((a, b) => Math.abs(a.quiet - pref) - Math.abs(b.quiet - pref));
    return { W, total, options };
  }

  // nới lỏng: không suy ngược cạnh ảnh từ diện tích nữa, mà liệt kê rồi thử dần
  // các mảnh sẽ bị bỏ qua không cần nhét vừa ảnh, nên nới trần diện tích
  // đúng bằng tổng diện tích của maxSkip mảnh lớn nhất
  const areasDesc = tiles.map(t => t.w * t.h).sort((a, b) => b - a);
  let skipSlack = 0;
  for (let i = 0; i < Math.min(maxSkip, areasDesc.length); i++) skipSlack += areasDesc[i];
  const options = [];
  for (let v = 1; v <= 40; v++) {
    if (version > 0 && v !== version) continue;
    const size = v * 4 + 17;
    for (let q = 0; q <= 8; q++) {
      const total = size + 2 * q, W = total * moduleSize;
      if (W < maxDim) continue;                    // có mảnh không nhét vừa
      if (area - skipSlack > W * W) continue;       // trừ phần mảnh thừa được phép bỏ, phần còn lại phải nhét vừa
      if (area < minCoverage * W * W) continue;    // thiếu quá nhiều thì có ghép cũng vô nghĩa
      // vì được phép bỏ tới maxSkip mảnh, diện tích thật sự nằm đâu đó trong khoảng
      // [area − skipSlack, area] — fit là khoảng cách tới cả khoảng đó, không phải tới
      // riêng điểm area, kẻo mảnh thừa thổi phồng diện tích rồi đẩy cỡ ảnh đúng xuống dưới
      const s = W * W;
      options.push({ version: v, quiet: q, size, W, total, coverage: area / s,
                     fit: s > area ? s - area : (s < area - skipSlack ? area - skipSlack - s : 0) });
    }
  }
  if (!options.length)
    throw new Error(`Không có cỡ ảnh QR nào chứa vừa ${area} px mảnh với cỡ module ${moduleSize} px.`);
  // khít nhất trước; đồng hạng thì cỡ nhỏ trước — cỡ quá nhỏ bị loại rất nhanh (mảnh
  // không nhét vừa), còn cỡ quá to thì search phải cày hàng triệu nhánh mới bác bỏ được
  options.sort((a, b) => (a.fit - b.fit) || (a.W - b.W)
    || (Math.abs(a.quiet - pref) - Math.abs(b.quiet - pref)));
  if (options.length > maxCandidates) options.length = maxCandidates;
  return { W: options[0].W, total: options[0].total, options };
}

/* ---------- step 4: candidate offsets ---------- */
function candidateOffsets(tiles, W, opts = {}) {
  const { lossy = false } = opts;
  const dims = [...new Set(tiles.flatMap(t => [t.w, t.h]))];
  const N = tiles.length, minDim = Math.min(...dims);
  const maxParts = Math.min(N, Math.floor(W / minDim));
  // reach[k][o] = cắt được đúng k đoạn (mỗi đoạn là một cạnh mảnh) để đi tới vị trí o
  const reach = [new Uint8Array(W + 1)];
  reach[0][0] = 1;
  for (let k = 1; k <= maxParts; k++) {
    const prev = reach[k - 1], cur = new Uint8Array(W + 1);
    for (let o = 0; o <= W; o++) if (prev[o]) for (const d of dims) if (o + d <= W) cur[o + d] = 1;
    reach.push(cur);
  }
  const ok = new Uint8Array(W + 1);
  if (lossy) {
    // thiếu hoặc thừa mảnh thì lưới không còn là tích số: chỉ đòi vị trí phải tới được
    for (let k = 0; k <= maxParts; k++) for (let o = 0; o <= W; o++) if (reach[k][o]) ok[o] = 1;
    ok[0] = 1;
  } else {
    // số cột phải là ước của số mảnh, và cả hai phía của đường cắt đều phải chia đủ đoạn
    for (let C = 1; C <= Math.min(N, maxParts); C++) {
      if (N % C !== 0) continue;
      for (let k = 0; k <= C; k++) {
        const a = reach[k], b = reach[C - k];
        if (!a || !b) continue;
        for (let o = 0; o <= W; o++) if (a[o] && b[W - o]) ok[o] = 1;
      }
    }
  }
  const offs = [];
  for (let o = 0; o < W; o++) if (ok[o]) offs.push(o);
  return offs.length ? offs : [0];
}

/* ---------- pha lưới module của một mảnh (ý mượn từ bản Python) ---------- */
function latticePhase(bits, w, h, m, axis) {
  if (m < 2) return -1;
  const counts = new Int32Array(m);
  let any = 0;
  if (axis === 1) {
    for (let x = 1; x < w; x++) {
      let diff = false;
      for (let y = 0; y < h; y++) if (bits[y * w + x] !== bits[y * w + x - 1]) { diff = true; break; }
      if (diff) { counts[x % m]++; any++; }
    }
  } else {
    for (let y = 1; y < h; y++) {
      let diff = false;
      for (let x = 0; x < w; x++) if (bits[y * w + x] !== bits[(y - 1) * w + x]) { diff = true; break; }
      if (diff) { counts[y % m]++; any++; }
    }
  }
  if (!any) return -1;
  let best = 0;
  for (let i = 1; i < m; i++) if (counts[i] > counts[best]) best = i;
  return best;
}

/* ===== src/core/template.js ===== */

// Khuôn hoa văn cố định của chuẩn QR + mã BCH của format information.

/* ---------- step 3: template of fixed QR patterns ---------- */
function buildTemplate(version, quiet, moduleSize) {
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
function formatCodeword(data5) {
  let d = data5 << 10;
  for (let i = 14; i >= 10; i--) if ((d >>> i) & 1) d ^= 0x537 << (i - 10);
  return (((data5 << 10) | (d & 0x3FF)) ^ 0x5412) & 0x7FFF;
}
const popcount15 = v => { let c = 0; while (v) { c += v & 1; v >>>= 1; } return c; };

function readFormat(mods, M, quiet, n, known = null) {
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

/* ===== src/core/encoder.js ===== */


// Bộ mã hoá QR: chọn chế độ, sinh Reed–Solomon, chọn mặt nạ, đặt module.

function rsGenerator(deg) {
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
function rsRemainder(data, deg) {
  const gen = rsGenerator(deg).reverse(), rem = new Uint8Array(deg);
  for (const b of data) {
    const factor = b ^ rem[0];
    rem.copyWithin(0, 1); rem[deg - 1] = 0;
    for (let i = 0; i < deg; i++) rem[i] ^= gfMul(gen[i + 1], factor);
  }
  return rem;
}

/* ---- mode + capacity ---- */

function pickMode(text) {
  if (/^[0-9]*$/.test(text)) return "num";
  if ([...text].every(ch => ALNUM_SET.includes(ch))) return "alnum";
  return "byte";
}
function utf8(text) { return [...new TextEncoder().encode(text)]; }
function cciBits(mode, ver) { return CCI[mode][ver <= 9 ? 0 : ver <= 26 ? 1 : 2]; }
function dataBitLength(mode, text) {
  if (mode === "num") { const n = text.length; return 10 * ((n / 3) | 0) + (n % 3 === 1 ? 4 : n % 3 === 2 ? 7 : 0); }
  if (mode === "alnum") { const n = text.length; return 11 * ((n / 2) | 0) + (n % 2 ? 6 : 0); }
  return utf8(text).length * 8;
}

/* ---- bit writer ---- */
function makeBits() {
  const arr = [];
  return {
    arr,
    push(val, len) { for (let i = len - 1; i >= 0; i--) arr.push((val >> i) & 1); },
    get length() { return arr.length; }
  };
}

function encodeData(text, mode, ver, ec) {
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

function penalty(g, n) {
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
function makeQR(text, { ec = "M", version = 0, mask = -1, quiet = 4 } = {}) {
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

function applyFormat(g, n, ec, mask, fmtCells) {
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

/* ===== src/core/decoder.js ===== */


// Bộ giải mã QR có sửa lỗi Reed–Solomon (Berlekamp–Massey + Chien + Forney).

const gfInv = x => GF_EXP[255 - GF_LOG[x]];
const gfDiv = (a, b) => b === 0 ? 0 : (a === 0 ? 0 : GF_EXP[(GF_LOG[a] + 255 - GF_LOG[b]) % 255]);
function gfPow(x, p) { const e = (((GF_LOG[x] * p) % 255) + 255) % 255; return GF_EXP[e]; }
function polyScale(p, x) { return p.map(v => gfMul(v, x)); }
function polyAdd(p, q) {
  const r = new Array(Math.max(p.length, q.length)).fill(0);
  for (let i = 0; i < p.length; i++) r[i + r.length - p.length] = p[i];
  for (let i = 0; i < q.length; i++) r[i + r.length - q.length] ^= q[i];
  return r;
}
function polyMul(p, q) {
  const r = new Array(p.length + q.length - 1).fill(0);
  for (let j = 0; j < q.length; j++) for (let i = 0; i < p.length; i++) r[i + j] ^= gfMul(p[i], q[j]);
  return r;
}
function polyEval(p, x) { let y = p[0]; for (let i = 1; i < p.length; i++) y = gfMul(y, x) ^ p[i]; return y; }

function rsSyndromes(msg, nsym) {
  const s = [0];
  for (let i = 0; i < nsym; i++) s.push(polyEval(msg, gfPow(2, i)));
  return s;
}
function rsErrorLocator(synd, nsym, eraseCount = 0) {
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
function rsErrorPositions(errLoc, nmess) {
  const errs = errLoc.length - 1, pos = [];
  for (let i = 0; i < nmess; i++) if (polyEval(errLoc, gfPow(2, i)) === 0) pos.push(nmess - 1 - i);
  return pos.length === errs ? pos : null;
}
function rsCorrect(msgIn, synd, errPos) {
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
function rsForneySyndromes(synd, erasePos, nmess) {
  const fsynd = synd.slice(1);
  for (const p of erasePos) {
    const x = gfPow(2, nmess - 1 - p);
    for (let j = 0; j < fsynd.length - 1; j++) fsynd[j] = gfMul(fsynd[j], x) ^ fsynd[j + 1];
  }
  return fsynd;
}
function rsDecodeBlock(block, nsym, erasePos = []) {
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
function readSegments(bytes, version) {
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
function decodeQR(mods, M, quiet, known = null) {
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

/* ===== src/core/solver.js ===== */



// Ghép mảnh: lọc ứng viên bằng khuôn QR + pha lưới, rồi tìm kiếm quay lui.

// Số ký hiệu dư tối thiểu còn lại thì mới dám dừng sớm ở chế độ chịu lỗi.
// Mỗi ký hiệu dư cho khoảng 2⁻⁸ khả năng phát hiện một bản ghép sai; 4 ký hiệu
// đưa rủi ro xuống ~2⁻³² , đủ an toàn cả khi duyệt hàng trăm nghìn tổ hợp.
const STOP_MARGIN = 4;

// Giữ lại nhiều nhất bấy nhiêu lời giải. Khi không tìm được bản ghép chắc chắn, số
// cách ghép hợp lệ có thể lên hàng chục nghìn — giữ hết vừa vô ích vừa gây tràn bộ nhớ.
const MAX_KEPT = 400;

// Xếp hạng lời giải: ít phải sửa nhất trước, rồi còn nhiều dư kiểm chứng nhất,
// rồi format info khớp nhất.
function rankSolutions(x, y) {
  return (x.errors - y.errors) || (y.margin - x.margin)
      || (y.format.score - x.format.score) || (x.format.fmtDist - y.format.fmtDist);
}

/* ---------- step 5: per-tile placement candidates ---------- */
function findCandidates(tiles, tpl, W, offsets, { allowMirror = true, tolerance = 0 } = {}) {
  const out = [];
  const boundary = new Set(offsets); boundary.add(W);
  // ảnh tích phân của mặt nạ khuôn: đếm số điểm "đã biết" trong một ô cửa sổ ở O(1)
  const ii = new Int32Array((W + 1) * (W + 1));
  for (let y = 0; y < W; y++) {
    let rowSum = 0;
    for (let x = 0; x < W; x++) {
      rowSum += tpl.mskPix[y * W + x];
      ii[(y + 1) * (W + 1) + x + 1] = ii[y * (W + 1) + x + 1] + rowSum;
    }
  }
  const knownIn = (x, y, w, h) =>
    ii[(y + h) * (W + 1) + x + w] - ii[y * (W + 1) + x + w] - ii[(y + h) * (W + 1) + x] + ii[y * (W + 1) + x];
  for (const tile of tiles) {
    const list = [];
    const tMax = allowMirror ? 8 : 4;
    // mảnh đối xứng: nhiều phép biến đổi cho ra cùng một ảnh — chỉ giữ một bản,
    // không thì mỗi cách ghép bị đếm trùng theo cấp số nhân giữa các mảnh và
    // trần maxSolutions bị nuốt sạch trước khi search tới được thế xếp đúng
    const variants = [];
    for (let t = 0; t < tMax; t++) {
      const v = applyTransform(tile.bits, tile.w, tile.h, t);
      let dup = false;
      for (const o of variants) {
        if (o.w !== v.w || o.h !== v.h) continue;
        let same = true;
        for (let i = 0; i < v.bits.length; i++) if (v.bits[i] !== o.bits[i]) { same = false; break; }
        if (same) { dup = true; break; }
      }
      if (!dup) variants.push({ t, w: v.w, h: v.h, bits: v.bits });
    }
    for (const v of variants) {
      const t = v.t;
      const allow = Math.floor(tolerance * v.w * v.h);
      const mSize = tpl.moduleSize;
      const phX = latticePhase(v.bits, v.w, v.h, mSize, 1);
      const phY = latticePhase(v.bits, v.w, v.h, mSize, 0);
      for (const y of offsets) {
        if (y + v.h > W || !boundary.has(y + v.h)) continue;
        if (phY >= 0 && phY !== ((mSize - (y % mSize)) % mSize)) continue;
        for (const x of offsets) {
          if (x + v.w > W || !boundary.has(x + v.w)) continue;
          if (phX >= 0 && phX !== ((mSize - (x % mSize)) % mSize)) continue;
          const known = knownIn(x, y, v.w, v.h);
          if (known === 0) { list.push({ t, x, y, w: v.w, h: v.h, bits: v.bits, bad: 0, seen: 0 }); continue; }
          let bad = 0, seen = 0, ok = true;
          for (let ty = 0; ty < v.h && ok; ty++) {
            const gRow = (y + ty) * W + x, tRow = ty * v.w;
            for (let tx = 0; tx < v.w; tx++) {
              const gi = gRow + tx;
              if (!tpl.mskPix[gi]) continue;
              seen++;
              if (tpl.tplPix[gi] !== v.bits[tRow + tx]) { if (++bad > allow) { ok = false; break; } }
            }
          }
          if (ok) list.push({ t, x, y, w: v.w, h: v.h, bits: v.bits, bad, seen });
        }
      }
    }
    out.push({ tile, list });
  }
  return out;
}

/* ---------- step 6: exact cover + module-uniformity search ---------- */
function search(cands, W, moduleSize, opts = {}) {
  const { maxSolutions = 2000, maxNodes = 20000000, timeoutMs = 20000, trace = null, traceCap = 6000,
          onSolution = null, onStage = null, maxSkip = 0, minCoverage = 0, tplMod = null, onTrace = null } = opts;
  const deadline = Date.now() + (timeoutMs > 0 ? timeoutMs : 1e9);
  const modsPerSide = W / moduleSize;
  const modVal = new Int8Array(modsPerSide * modsPerSide).fill(-1);
  const placed = new Array(cands.length).fill(null);
  const rects = [];
  const solutions = [];
  // giá trị canh cho ô "đã quyết định bỏ mảnh này"; để trong hàm để không đụng phạm vi gộp chung
  const SKIP = { skip: true };
  const tileArea = cands.map(c => c.tile.w * c.tile.h);
  const totalArea = tileArea.reduce((a, b) => a + b, 0);
  const needArea = minCoverage * W * W;
  let skipsUsed = 0, skippedArea = 0;
  let nodes = 0, exhausted = true, stop = false, backtracks = 0, timedOut = false;

  // onTrace phát mọi sự kiện cho phần visualize không gian lời giải — không dính trần
  // traceCap (trần đó chỉ dành cho bản ghi phát lại bàn ghép)
  const rec = ev => {
    if (onTrace) onTrace(ev);
    if (trace && trace.length < traceCap) trace.push(ev);
  };
  const overlaps = c => rects.some(r =>
    c.x < r.x + r.w && r.x < c.x + c.w && c.y < r.y + r.h && r.y < c.y + c.h);

  function commit(c) {
    const undo = [];
    for (let ty = 0; ty < c.h; ty++) {
      const my = ((c.y + ty) / moduleSize) | 0, tRow = ty * c.w;
      for (let tx = 0; tx < c.w; tx++) {
        const mi = my * modsPerSide + (((c.x + tx) / moduleSize) | 0);
        const v = c.bits[tRow + tx], cur = modVal[mi];
        if (cur === -1) { modVal[mi] = v; undo.push(mi); }
        else if (cur !== v) { for (const u of undo) modVal[u] = -1; return null; }
      }
    }
    return undo;
  }

  function recurse(depth) {
    if (stop || solutions.length >= maxSolutions) return;
    if (++nodes > maxNodes) { exhausted = false; stop = true; return; }
    if (nodes % 4096 === 0) {
      if (Date.now() > deadline) { exhausted = false; timedOut = true; stop = true; return; }
      if (onStage) onStage({ phase: "search", nodes, found: solutions.length });
    }
    // bỏ thêm mảnh nữa thì phần phủ được không còn đủ để giải mã
    if (totalArea - skippedArea < needArea) return;
    if (depth === cands.length) {
      const sol = [];
      for (let i = 0; i < cands.length; i++) {
        const c = placed[i];
        if (c === SKIP) continue;
        sol.push({ name: cands[i].tile.name, t: c.t, x: c.x, y: c.y, w: c.w, h: c.h });
      }
      solutions.push(sol);
      rec({ k: "sol", n: solutions.length });
      if (onSolution && onSolution(sol) === "stop") stop = true;
      return;
    }
    let pick = -1, best = Infinity, bestList = null;
    for (let i = 0; i < cands.length; i++) {
      if (placed[i]) continue;
      const list = cands[i].list, free = [];
      let over = false;
      for (let k = 0; k < list.length; k++) {
        if (overlaps(list[k])) continue;
        free.push(list[k]);
        if (free.length >= best) { over = true; break; }
      }
      if (over) continue;
      best = free.length; pick = i; bestList = free;
      if (best === 0) break;
    }
    if (pick < 0) return;
    if (best === 0) {
      rec({ k: "dead", i: pick, d: depth });
      if (skipsUsed >= maxSkip) return;
      bestList = [];        // không đặt được ở đâu cả, chỉ còn nước bỏ qua
    }
    // vị trí "vô thông tin": chỉ xác nhận lại các module khuôn đã biết (mảnh trắng
    // nằm gọn trong vùng lặng chẳng hạn). Mọi vị trí như thế cho ra cùng một bản ghép
    // module, nên khi một vị trí như vậy đã dẫn tới lời giải thì các vị trí "vô thông
    // tin" còn lại của cùng mảnh chỉ đẻ thêm bản trùng — bỏ, không thì tích tổ hợp của
    // các mảnh trắng trôi nổi nuốt sạch trần lời giải trước khi tới thế xếp đúng. Nhưng
    // nếu nhánh đại diện bế tắc (có thể do chắn chỗ mảnh khác) thì vẫn thử vị trí kế.
    // Chỉ chế độ chịu lỗi (tplMod chỉ được truyền khi đó): đường chặt phải duyệt đủ.
    let nullProductive = false;
    for (const c of bestList) {
      const undo = commit(c);
      if (!undo) { rec({ k: "clash", i: pick, t: c.t, x: c.x, y: c.y, d: depth }); continue; }
      let isNull = false;
      if (tplMod) {
        isNull = true;
        for (const mi of undo) if (tplMod[mi] !== modVal[mi]) { isNull = false; break; }
        if (isNull && nullProductive) { for (const u of undo) modVal[u] = -1; continue; }
      }
      const solsBefore = solutions.length;
      placed[pick] = c; rects.push(c);
      rec({ k: "put", i: pick, t: c.t, x: c.x, y: c.y, w: c.w, h: c.h, d: depth });
      recurse(depth + 1);
      rects.pop(); placed[pick] = null;
      for (const u of undo) modVal[u] = -1;
      if (isNull && solutions.length > solsBefore) nullProductive = true;
      if (stop || solutions.length >= maxSolutions || nodes > maxNodes) return;
      backtracks++;
      rec({ k: "back", i: pick, x: c.x, y: c.y, w: c.w, h: c.h, d: depth });
    }
    if (skipsUsed < maxSkip && !stop && solutions.length < maxSolutions) {
      skipsUsed++; skippedArea += tileArea[pick]; placed[pick] = SKIP;
      rec({ k: "skip", i: pick, d: depth });
      recurse(depth + 1);
      placed[pick] = null; skippedArea -= tileArea[pick]; skipsUsed--;
    }
  }
  recurse(0);
  return { solutions, nodes, exhausted, backtracks, timedOut };
}

/* ---------- step 7: assemble to module matrix ---------- */
function assemble(solution, cands, W, moduleSize) {
  const px = new Uint8Array(W * W);
  const pxKnown = new Uint8Array(W * W);     // ô nào thật sự được một mảnh phủ lên
  const byName = new Map();
  for (const c of cands) byName.set(c.tile.name, c.tile);
  for (const p of solution) {
    const src = byName.get(p.name);
    const v = applyTransform(src.bits, src.w, src.h, p.t);
    for (let ty = 0; ty < v.h; ty++) {
      const g = (p.y + ty) * W + p.x, tRow = ty * v.w;
      for (let tx = 0; tx < v.w; tx++) { px[g + tx] = v.bits[tRow + tx]; pxKnown[g + tx] = 1; }
    }
  }
  const M = W / moduleSize;
  const mods = new Uint8Array(M * M);
  const known = new Uint8Array(M * M);
  const half = (moduleSize / 2) | 0;
  for (let r = 0; r < M; r++) for (let c = 0; c < M; c++) {
    const i = (r * moduleSize + half) * W + c * moduleSize + half;
    mods[r * M + c] = px[i];
    known[r * M + c] = pxKnown[i];
  }
  return { px, pxKnown, mods, known, M };
}

/* ---------- orchestration ---------- */
function solve(tiles, opts = {}) {
  const log = opts.log || (() => { });
  const moduleSize = opts.moduleSize || detectModuleSize(tiles);
  log(`Cỡ module: ${moduleSize} px`);
  const wantLossy = !!opts.lossy;
  const minCoverage = typeof opts.minCoverage === "number" ? opts.minCoverage : 0.5;
  const version = opts.version > 0 ? opts.version : 0;

  const attempt = lossy => {
    const geo = detectGeometry(tiles, moduleSize, opts.preferQuiet, { lossy, minCoverage, version, maxSkip: opts.maxSkip || 0 });
    log(lossy
      ? `Chế độ chịu lỗi: thử ${geo.options.length} cỡ ảnh khả dĩ`
      : `Ảnh gốc: ${geo.W}×${geo.W} px = ${geo.total} module mỗi cạnh`);
    if (lossy) log("  Nâng trần số lời giải xét — không gian ứng viên khi nới lỏng lớn hơn nhiều, cần duyệt sâu hơn mới chắc chắn tìm ra đáp án đúng.");
    if (opts.onStage) opts.onStage({ phase: "geometry", W: geo.W, moduleSize, total: geo.total });

    // ở chế độ chịu lỗi có thể phải thử nhiều phương án hình học, nên hạn giờ là
    // ngân sách chung cho cả lượt chứ không phải cho từng phương án
    const budgetMs = opts.timeoutMs > 0 ? opts.timeoutMs : 0;
    const deadline = budgetMs ? Date.now() + budgetMs : 0;

    const seamNote = [];
    const tried = [];
    let fallback = null;   // phương án ghép kín được nhưng chưa giải mã được, giữ lại phòng khi không còn gì hơn
    for (const opt of geo.options) {
      if (opts.onTrace) opts.onTrace({ k: "geo", version: opt.version, quiet: opt.quiet, W: opt.W });
      if (lossy && deadline && Date.now() >= deadline) {
        log("Hết hạn giờ chung, dừng thử thêm phương án hình học.", "err");
        break;
      }
      log(`Thử QR version ${opt.version} (${opt.size} module) + viền trắng ${opt.quiet} module`
        + (lossy ? ` — các mảnh phủ ${(opt.coverage * 100).toFixed(1)}% ảnh ${opt.W}×${opt.W} px` : ""));
      if (lossy && opts.onStage) opts.onStage({ phase: "geometry", W: opt.W, moduleSize, total: opt.total });
      const tpl = buildTemplate(opt.version, opt.quiet, moduleSize);
      // khuôn ở mức module cho phép cắt tỉa "vị trí vô thông tin" trong search (chỉ lossy)
      let tplMod = null;
      if (lossy) {
        const mps = opt.W / moduleSize, half = (moduleSize / 2) | 0;
        tplMod = new Int8Array(mps * mps).fill(-1);
        for (let r = 0; r < mps; r++) for (let c = 0; c < mps; c++) {
          const i = (r * moduleSize + half) * opt.W + c * moduleSize + half;
          if (tpl.mskPix[i]) tplMod[r * mps + c] = tpl.tplPix[i];
        }
      }
      const offsets = candidateOffsets(tiles, opt.W, { lossy });
      if (!seamNote.length) seamNote.push(offsets.filter(o => o > 0 && o % moduleSize === 0).length);
      log(`  ${offsets.length} vị trí cắt khả dĩ, khuôn cố định phủ ${(tpl.knownRatio * 100).toFixed(1)}% ảnh`);
      const cands = findCandidates(tiles, tpl, opt.W, offsets, opts);
      const counts = cands.map(c => c.list.length);
      const candCounts = counts.slice();
      log(`  Ứng viên mỗi mảnh: ${counts.join(", ")}`);
      // ở chế độ chặt, một mảnh không khớp khuôn là hỏng cả phương án;
      // ở chế độ chịu lỗi, mảnh đó có thể là mảnh nhiễu nên chỉ hỏng khi không đủ hạn mức bỏ qua
      const zero = counts.filter(c => c === 0).length;
      if (zero > (lossy ? (opts.maxSkip || 0) : 0)) { tried.push({ opt, reason: "có mảnh không khớp khuôn" }); continue; }
      const seenKeys = new Set(); const built = [];
      const trace = opts.trace ? [] : null;
      const onSolution = sol => {
        const a = assemble(sol, cands, opt.W, moduleSize);
        const key = a.mods.join("");
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        // gắn tường minh: pxKnown không ai đọc mà lại nhân đôi bộ nhớ mỗi lời giải
        const item = { solution: sol, px: a.px, mods: a.mods, known: a.known, M: a.M,
                       format: readFormat(a.mods, a.M, opt.quiet, opt.size, a.known) };
        try {
          const d = decodeQR(a.mods, a.M, opt.quiet, a.known);
          item.decoded = d.text; item.errors = d.errors;
          item.erasures = d.erasures; item.margin = d.margin; item.blocks = d.blocks;
        } catch (e) {
          item.decoded = null; item.errors = Infinity; item.erasures = Infinity; item.margin = -Infinity; item.blocks = [];
        }
        built.push(item);
        if (built.length >= MAX_KEPT) { built.sort(rankSolutions); built.length = MAX_KEPT >> 1; }
        if (item.errors === 0 && item.erasures === 0) return "stop";
        // ở chế độ chịu lỗi thì gần như luôn có ô phải đoán, nên tiêu chí trên không bao giờ
        // kích hoạt. Cần còn ít nhất STOP_MARGIN ký hiệu dư chưa dùng mới dám dừng sớm —
        // ít hơn thì khả năng một bản ghép SAI vẫn trùng khớp ngẫu nhiên không đủ nhỏ.
        if (lossy && item.errors === 0 && item.margin >= STOP_MARGIN) return "stop";
      };
      const res = search(cands, opt.W, moduleSize, Object.assign({}, opts, {
        trace, onSolution, onStage: opts.onStage, tplMod,
        maxSkip: lossy ? (opts.maxSkip || 0) : 0,
        minCoverage: lossy ? minCoverage : 0,
        // không gian nới lỏng lớn hơn hẳn nên cần trần cao hơn, nhưng vẫn theo tỉ lệ
        // với con số người dùng đặt chứ không ghi đè nó
        maxSolutions: lossy ? Math.max(1, opts.maxSolutions || 2000) * 100 : opts.maxSolutions,
        timeoutMs: lossy && deadline ? Math.max(1000, deadline - Date.now()) : opts.timeoutMs
      }));
      log(`  Duyệt ${res.nodes} nhánh, quay lui ${res.backtracks} lần → ${built.length} lời giải khác nhau`
        + (res.timedOut ? " (hết thời gian cho phép)" : ""));
      if (!built.length) { tried.push({ opt, reason: "không ghép kín được" }); continue; }
      built.sort(rankSolutions);
      const clean = built.filter(b => b.errors === 0 && b.erasures === 0).length;
      const readable = built.filter(b => b.decoded !== null).length;
      log(`  ${built.length} lời giải khác nhau; ${readable} giải mã được, ${clean} chắc chắn đúng`);
      const usable = built.filter(b => b.decoded !== null);
      if (usable.length) { built.length = 0; built.push(...usable); }
      const result = { moduleSize, W: opt.W, alignedOffsets: seamNote[0], version: opt.version, quiet: opt.quiet,
               size: opt.size, results: built, nodes: res.nodes, backtracks: res.backtracks,
               exhausted: res.exhausted, timedOut: res.timedOut, trace, candCounts, lossy };
      if (lossy && !usable.length) {
        // ghép kín được nhưng không đọc ra chữ nào — nhớ lại rồi thử tiếp phương án khác
        if (!fallback) fallback = result;
        tried.push({ opt, reason: "ghép được nhưng không giải mã được" });
        continue;
      }
      return result;
    }
    // không phương án nào giải mã được; trả về cái ghép kín được đầu tiên còn hơn không
    if (fallback) return fallback;
    throw new Error("Không ghép được. " + tried.map(t => `v${t.opt.version}/q${t.opt.quiet}: ${t.reason}`).join("; "));
  };

  // đường chặt trước — nhanh và cho lời giải chắc chắn; chỉ khi nó gãy mới nới lỏng
  try {
    return attempt(false);
  } catch (e) {
    if (!wantLossy) throw e;
    log(`Đường chặt không ra: ${e.message}`, "err");
    log("Chuyển sang chế độ chịu lỗi — chấp nhận thiếu mảnh, thừa mảnh và vùng trống.");
    return attempt(true);
  }
}


module.exports = { solve, STOP_MARGIN, makeQR, decodeQR, rsDecodeBlock, applyTransform, buildTemplate, readFormat, formatCodeword, TRANSFORM_NAMES, detectGeometry, candidateOffsets, findCandidates, search, assemble };
