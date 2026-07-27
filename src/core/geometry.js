// Suy ra hình học ảnh gốc từ kích thước các mảnh, và các phép biến đổi dihedral.

/* ---------- small helpers ---------- */
export function gcd(a, b) { while (b) { const t = a % b; a = b; b = t; } return a; }

export function rot90cw(src, w, h) {
  const dst = new Uint8Array(w * h), nw = h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dst[x * nw + (h - 1 - y)] = src[y * w + x];
  return { bits: dst, w: h, h: w };
}

/** t: 0-3 = rotations; 4-7 = mirror-then-rotate */
export function applyTransform(src, w, h, t) {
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
export function detectModuleSize(tiles) {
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
export function detectGeometry(tiles, moduleSize, preferQuiet, opts = {}) {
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
export function candidateOffsets(tiles, W, opts = {}) {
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
export function latticePhase(bits, w, h, m, axis) {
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
