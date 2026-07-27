# Lõi chịu lỗi — Kế hoạch thi công

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cho phép ghép và giải mã QR ngay cả khi thiếu mảnh, thừa mảnh, hoặc mất hẳn một vùng — thay vì dừng ở bước hình học như hiện nay.

**Architecture:** Ba lớp độc lập, làm tuần tự. Lớp 1 dạy decoder khái niệm "ô chưa biết" và để Reed–Solomon dùng nó như erasure. Lớp 2 thôi suy ngược cỡ ảnh từ tổng diện tích, chuyển sang liệt kê phương án. Lớp 3 cho phép tìm kiếm bỏ qua mảnh thừa và chừa chỗ trống. Đường chặt hiện có được giữ nguyên và chạy trước; chỉ khi nó thất bại mới rơi xuống đường nới lỏng.

**Tech Stack:** JavaScript thuần, không thư viện ngoài. Test chạy bằng Node trên `dist/qr-core.cjs`. Bộ gộp `tools/build.mjs` là bộ cắt bằng regex, không phải trình phân tích cú pháp JS.

Spec: `docs/superpowers/specs/2026-07-26-loi-chiu-loi-design.md`

## Global Constraints

- **Không thêm phụ thuộc runtime.** Repo này cố tình không có thư viện ngoài.
- **Chữ tiếng Việt.** Mọi comment mới và mọi chuỗi hiện ra cho người dùng đều viết tiếng Việt, khớp với code hiện có.
- **Không hồi quy.** `test-e2e.cjs`, `test-worker.cjs`, `test-viz.cjs`, `test-reassembly.cjs`, `test-versions.cjs` phải chạy qua **mà không sửa một dòng nào**. Đây là bằng chứng đường nhanh không bị đụng vào.
- **Rebuild trước khi test.** Mọi test nạp `dist/qr-core.cjs` hoặc `dist/ban-ghep-qr.html`. Luôn chạy `node tools/build.mjs` trước.
- **Bẫy bộ gộp** (`CLAUDE.md`): import phải là một dòng, bắt đầu ở cột 0, kết thúc bằng `;`. Không dùng `export default`. Mọi file nằm chung **một phạm vi script** — tên ở cấp cao nhất không được trùng giữa bất kỳ hai file nào. File core/ui mới phải thêm tay vào mảng `CORE`/`UI` trong `tools/build.mjs:11-14`.
- **Tương thích ngược bắt buộc.** Mọi tham số mới đều là tuỳ chọn và mặc định phải tái lập đúng hành vi hôm nay.
- **`WORKER_GLUE` trong `src/ui/solve.js:27` là bản sao của `src/worker.js`.** Sửa một chỗ phải sửa cả hai.
- **Cài `pngjs` trước** khi chạy `test-reassembly.cjs`, `test-versions.cjs`, `solve-folder.cjs`: `npm i -D pngjs`.

---

### Task 1: Reed–Solomon giải mã có erasure

Vị trí bị xoá là vị trí đã biết sẵn, nên RS sửa được gấp đôi so với lỗi thường: `2·errors + erasures ≤ nsym`. Hiện `rsDecodeBlock` chưa có khái niệm này.

Điểm may: `rsCorrect` (`decoder.js:53`) đã nhận danh sách vị trí bất kỳ rồi dựng đa thức định vị từ đó — bộ máy có sẵn, chỉ chưa ai gọi.

**Files:**
- Modify: `src/core/decoder.js:28-47` (`rsErrorLocator` thêm tham số), `src/core/decoder.js:75-86` (`rsDecodeBlock`)
- Modify: `tools/build.mjs:87` (thêm `rsDecodeBlock` vào `module.exports`)
- Test: `tools/test-erasure.cjs` (tạo mới)

**Interfaces:**
- Consumes: `rsSyndromes`, `rsErrorPositions`, `rsCorrect`, `polyScale`, `polyAdd`, `gfInv`, `gfMul`, `gfPow` — đã có trong `decoder.js`/`tables.js`.
- Produces:
  - `rsForneySyndromes(synd, erasePos, nmess) → number[]` (dài `nsym`, không có số 0 dẫn đầu)
  - `rsErrorLocator(synd, nsym, eraseCount = 0) → number[]`
  - `rsDecodeBlock(block, nsym, erasePos = []) → { data: number[], errors: number, erasures: number } | null`

- [ ] **Step 1: Viết test thất bại**

Tạo `tools/test-erasure.cjs`. Bộ số liệu mẫu được dựng **độc lập** bằng một bộ mã hoá RS tự viết trong chính file test — cố ý không dùng lại code đang kiểm tra.

```js
const L = require(__dirname + '/../dist/qr-core.cjs');

/* ---- số học GF(256) viết độc lập, đa thức nguyên thuỷ 0x11D như chuẩn QR ---- */
function gfMul(a, b) { let r = 0; while (b) { if (b & 1) r ^= a; b >>= 1; a <<= 1; if (a & 0x100) a ^= 0x11D; } return r; }
function gfPow(a, n) { let r = 1; for (let i = 0; i < n; i++) r = gfMul(r, a); return r; }

/** đa thức sinh bậc nsym, hệ số bậc cao đứng trước */
function genPoly(nsym) {
  let g = [1];
  for (let i = 0; i < nsym; i++) {
    const a = gfPow(2, i), ng = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= gfMul(g[j], a); }
    g = ng;
  }
  return g;
}

/** mã hoá hệ thống: data + phần dư */
function rsEncode(data, nsym) {
  const g = genPoly(nsym), buf = data.concat(new Array(nsym).fill(0));
  for (let i = 0; i < data.length; i++) {
    const c = buf[i]; if (!c) continue;
    for (let j = 1; j < g.length; j++) buf[i + j] ^= gfMul(g[j], c);
  }
  return data.concat(buf.slice(data.length));
}

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const ri = n => Math.floor(rnd() * n);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** chọn k vị trí khác nhau trong [0, n) */
function pickPos(n, k) {
  const s = new Set(); while (s.size < k) s.add(ri(n)); return [...s];
}

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

for (const nsym of [10, 16, 26]) {
  const dataLen = 40;
  const data = Array.from({ length: dataLen }, () => ri(256));
  const code = rsEncode(data, nsym);

  // 1. không hỏng gì → trả nguyên vẹn, không sửa gì
  {
    const r = L.rsDecodeBlock(code.slice(), nsym, []);
    check(r && r.errors === 0 && r.erasures === 0 && same(r.data, code), `nsym=${nsym} mã sạch`);
  }

  // 2. thuần xoá, từ 1 tới đúng nsym → phải phục hồi được hết
  for (let f = 1; f <= nsym; f++) {
    const pos = pickPos(code.length, f), bad = code.slice();
    for (const p of pos) bad[p] = ri(256);
    const r = L.rsDecodeBlock(bad, nsym, pos);
    check(r && r.erasures === f && r.errors === 0 && same(r.data, code),
      `nsym=${nsym} xoá ${f} ô phải phục hồi được`);
  }

  // 3. vượt ngưỡng xoá → phải báo hỏng, tuyệt đối không trả bừa
  {
    const f = nsym + 1, pos = pickPos(code.length, f), bad = code.slice();
    for (const p of pos) bad[p] = (bad[p] + 1 + ri(255)) & 255;
    const r = L.rsDecodeBlock(bad, nsym, pos);
    check(r === null || same(r.data, code), `nsym=${nsym} xoá ${f} ô: null hoặc đúng, không được sai`);
  }

  // 4. vừa xoá vừa sai, thoả 2e+f <= nsym → phải phục hồi được
  for (let e = 1; e * 2 <= nsym; e++) {
    const f = nsym - 2 * e;
    const all = pickPos(code.length, e + f);
    const errPos = all.slice(0, e), erasePos = all.slice(e);
    const bad = code.slice();
    for (const p of errPos) bad[p] = (bad[p] + 1 + ri(255)) & 255;
    for (const p of erasePos) bad[p] = ri(256);
    const r = L.rsDecodeBlock(bad, nsym, erasePos);
    check(r && same(r.data, code) && r.errors === e && r.erasures === f,
      `nsym=${nsym} ${e} lỗi + ${f} xoá phải phục hồi được`);
  }

  // 5. quá khả năng sửa → null hoặc đúng, không bao giờ sai lặng lẽ
  for (let t = 0; t < 40; t++) {
    const e = Math.floor(nsym / 2) + 1 + ri(4), pos = pickPos(code.length, e), bad = code.slice();
    for (const p of pos) bad[p] = (bad[p] + 1 + ri(255)) & 255;
    const r = L.rsDecodeBlock(bad, nsym, []);
    check(r === null || same(r.data, code), `nsym=${nsym} ${e} lỗi quá khả năng: không được trả sai`);
  }
}

console.log(`Erasure ở mức khối RS: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

```bash
node tools/build.mjs && node tools/test-erasure.cjs
```

Kỳ vọng: `TypeError: L.rsDecodeBlock is not a function` — vì `rsDecodeBlock` chưa nằm trong `module.exports`.

- [ ] **Step 3: Xuất `rsDecodeBlock` ra bản CommonJS**

Trong `tools/build.mjs:87`, thêm `rsDecodeBlock` vào danh sách:

```js
writeFileSync(resolve(ROOT, 'dist/qr-core.cjs'), coreSrc +
  '\nmodule.exports = { solve, makeQR, decodeQR, rsDecodeBlock, applyTransform, buildTemplate, readFormat, formatCodeword, TRANSFORM_NAMES };\n');
```

- [ ] **Step 4: Chạy lại để xem thất bại vì lý do đúng**

```bash
node tools/build.mjs && node tools/test-erasure.cjs
```

Kỳ vọng: chạy được nhưng nhiều dòng `HỎNG` ở nhóm 2 và 4 — `rsDecodeBlock` chưa nhận tham số thứ ba nên bỏ qua danh sách xoá.

- [ ] **Step 5: Thêm tham số `eraseCount` cho `rsErrorLocator`**

Thay `src/core/decoder.js:28-47`. Chỉ đổi dòng chữ ký, dòng `shift` và dòng `for`:

```js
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
```

Lời gọi cũ `rsErrorLocator(synd, nsym)` truyền `synd` dài `nsym+1` nên `shift = 1`, vòng lặp chạy `nsym` lần — **y hệt hôm nay**.

- [ ] **Step 6: Thêm `rsForneySyndromes`**

Chèn ngay trước `rsDecodeBlock` trong `src/core/decoder.js`:

```js
/** syndrome đã khử phần do các ô bị xoá gây ra, để Berlekamp–Massey chỉ còn phải tìm lỗi thật */
export function rsForneySyndromes(synd, erasePos, nmess) {
  const fsynd = synd.slice(1);
  for (const p of erasePos) {
    const x = gfPow(2, nmess - 1 - p);
    for (let j = 0; j < fsynd.length - 1; j++) fsynd[j] = gfMul(fsynd[j], x) ^ fsynd[j + 1];
  }
  return fsynd;
}
```

- [ ] **Step 7: Viết lại `rsDecodeBlock`**

Thay toàn bộ `src/core/decoder.js:75-86`:

```js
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
```

Khi `erasePos` rỗng, `rsForneySyndromes` trả đúng `synd.slice(1)` và `rsErrorLocator(fsynd, nsym, 0)` cho kết quả trùng khít với lời gọi cũ — đường cũ không đổi một chút nào.

- [ ] **Step 8: Chạy test erasure**

```bash
node tools/build.mjs && node tools/test-erasure.cjs
```

Kỳ vọng: `0 hỏng`, mã thoát 0.

- [ ] **Step 9: Chạy toàn bộ test cũ để chứng minh không hồi quy**

```bash
node tools/build.mjs && node tools/test-e2e.cjs && node tools/test-worker.cjs && node tools/test-viz.cjs
```

Kỳ vọng: `E2E … 20/20`, worker và viz đều xanh.

- [ ] **Step 10: Commit**

```bash
git add src/core/decoder.js tools/build.mjs tools/test-erasure.cjs
git commit -m "feat(rs): giải mã Reed-Solomon có erasure"
```

---

### Task 2: `readFormat` chấm điểm trên bit đã biết

Format info là 15 bit BCH(15,5), chỉ có đúng 32 giá trị hợp lệ, và được ghi hai bản sao. Hiện `readFormat` tra bảng khớp tuyệt đối — mất vài ô là hỏng cả hai bản.

**Files:**
- Modify: `src/core/template.js:65-87`
- Test: `tools/test-format.cjs` (tạo mới)

**Interfaces:**
- Consumes: `formatCodeword(data5) → number` (đã có, `template.js:60`)
- Produces: `readFormat(mods, M, quiet, n, known = null) → { strict, valid, score, matchA, matchB, equal, ec, mask, knownBits, fmtDist }`
  - `knownBits`: số ô format đã biết, 0..30
  - `fmtDist`: khoảng cách Hamming nhỏ nhất tới một giá trị hợp lệ, tính trên các bit đã biết
  - `strict`/`valid`/`score`/`ec`/`mask` giữ nguyên ngữ nghĩa cũ

- [ ] **Step 1: Viết test thất bại**

Tạo `tools/test-format.cjs`:

```js
const L = require(__dirname + '/../dist/qr-core.cjs');

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

let seed = 31;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const ri = n => Math.floor(rnd() * n);

// 30 ô mang format info, theo đúng thứ tự readFormat đọc
function formatCells(n) {
  const a = [];
  for (let i = 0; i <= 5; i++) a.push([8, i]);
  a.push([8, 7], [8, 8], [7, 8]);
  for (let i = 5; i >= 0; i--) a.push([i, 8]);
  const b = [];
  for (let i = 0; i <= 6; i++) b.push([n - 1 - i, 8]);
  for (let k = 0; k <= 7; k++) b.push([8, n - 8 + k]);
  return a.concat(b);
}

for (const ec of ['L', 'M', 'Q', 'H']) {
  const q = L.makeQR('KIEM-TRA-FORMAT-' + ec, { ec, quiet: 4 });
  const n = q.M - 2 * q.quiet;
  const cells = formatCells(n);

  // 1. biết hết → đúng như hôm nay
  {
    const f = L.readFormat(q.mods, q.M, q.quiet, n);
    check(f.ec === q.ec && f.mask === q.mask && f.strict === true,
      `${ec}: biết hết phải đọc đúng và strict`);
    const f2 = L.readFormat(q.mods, q.M, q.quiet, n, new Uint8Array(q.M * q.M).fill(1));
    check(f2.ec === f.ec && f2.mask === f.mask && f2.strict === f.strict && f2.knownBits === 30,
      `${ec}: truyền known toàn 1 phải cho kết quả y hệt`);
  }

  // 2. che mù hẳn một bản sao → vẫn đọc đúng nhờ bản còn lại
  {
    const known = new Uint8Array(q.M * q.M).fill(1);
    for (let i = 15; i < 30; i++) known[(cells[i][0] + q.quiet) * q.M + (cells[i][1] + q.quiet)] = 0;
    const f = L.readFormat(q.mods, q.M, q.quiet, n, known);
    check(f.ec === q.ec && f.mask === q.mask, `${ec}: mất hẳn bản sao B vẫn đọc đúng`);
    check(f.knownBits === 15, `${ec}: knownBits phải là 15`);
  }

  // 3. mỗi bản sao mất vài ô, cộng lại vẫn đủ suy ra
  {
    const known = new Uint8Array(q.M * q.M).fill(1);
    for (const i of [0, 1, 2, 3, 4, 20, 21, 22, 23, 24]) known[(cells[i][0] + q.quiet) * q.M + (cells[i][1] + q.quiet)] = 0;
    const f = L.readFormat(q.mods, q.M, q.quiet, n, known);
    check(f.ec === q.ec && f.mask === q.mask, `${ec}: mỗi bản mất 5 ô vẫn đọc đúng`);
  }

  // 4. mù hoàn toàn → không được bịa ra kết quả chắc chắn
  {
    const known = new Uint8Array(q.M * q.M).fill(1);
    for (const c of cells) known[(c[0] + q.quiet) * q.M + (c[1] + q.quiet)] = 0;
    const f = L.readFormat(q.mods, q.M, q.quiet, n, known);
    check(f.knownBits === 0 && f.strict === false && f.valid === false,
      `${ec}: mù hoàn toàn thì không được strict cũng không được valid`);
  }
}

console.log(`Format info: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
```

- [ ] **Step 2: Chạy test để xác nhận thất bại**

```bash
node tools/build.mjs && node tools/test-format.cjs
```

Kỳ vọng: hỏng ở nhóm 1 (`knownBits` là `undefined`), nhóm 2 và 3 (`readFormat` bỏ qua tham số thứ năm nên ô bị che vẫn được đọc như thường, `knownBits` sai).

- [ ] **Step 3: Viết lại `readFormat`**

Thay toàn bộ `src/core/template.js:65-87`:

```js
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
  let best = null, bestDist = Infinity;
  for (let d5 = 0; d5 < 32; d5++) {
    const cw = formatCodeword(d5);
    const dist = popcount15((cw ^ A.val) & A.msk) + popcount15((cw ^ B.val) & B.msk);
    if (dist < bestDist) { bestDist = dist; best = d5; }
  }
  const usable = knownBits > 0 && bestDist === 0;
  return {
    strict: false, valid: usable, score: usable ? 1 : 0,
    matchA: false, matchB: false, equal: false,
    ec: knownBits === 0 ? null : EC[(best >> 3) & 3],
    mask: knownBits === 0 ? null : (best & 7),
    knownBits, fmtDist: knownBits === 0 ? 15 : bestDist
  };
}
```

`popcount15` là tên ở cấp cao nhất trong phạm vi gộp chung — đã kiểm tra không trùng với tên nào trong `src/core/` hay `src/ui/`.

- [ ] **Step 4: Chạy test format**

```bash
node tools/build.mjs && node tools/test-format.cjs
```

Kỳ vọng: `0 hỏng`.

- [ ] **Step 5: Chạy test cũ để chứng minh không hồi quy**

```bash
node tools/build.mjs && node tools/test-e2e.cjs && node tools/test-versions.cjs
```

Kỳ vọng: cả hai xanh. `test-versions.cjs` cần `pngjs` — cài trước nếu chưa có.

- [ ] **Step 6: Commit**

```bash
git add src/core/template.js tools/test-format.cjs
git commit -m "feat(format): đọc format info từ các bit còn biết"
```

---

### Task 3: `decodeQR` nhận mặt nạ "đã biết" và trả biên dư

Nối Task 1 và Task 2 lại: đưa mặt nạ đã biết đi từ ma trận module xuống tới từng khối RS, và trả về con số tin cậy.

**Files:**
- Modify: `src/core/decoder.js:145-208` (`decodeQR`)
- Test: `tools/test-erasure.cjs` (bổ sung phần 2)

**Interfaces:**
- Consumes: `rsDecodeBlock(block, nsym, erasePos)` (Task 1), `readFormat(mods, M, quiet, n, known)` (Task 2)
- Produces: `decodeQR(mods, M, quiet, known = null) → { text, errors, erasures, margin, blocks, version, ec, mask, formatKnownBits }`
  - `blocks: [{ nsym, errors, erasures }]`
  - `margin = min` trên mọi khối của `nsym − 2·errors − erasures` — lượng dư còn lại để kiểm chứng

- [ ] **Step 1: Viết test thất bại**

Thêm vào **cuối** `tools/test-erasure.cjs`, ngay trước dòng `console.log` tổng kết. Xoá một mảng vuông liền khối, mô phỏng đúng cảnh mất một mảnh:

```js
/* ================= phần 2: erasure ở mức cả mã QR ================= */
let pass2 = 0, fail2 = 0;
const check2 = (cond, msg) => { if (cond) pass2++; else { fail2++; console.log('  HỎNG:', msg); } };

for (const ec of ['L', 'M', 'Q', 'H']) {
  const text = 'PHUC-HOI-QR-' + ec + '-0123456789';
  const q = L.makeQR(text, { ec, quiet: 4 });

  // không có mặt nạ → phải y hệt hôm nay
  {
    const d = L.decodeQR(q.mods, q.M, q.quiet);
    check2(d.text === text && d.errors === 0 && d.erasures === 0,
      `${ec}: không truyền known phải đọc đúng, 0 lỗi, 0 xoá`);
    check2(d.margin > 0 && Array.isArray(d.blocks) && d.blocks.length > 0,
      `${ec}: phải trả margin và blocks`);
  }

  // xoá một ô vuông side×side ở giữa, tăng dần tới khi gãy
  let lastOk = 0;
  for (let side = 1; side <= q.M - 2 * q.quiet; side++) {
    const known = new Uint8Array(q.M * q.M).fill(1);
    const r0 = ((q.M - side) >> 1), c0 = ((q.M - side) >> 1);
    for (let r = r0; r < r0 + side; r++) for (let c = c0; c < c0 + side; c++) known[r * q.M + c] = 0;
    let d = null;
    try { d = L.decodeQR(q.mods, q.M, q.quiet, known); } catch (e) { d = null; }
    // khẳng định quan trọng nhất: đọc ra cái gì thì cái đó phải đúng
    check2(d === null || d.text === text, `${ec}: ô vuông ${side}×${side} không được trả chuỗi sai`);
    if (d && d.text === text) {
      lastOk = side;
      check2(d.margin >= 0, `${ec}: ô vuông ${side}×${side} margin không được âm`);
      check2(d.erasures > 0 || side === 0, `${ec}: ô vuông ${side}×${side} phải ghi nhận có ô bị xoá`);
    }
  }
  check2(lastOk >= 3, `${ec}: phải chịu được ít nhất ô vuông 3×3 (chịu được tới ${lastOk})`);
  console.log(`  ${ec}: chịu được ô vuông tối đa ${lastOk}×${lastOk} module`);
}
console.log(`Erasure ở mức cả mã QR: ${pass2} đạt, ${fail2} hỏng`);
```

Và đổi dòng cuối cùng của file thành:

```js
console.log(`Erasure ở mức khối RS: ${pass} đạt, ${fail} hỏng`);
process.exit((fail + fail2) ? 1 : 0);
```

- [ ] **Step 2: Chạy test để xác nhận thất bại**

```bash
node tools/build.mjs && node tools/test-erasure.cjs
```

Kỳ vọng: phần 1 vẫn xanh; phần 2 hỏng vì `d.erasures` là `undefined` và `decodeQR` bỏ qua tham số thứ tư nên vùng bị che vẫn đọc như thường.

- [ ] **Step 3: Cho `decodeQR` mang mặt nạ đi suốt**

Trong `src/core/decoder.js`, đổi chữ ký và thân hàm. Các đoạn thay đổi, theo thứ tự trong hàm:

```js
export function decodeQR(mods, M, quiet, known = null) {
```

Sau vòng lặp dựng `g` (`decoder.js:151-152`), thêm mảng song song:

```js
  const gKnown = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
    gKnown[r * n + c] = known ? known[(r + quiet) * M + (c + quiet)] : 1;
```

Truyền mặt nạ vào `readFormat` (`decoder.js:154`):

```js
  const fmt = readFormat(mods, M, quiet, n, known);
```

Đổi vòng quét zigzag (`decoder.js:172-180`) để dựng thêm `bitKnown`:

```js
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
```

Đổi bước gộp byte (`decoder.js:181-182`) — một bit chưa biết là cả codeword bị xoá:

```js
  const stream = [], streamKnown = [];
  for (let i = 0; i + 7 < bits.length; i += 8) {
    let v = 0, k = 1;
    for (let b = 0; b < 8; b++) { v = (v << 1) | bits[i + b]; if (!bitKnown[i + b]) k = 0; }
    stream.push(v); streamKnown.push(k);
  }
```

Tách khối song song (`decoder.js:188-194`):

```js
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
```

Đổi vòng giải mã khối (`decoder.js:196-205`):

```js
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
```

Và dòng trả về cuối cùng (`decoder.js:207`):

```js
  const text = readSegments(Uint8Array.from(dataOut), version);
  return { text, errors, erasures, margin, blocks, version, ec, mask, formatKnownBits: fmt.knownBits };
```

- [ ] **Step 4: Chạy test erasure đầy đủ**

```bash
node tools/build.mjs && node tools/test-erasure.cjs
```

Kỳ vọng: `0 hỏng` ở cả hai phần, và in ra ngưỡng ô vuông chịu được cho từng mức sửa lỗi (mức H phải chịu được ô vuông lớn hơn mức L rõ rệt).

- [ ] **Step 5: Chạy toàn bộ test cũ**

```bash
node tools/build.mjs && node tools/test-e2e.cjs && node tools/test-worker.cjs && node tools/test-viz.cjs && node tools/test-versions.cjs
```

Kỳ vọng: tất cả xanh, không sửa file test nào.

- [ ] **Step 6: Commit**

```bash
git add src/core/decoder.js tools/test-erasure.cjs
git commit -m "feat(decoder): decodeQR nhận mặt nạ đã biết, trả biên dư"
```

---

### Task 4: `assemble` trả mặt nạ, `solve` nối vào giải mã

Đây là chỗ Lớp 1 gắn vào solver. Hiện `assemble` khởi tạo `px` toàn 0 rồi tô mảnh lên, nên vùng trống thành **trắng** — không phân biệt được với mảnh trắng thật.

**Files:**
- Modify: `src/core/solver.js:135-153` (`assemble`), `src/core/solver.js:182-203` (`onSolution` và xếp hạng)
- Test: `tools/test-known.cjs` (tạo mới)

**Interfaces:**
- Consumes: `decodeQR(mods, M, quiet, known)` (Task 3), `readFormat(…, known)` (Task 2)
- Produces:
  - `assemble(solution, cands, W, moduleSize) → { px, pxKnown, mods, known, M }`
  - Mỗi phần tử của `res.results` có thêm `known`, `pxKnown`, `erasures`, `margin`, `blocks`

- [ ] **Step 1: Viết test thất bại**

Tạo `tools/test-known.cjs`. Đề đủ mảnh thì mặt nạ phải toàn 1 và mọi số liệu phải khớp hành vi cũ:

```js
const L = require(__dirname + '/../dist/qr-core.cjs');

let seed = 5; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const ri = n => Math.floor(rnd() * n);
let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

function cutSizes(total, parts, ms) {
  const minSeg = Math.max(ms * 3, Math.floor(total / (parts * 3)));
  for (let a = 0; a < 400; a++) {
    const cuts = new Set(); let guard = 0;
    while (cuts.size < parts - 1 && guard++ < 5000) { const p = minSeg + ri(total - 2 * minSeg); if (ms === 1 || p % ms !== 0) cuts.add(p); }
    const pts = [0, ...[...cuts].sort((x, y) => x - y), total];
    const s = pts.slice(1).map((v, i) => v - pts[i]);
    if (s.length === parts && s.every(v => v >= minSeg)) return s;
  }
  const b = Math.floor(total / parts), s = new Array(parts).fill(b); s[parts - 1] += total - b * parts; return s;
}

function buildTiles(text, ec, ms, rows, cols) {
  const q = L.makeQR(text, { ec, quiet: 4 });
  const W = q.M * ms, px = new Uint8Array(W * W);
  for (let r = 0; r < q.M; r++) for (let c = 0; c < q.M; c++) {
    if (!q.mods[r * q.M + c]) continue;
    for (let dy = 0; dy < ms; dy++) { const row = (r * ms + dy) * W + c * ms; for (let dx = 0; dx < ms; dx++) px[row + dx] = 1; }
  }
  const colW = cutSizes(W, cols, ms), rowH = cutSizes(W, rows, ms);
  const xs = [0], ys = [0];
  colW.forEach(v => xs.push(xs[xs.length - 1] + v));
  rowH.forEach(v => ys.push(ys[ys.length - 1] + v));
  const tiles = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const w = colW[c], h = rowH[r], b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = px[(ys[r] + y) * W + xs[c] + x];
    const t = ri(8), v = L.applyTransform(b, w, h, t);
    tiles.push({ name: 'm' + tiles.length, w: v.w, h: v.h, bits: v.bits });
  }
  for (let i = tiles.length - 1; i > 0; i--) { const j = ri(i + 1); const s = tiles[i]; tiles[i] = tiles[j]; tiles[j] = s; }
  return { tiles, text, W, px };
}

for (const ec of ['L', 'M', 'Q', 'H']) {
  const text = 'DU-MANH-' + ec + '-abcdef123456';
  const p = buildTiles(text, ec, 3, 3, 3);
  const res = L.solve(p.tiles, {});
  const b = res.results[0];
  check(b.decoded === text, `${ec}: đề đủ mảnh phải giải mã đúng`);
  check(b.errors === 0, `${ec}: đề đủ mảnh phải 0 lỗi`);
  check(b.erasures === 0, `${ec}: đề đủ mảnh phải 0 ô bị xoá`);
  check(b.known instanceof Uint8Array && b.known.length === b.M * b.M, `${ec}: phải có mặt nạ known cỡ M×M`);
  check(b.known.every(v => v === 1), `${ec}: đề đủ mảnh thì mặt nạ phải toàn 1`);
  check(b.margin > 0, `${ec}: đề đủ mảnh margin phải dương`);
  check(b.pxKnown instanceof Uint8Array && b.pxKnown.every(v => v === 1), `${ec}: pxKnown phải toàn 1`);
}

console.log(`Mặt nạ đã biết khi đủ mảnh: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
```

- [ ] **Step 2: Chạy test để xác nhận thất bại**

```bash
node tools/build.mjs && node tools/test-known.cjs
```

Kỳ vọng: hỏng ở các khẳng định về `known`, `pxKnown`, `erasures`, `margin` — đều `undefined`.

- [ ] **Step 3: Cho `assemble` trả mặt nạ**

Thay `src/core/solver.js:135-153`:

```js
export function assemble(solution, cands, W, moduleSize) {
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
```

- [ ] **Step 4: Nối mặt nạ vào giải mã và xếp hạng**

Thay `src/core/solver.js:182-192` (thân `onSolution`):

```js
    const onSolution = sol => {
      const a = assemble(sol, cands, geo.W, moduleSize);
      const key = a.mods.join("");
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      const item = { solution: sol, ...a, format: readFormat(a.mods, a.M, opt.quiet, opt.size, a.known) };
      try {
        const d = decodeQR(a.mods, a.M, opt.quiet, a.known);
        item.decoded = d.text; item.errors = d.errors;
        item.erasures = d.erasures; item.margin = d.margin; item.blocks = d.blocks;
      } catch (e) {
        item.decoded = null; item.errors = Infinity; item.erasures = Infinity; item.margin = -Infinity; item.blocks = [];
      }
      built.push(item);
      // chỉ dừng sớm khi kết quả chắc chắn tuyệt đối: không phải sửa gì và không có ô nào phải đoán
      if (item.errors === 0 && item.erasures === 0) return "stop";
    };
```

Thay dòng xếp hạng `src/core/solver.js:198`:

```js
    built.sort((x, y) => (x.errors - y.errors) || (y.margin - x.margin)
                      || (y.format.score - x.format.score) || (x.format.fmtDist - y.format.fmtDist));
```

Và dòng thống kê `src/core/solver.js:199` để `clean` mang nghĩa mới:

```js
    const clean = built.filter(b => b.errors === 0 && b.erasures === 0).length;
```

- [ ] **Step 5: Chạy test known**

```bash
node tools/build.mjs && node tools/test-known.cjs
```

Kỳ vọng: `0 hỏng`.

- [ ] **Step 6: Chạy toàn bộ test cũ**

```bash
node tools/build.mjs && node tools/test-e2e.cjs && node tools/test-worker.cjs && node tools/test-viz.cjs && node tools/test-reassembly.cjs && node tools/test-versions.cjs
```

Kỳ vọng: tất cả xanh. Đặc biệt `test-e2e.cjs` phải vẫn `20/20` — mặt nạ toàn 1 nên đường giải mã không đổi.

- [ ] **Step 7: Commit**

```bash
git add src/core/solver.js tools/test-known.cjs
git commit -m "feat(solver): assemble trả mặt nạ đã biết, xếp hạng theo biên dư"
```

---

### Task 5: `detectGeometry` chế độ nới lỏng

`geometry.js:57` bắt tổng diện tích các mảnh phải là số chính phương. Thiếu đúng một mảnh là throw ngay, chưa kịp thử ghép gì.

**Files:**
- Modify: `src/core/geometry.js:53-72`
- Test: `tools/test-geometry.cjs` (tạo mới)

**Interfaces:**
- Produces: `detectGeometry(tiles, moduleSize, preferQuiet, opts = {}) → { W, total, options }`
  - `opts: { lossy = false, minCoverage = 0.5, maxCandidates = 24, version = 0 }`
  - `options[i] = { version, quiet, size, W, total, coverage }` — **mỗi phương án nay mang `W` riêng**, kể cả ở chế độ chặt

- [ ] **Step 1: Viết test thất bại**

Tạo `tools/test-geometry.cjs`:

```js
const L = require(__dirname + '/../dist/qr-core.cjs');
let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

// 9 mảnh 21×21 px lát kín ảnh 63×63 px = 21 module × 3 px = QR v1 + viền 0
const full = [];
for (let i = 0; i < 9; i++) full.push({ name: 'm' + i, w: 21, h: 21, bits: new Uint8Array(441) });

// 1. chế độ chặt: đủ mảnh thì y như cũ, và mỗi phương án phải mang W
{
  const g = L.detectGeometry(full, 3, 4);
  check(g.W === 63, 'chặt: cạnh ảnh phải là 63');
  check(g.options.length > 0, 'chặt: phải có ít nhất một phương án');
  check(g.options.every(o => o.W === 63), 'chặt: mọi phương án phải mang W = 63');
  check(g.options.every(o => o.coverage === 1), 'chặt: coverage phải bằng 1');
}

// 2. chế độ chặt: thiếu mảnh thì vẫn phải throw như cũ
{
  let threw = false;
  try { L.detectGeometry(full.slice(0, 8), 3, 4); } catch (e) { threw = true; }
  check(threw, 'chặt: thiếu mảnh phải throw như hôm nay');
}

// 3. chế độ nới lỏng: thiếu mảnh vẫn phải ra phương án, và 63 phải nằm trong đó
{
  const g = L.detectGeometry(full.slice(0, 8), 3, 4, { lossy: true });
  check(g.options.length > 0, 'nới lỏng: thiếu mảnh vẫn phải có phương án');
  check(g.options.some(o => o.W === 63), 'nới lỏng: phải có phương án W = 63');
  check(g.options[0].coverage >= g.options[g.options.length - 1].coverage,
    'nới lỏng: phải xếp phương án khít nhất lên đầu');
  check(g.options.every(o => o.W * o.W >= 8 * 441), 'nới lỏng: mọi phương án phải chứa vừa các mảnh');
  check(g.options.length <= 24, 'nới lỏng: phải cắt còn tối đa 24 phương án');
}

// 4. ghim version thì chỉ còn version đó
{
  const g = L.detectGeometry(full.slice(0, 8), 3, 4, { lossy: true, version: 1 });
  check(g.options.every(o => o.version === 1), 'ghim version: chỉ được trả version 1');
}

// 5. mảnh to hơn mọi cỡ ảnh khả dĩ → phải throw
{
  let threw = false;
  try { L.detectGeometry([{ name: 'x', w: 9000, h: 9000, bits: new Uint8Array(1) }], 3, 4, { lossy: true }); }
  catch (e) { threw = true; }
  check(threw, 'nới lỏng: không có cỡ ảnh nào vừa thì phải throw');
}

console.log(`Hình học: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
```

- [ ] **Step 2: Chạy test để xác nhận thất bại**

```bash
node tools/build.mjs && node tools/test-geometry.cjs
```

Kỳ vọng: hỏng ở khẳng định `o.W`/`o.coverage` (chưa có) và toàn bộ nhóm 3-5 (chưa có chế độ nới lỏng).

- [ ] **Step 3: Viết lại `detectGeometry`**

Thay `src/core/geometry.js:53-72`:

```js
export function detectGeometry(tiles, moduleSize, preferQuiet, opts = {}) {
  const { lossy = false, minCoverage = 0.5, maxCandidates = 24, version = 0 } = opts;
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
  const options = [];
  for (let v = 1; v <= 40; v++) {
    if (version > 0 && v !== version) continue;
    const size = v * 4 + 17;
    for (let q = 0; q <= 8; q++) {
      const total = size + 2 * q, W = total * moduleSize;
      if (W < maxDim) continue;                    // có mảnh không nhét vừa
      if (area > W * W) continue;                  // các mảnh không thể chồng lên nhau
      if (area < minCoverage * W * W) continue;    // thiếu quá nhiều thì có ghép cũng vô nghĩa
      options.push({ version: v, quiet: q, size, W, total, coverage: area / (W * W) });
    }
  }
  if (!options.length)
    throw new Error(`Không có cỡ ảnh QR nào chứa vừa ${area} px mảnh với cỡ module ${moduleSize} px.`);
  // khít nhất trước, rồi tới viền trắng gần với mong đợi nhất
  options.sort((a, b) => (b.coverage - a.coverage) || (Math.abs(a.quiet - pref) - Math.abs(b.quiet - pref)));
  if (options.length > maxCandidates) options.length = maxCandidates;
  return { W: options[0].W, total: options[0].total, options };
}
```

- [ ] **Step 4: Chạy test hình học**

```bash
node tools/build.mjs && node tools/test-geometry.cjs
```

Kỳ vọng: `0 hỏng`.

- [ ] **Step 5: Chạy test cũ**

```bash
node tools/build.mjs && node tools/test-e2e.cjs && node tools/test-known.cjs
```

Kỳ vọng: cả hai xanh — `solve()` chưa truyền `opts` nên vẫn đi đường chặt.

- [ ] **Step 6: Commit**

```bash
git add src/core/geometry.js tools/test-geometry.cjs
git commit -m "feat(geometry): chế độ nới lỏng, liệt kê cỡ ảnh thay vì suy từ diện tích"
```

---

### Task 6: `candidateOffsets` chế độ nới lỏng

`geometry.js:90` bắt số cột phải là ước của số mảnh (`N % C !== 0`). Thiếu hoặc thừa mảnh là ràng buộc này sai.

**Files:**
- Modify: `src/core/geometry.js:75-100`
- Test: `tools/test-geometry.cjs` (bổ sung)

**Interfaces:**
- Produces: `candidateOffsets(tiles, W, opts = {}) → number[]`, `opts: { lossy = false }`

- [ ] **Step 1: Viết test thất bại**

Thêm vào `tools/test-geometry.cjs`, ngay trước dòng `console.log` tổng kết:

```js
/* ---- vị trí cắt khả dĩ ---- */
{
  // 9 mảnh 21 px trên ảnh 63 px: chặt cho ra đúng {0, 21, 42}
  const strict = L.candidateOffsets(full, 63);
  check(strict.includes(0) && strict.includes(21) && strict.includes(42),
    'chặt: phải có các vị trí 0, 21, 42');

  // bỏ một mảnh: 8 không chia hết cho 3 nên đường chặt mất vị trí 21/42
  const eight = full.slice(0, 8);
  const loose = L.candidateOffsets(eight, 63, { lossy: true });
  check(loose.includes(0) && loose.includes(21) && loose.includes(42),
    'nới lỏng: thiếu mảnh vẫn phải giữ được 0, 21, 42');
  check(loose.length >= L.candidateOffsets(eight, 63).length,
    'nới lỏng: không được ít vị trí hơn đường chặt');

  // mảnh nhiều kích cỡ khác nhau
  const mixed = [{ name: 'a', w: 20, h: 20, bits: new Uint8Array(400) },
                 { name: 'b', w: 43, h: 43, bits: new Uint8Array(1849) }];
  const lm = L.candidateOffsets(mixed, 63, { lossy: true });
  check(lm.includes(0) && lm.includes(20) && lm.includes(43),
    'nới lỏng: phải có vị trí ứng với từng cạnh mảnh');
}
```

- [ ] **Step 2: Chạy test để xác nhận thất bại**

```bash
node tools/build.mjs && node tools/test-geometry.cjs
```

Kỳ vọng: hỏng ở `nới lỏng: thiếu mảnh vẫn phải giữ được 0, 21, 42` — tham số `opts` bị bỏ qua nên vẫn chạy đường chặt.

- [ ] **Step 3: Thêm chế độ nới lỏng**

Thay `src/core/geometry.js:75-100`:

```js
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
```

- [ ] **Step 4: Chạy test hình học**

```bash
node tools/build.mjs && node tools/test-geometry.cjs
```

Kỳ vọng: `0 hỏng`.

- [ ] **Step 5: Chạy test cũ**

```bash
node tools/build.mjs && node tools/test-e2e.cjs && node tools/test-known.cjs
```

Kỳ vọng: xanh.

- [ ] **Step 6: Commit**

```bash
git add src/core/geometry.js tools/test-geometry.cjs
git commit -m "feat(geometry): candidateOffsets bỏ ràng buộc số cột là ước của số mảnh"
```

---

### Task 7: `search` cho phép bỏ mảnh và chừa chỗ trống

`solver.js:95` chỉ tính là lời giải khi **mọi** mảnh đã được đặt. Có mảnh nhiễu là vĩnh viễn không ra lời giải.

**Files:**
- Modify: `src/core/solver.js:59-132` (`search`)
- Modify: `src/ui/viz.js:102-111` (thêm nhãn cho sự kiện `skip`)
- Test: `tools/test-search.cjs` (tạo mới)

**Interfaces:**
- Produces: `search(cands, W, moduleSize, opts)` với `opts` thêm `maxSkip = 0` và `minCoverage = 0`
  - Lời giải trả về chỉ gồm các mảnh **đã đặt**; mảnh bị bỏ qua không xuất hiện
  - Trace có thêm sự kiện `{ k: "skip", i, d }`

- [ ] **Step 1: Viết test thất bại**

Tạo `tools/test-search.cjs`. Dùng lại khuôn dựng đề của `test-known.cjs`, nhưng gọi thẳng các bước lõi để cô lập `search`:

```js
const L = require(__dirname + '/../dist/qr-core.cjs');
let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const ri = n => Math.floor(rnd() * n);
let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

// ảnh QR v1 + viền 4, module 3 px, cắt đều 3×3 nhưng lệch biên module
const q = L.makeQR('TIM-KIEM-BO-MANH', { ec: 'H', quiet: 4 });
const ms = 3, W = q.M * ms;
const px = new Uint8Array(W * W);
for (let r = 0; r < q.M; r++) for (let c = 0; c < q.M; c++) {
  if (!q.mods[r * q.M + c]) continue;
  for (let dy = 0; dy < ms; dy++) { const row = (r * ms + dy) * W + c * ms; for (let dx = 0; dx < ms; dx++) px[row + dx] = 1; }
}
const xs = [0, 25, 47, W], ys = [0, 25, 47, W];   // 25 và 47 đều không chia hết cho 3
const tiles = [];
for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
  const w = xs[c + 1] - xs[c], h = ys[r + 1] - ys[r], b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = px[(ys[r] + y) * W + xs[c] + x];
  const t = ri(8), v = L.applyTransform(b, w, h, t);
  tiles.push({ name: 'm' + tiles.length, w: v.w, h: v.h, bits: v.bits });
}

// mảnh nhiễu: cắt từ một QR khác, cùng cỡ module, cùng kích thước với mảnh đầu
const q2 = L.makeQR('MANH-NHIEU-KHONG-THUOC-DE', { ec: 'H', quiet: 4 });
const W2 = q2.M * ms, px2 = new Uint8Array(W2 * W2);
for (let r = 0; r < q2.M; r++) for (let c = 0; c < q2.M; c++) {
  if (!q2.mods[r * q2.M + c]) continue;
  for (let dy = 0; dy < ms; dy++) { const row = (r * ms + dy) * W2 + c * ms; for (let dx = 0; dx < ms; dx++) px2[row + dx] = 1; }
}
const nw = tiles[0].w, nh = tiles[0].h, nb = new Uint8Array(nw * nh);
for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) nb[y * nw + x] = px2[(y + 12) * W2 + x + 12];
const noise = { name: 'nhieu', w: nw, h: nh, bits: nb };

function run(tileSet, opts) {
  const tpl = L.buildTemplate(q.version, 4, ms);
  const offsets = [0, 25, 47];
  const cands = L.findCandidates(tileSet, tpl, W, offsets, { allowMirror: true, tolerance: 0 });
  return { cands, res: L.search(cands, W, ms, Object.assign({ timeoutMs: 20000, maxSolutions: 200 }, opts)) };
}

// 1. maxSkip = 0 với đề đủ mảnh → vẫn ra lời giải đủ 9 mảnh
{
  const { res } = run(tiles, {});
  check(res.solutions.length > 0, 'maxSkip=0: đề đủ mảnh phải có lời giải');
  check(res.solutions[0].length === 9, 'maxSkip=0: lời giải phải gồm đủ 9 mảnh');
}

// 2. thêm mảnh nhiễu, maxSkip = 0 → không được có lời giải nào
{
  const { res } = run(tiles.concat([noise]), {});
  check(res.solutions.length === 0, 'maxSkip=0: có mảnh nhiễu thì không được ra lời giải');
}

// 3. thêm mảnh nhiễu, maxSkip = 1 → ra lời giải 9 mảnh, mảnh nhiễu bị loại
{
  const { res } = run(tiles.concat([noise]), { maxSkip: 1 });
  check(res.solutions.length > 0, 'maxSkip=1: phải ra được lời giải');
  const s = res.solutions.find(x => x.length === 9);
  check(!!s, 'maxSkip=1: phải có lời giải gồm đúng 9 mảnh');
  check(s && !s.some(p => p.name === 'nhieu'), 'maxSkip=1: mảnh nhiễu không được nằm trong lời giải');
}

// 4. bỏ một mảnh thật: 8 mảnh còn lại vẫn đặt hết được, chỉ chừa một lỗ trống,
//    nên vẫn phải ra lời giải kể cả khi maxSkip = 0 — search không đòi phủ kín
{
  const { res } = run(tiles.slice(0, 8), {});
  check(res.solutions.length > 0, 'thiếu mảnh: 8 mảnh còn lại vẫn đặt hết được nên vẫn có lời giải');
  check(res.solutions[0].length === 8, 'thiếu mảnh: lời giải gồm 8 mảnh');
}

// 5. trace có sự kiện skip khi maxSkip > 0
{
  const trace = [];
  run(tiles.concat([noise]), { maxSkip: 1, trace });
  check(trace.some(e => e.k === 'skip'), 'trace phải ghi nhận sự kiện skip');
}

console.log(`Tìm kiếm bỏ mảnh: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
```

Test này cần `findCandidates` và `search` xuất ra bản CommonJS. Bổ sung ở Step 3.

- [ ] **Step 2: Chạy test để xác nhận thất bại**

```bash
node tools/build.mjs && node tools/test-search.cjs
```

Kỳ vọng: `TypeError: L.findCandidates is not a function`.

- [ ] **Step 3: Xuất `findCandidates` và `search`**

Trong `tools/build.mjs:87`:

```js
writeFileSync(resolve(ROOT, 'dist/qr-core.cjs'), coreSrc +
  '\nmodule.exports = { solve, makeQR, decodeQR, rsDecodeBlock, applyTransform, buildTemplate, readFormat, formatCodeword, TRANSFORM_NAMES, detectGeometry, candidateOffsets, findCandidates, search, assemble };\n');
```

- [ ] **Step 4: Chạy lại để thất bại vì lý do đúng**

```bash
node tools/build.mjs && node tools/test-search.cjs
```

Kỳ vọng: nhóm 1 và 2 xanh; nhóm 3 và 5 hỏng vì `maxSkip` chưa được cài.

- [ ] **Step 5: Thêm nhánh bỏ mảnh vào `search`**

Trong `src/core/solver.js`, đổi dòng đọc `opts` (`solver.js:60-61`):

```js
  const { maxSolutions = 2000, maxNodes = 20000000, timeoutMs = 20000, trace = null, traceCap = 6000,
          onSolution = null, onStage = null, maxSkip = 0, minCoverage = 0 } = opts;
```

Ngay sau `const solutions = [];` (`solver.js:67`), thêm phần kế toán diện tích:

```js
  // giá trị canh cho ô "đã quyết định bỏ mảnh này"; để trong hàm để không đụng phạm vi gộp chung
  const SKIP = { skip: true };
  const tileArea = cands.map(c => c.tile.w * c.tile.h);
  const totalArea = tileArea.reduce((a, b) => a + b, 0);
  const needArea = minCoverage * W * W;
  let skipsUsed = 0, skippedArea = 0;
```

Thêm cắt tỉa theo độ phủ **ngay trước** nhánh kết thúc — tức sau khối
`if (nodes % 4096 === 0) { … }` và trước `if (depth === cands.length)`:

```js
    // bỏ thêm mảnh nữa thì phần phủ được không còn đủ để giải mã
    if (totalArea - skippedArea < needArea) return;
```

Vị trí này quan trọng. Đặt nó *sau* nhánh kết thúc thì quyết định bỏ mảnh **cuối
cùng** — đúng cái làm `depth` chạm `cands.length` — thoát khỏi kiểm tra, và `search`
sẽ trả về lời giải có độ phủ thấp hơn ngưỡng. Đặt trước thì một dòng bao được cả
trạng thái cuối lẫn trạng thái trung gian, vì khi `depth === cands.length` thì mọi
quyết định đã xong nên `totalArea − skippedArea` chính là diện tích thật sự phủ được.

Thay điều kiện dừng (`solver.js:95-101`) để chỉ gom mảnh đã đặt:

```js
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
```

Thay nhánh bí đường (`solver.js:116`):

```js
    if (pick < 0) return;
    if (best === 0) {
      rec({ k: "dead", i: pick, d: depth });
      if (skipsUsed >= maxSkip) return;
      bestList = [];        // không đặt được ở đâu cả, chỉ còn nước bỏ qua
    }
```

Và ngay sau vòng `for (const c of bestList) { … }` (sau `solver.js:128`), thêm nhánh bỏ qua:

```js
    if (skipsUsed < maxSkip && !stop && solutions.length < maxSolutions) {
      skipsUsed++; skippedArea += tileArea[pick]; placed[pick] = SKIP;
      rec({ k: "skip", i: pick, d: depth });
      recurse(depth + 1);
      placed[pick] = null; skippedArea -= tileArea[pick]; skipsUsed--;
    }
```

Với `maxSkip = 0` thì `needArea` bằng 0, nhánh bỏ qua không bao giờ chạy, và `best === 0` vẫn `return` ngay sau khi ghi `dead` — **đúng từng bước như hôm nay**.

- [ ] **Step 6: Cho phần phát lại hiểu sự kiện mới**

Trong `src/ui/viz.js`, thêm một nhánh vào chuỗi mô tả (`viz.js:109`), ngay trước nhánh `dead`:

```js
          e.k === "skip" ? `bỏ qua mảnh #${e.i + 1} — coi như không thuộc đề` :
```

`vizRedraw` vốn bỏ qua loại sự kiện không nhận ra nên phần vẽ không cần đổi.

- [ ] **Step 7: Chạy test tìm kiếm**

```bash
node tools/build.mjs && node tools/test-search.cjs
```

Kỳ vọng: `0 hỏng`.

- [ ] **Step 8: Chạy toàn bộ test cũ**

```bash
node tools/build.mjs && node tools/test-e2e.cjs && node tools/test-worker.cjs && node tools/test-viz.cjs && node tools/test-known.cjs
```

Kỳ vọng: tất cả xanh, `test-e2e.cjs` vẫn `20/20`.

- [ ] **Step 9: Commit**

```bash
git add src/core/solver.js src/ui/viz.js tools/build.mjs tools/test-search.cjs
git commit -m "feat(search): cho phép bỏ mảnh thừa và chừa chỗ trống"
```

---

### Task 8: `solve` ghép đường chặt với đường nới lỏng

Ráp cả ba lớp. `solve()` thử đường chặt trước; chỉ khi nó thất bại **và** người dùng đã bật chế độ chịu lỗi mới chạy đường nới lỏng.

**Files:**
- Modify: `src/core/solver.js:156-209` (`solve`)
- Test: `tools/test-lossy.cjs` (tạo mới)

**Interfaces:**
- Produces: `solve(tiles, opts)` với `opts` thêm `lossy = false`, `maxSkip = 0`, `minCoverage = 0.5`, `version = 0`
  - Kết quả thêm `lossy: boolean` cho biết đã phải rơi xuống đường nới lỏng hay chưa

- [ ] **Step 1: Viết test thất bại**

Tạo `tools/test-lossy.cjs`:

```js
const L = require(__dirname + '/../dist/qr-core.cjs');
let seed = 2027; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const ri = n => Math.floor(rnd() * n);
let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

function cutSizes(total, parts, ms) {
  const minSeg = Math.max(ms * 3, Math.floor(total / (parts * 3)));
  for (let a = 0; a < 400; a++) {
    const cuts = new Set(); let guard = 0;
    while (cuts.size < parts - 1 && guard++ < 5000) { const p = minSeg + ri(total - 2 * minSeg); if (ms === 1 || p % ms !== 0) cuts.add(p); }
    const pts = [0, ...[...cuts].sort((x, y) => x - y), total];
    const s = pts.slice(1).map((v, i) => v - pts[i]);
    if (s.length === parts && s.every(v => v >= minSeg)) return s;
  }
  const b = Math.floor(total / parts), s = new Array(parts).fill(b); s[parts - 1] += total - b * parts; return s;
}

function paint(q, ms) {
  const W = q.M * ms, px = new Uint8Array(W * W);
  for (let r = 0; r < q.M; r++) for (let c = 0; c < q.M; c++) {
    if (!q.mods[r * q.M + c]) continue;
    for (let dy = 0; dy < ms; dy++) { const row = (r * ms + dy) * W + c * ms; for (let dx = 0; dx < ms; dx++) px[row + dx] = 1; }
  }
  return { W, px };
}

function buildTiles(text, ec, ms, rows, cols) {
  const q = L.makeQR(text, { ec, quiet: 4 });
  const { W, px } = paint(q, ms);
  const colW = cutSizes(W, cols, ms), rowH = cutSizes(W, rows, ms);
  const xs = [0], ys = [0];
  colW.forEach(v => xs.push(xs[xs.length - 1] + v));
  rowH.forEach(v => ys.push(ys[ys.length - 1] + v));
  const tiles = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const w = colW[c], h = rowH[r], b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = px[(ys[r] + y) * W + xs[c] + x];
    const t = ri(8), v = L.applyTransform(b, w, h, t);
    tiles.push({ name: 'm' + tiles.length, w: v.w, h: v.h, bits: v.bits });
  }
  return { tiles, q, W, px, text };
}

/** mảnh nhiễu cùng cỡ module, cùng kích thước với một mảnh thật */
function makeNoise(ms, w, h, tag) {
  const q2 = L.makeQR('NHIEU-' + tag + '-khong-thuoc-de-nay', { ec: 'H', quiet: 4 });
  const p2 = paint(q2, ms);
  const b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    b[y * w + x] = p2.px[((y + 9) % p2.W) * p2.W + ((x + 9) % p2.W)];
  return { name: 'nhieu-' + tag, w, h, bits: b };
}

/* ---- 1. không hồi quy: đề đủ mảnh, không bật cờ, phải y như cũ ---- */
{
  const p = buildTiles('DU-MANH-BINH-THUONG', 'M', 3, 3, 3);
  const res = L.solve(p.tiles, {});
  const b = res.results[0];
  check(b.decoded === p.text && b.errors === 0 && b.erasures === 0, 'đủ mảnh: giải đúng, sạch hoàn toàn');
  check(res.lossy === false, 'đủ mảnh: không được rơi xuống đường nới lỏng');
}

/* ---- 2. thiếu mảnh ---- */
for (const ec of ['Q', 'H']) {
  const p = buildTiles('THIEU-MANH-' + ec, ec, 3, 3, 3);
  let maxHidden = 0;
  for (let k = 1; k <= 4; k++) {
    const kept = p.tiles.slice(0, p.tiles.length - k);
    let res = null;
    try { res = L.solve(kept, { lossy: true, timeoutMs: 30000 }); } catch (e) { res = null; }
    const b = res && res.results[0];
    // khẳng định quan trọng nhất: đọc ra cái gì thì cái đó phải đúng
    check(!b || !b.decoded || b.decoded === p.text, `${ec}: giấu ${k} mảnh không được trả nội dung sai`);
    if (b && b.decoded === p.text) { maxHidden = k; check(b.erasures > 0, `${ec}: giấu ${k} mảnh thì phải có ô bị xoá`); }
  }
  check(maxHidden >= 1, `${ec}: phải giải được khi giấu ít nhất 1 mảnh (giải được tới ${maxHidden})`);
  console.log(`  ${ec}: giấu được tối đa ${maxHidden} mảnh trên 9`);
}

/* ---- 3. thừa mảnh nhiễu ---- */
for (const ec of ['Q', 'H']) {
  const p = buildTiles('THUA-MANH-' + ec, ec, 3, 3, 3);
  for (let j = 1; j <= 2; j++) {
    const withNoise = p.tiles.concat(
      Array.from({ length: j }, (_, i) => makeNoise(3, p.tiles[i].w, p.tiles[i].h, ec + i)));
    let res = null;
    try { res = L.solve(withNoise, { lossy: true, maxSkip: j, timeoutMs: 30000 }); } catch (e) { res = null; }
    const b = res && res.results[0];
    check(!b || !b.decoded || b.decoded === p.text, `${ec}: thêm ${j} mảnh nhiễu không được trả nội dung sai`);
    if (b && b.decoded === p.text)
      check(!b.solution.some(s => s.name.startsWith('nhieu-')),
        `${ec}: thêm ${j} mảnh nhiễu thì mảnh nhiễu không được nằm trong lời giải`);
  }
}

/* ---- 4. vừa thiếu vừa thừa ---- */
{
  const p = buildTiles('THIEU-VA-THUA', 'H', 3, 3, 3);
  const mixed = p.tiles.slice(0, 8).concat([makeNoise(3, p.tiles[0].w, p.tiles[0].h, 'x')]);
  let res = null;
  try { res = L.solve(mixed, { lossy: true, maxSkip: 1, timeoutMs: 30000 }); } catch (e) { res = null; }
  const b = res && res.results[0];
  check(!b || !b.decoded || b.decoded === p.text, 'vừa thiếu vừa thừa: không được trả nội dung sai');
  console.log(`  vừa thiếu vừa thừa: ${b && b.decoded === p.text ? 'giải được' : 'chưa giải được'}`);
}

console.log(`Chịu lỗi đầu-cuối: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
```

- [ ] **Step 2: Chạy test để xác nhận thất bại**

```bash
node tools/build.mjs && node tools/test-lossy.cjs
```

Kỳ vọng: nhóm 1 hỏng ở `res.lossy === false` (`undefined`); nhóm 2-4 hỏng vì `solve` chưa nhận cờ `lossy`.

- [ ] **Step 3: Viết lại phần điều phối của `solve`**

Thay `src/core/solver.js:156-209` — tách thân vòng lặp thành một hàm chạy được hai lần:

```js
export function solve(tiles, opts = {}) {
  const log = opts.log || (() => { });
  const moduleSize = opts.moduleSize || detectModuleSize(tiles);
  log(`Cỡ module: ${moduleSize} px`);
  const wantLossy = !!opts.lossy;
  const minCoverage = typeof opts.minCoverage === "number" ? opts.minCoverage : 0.5;
  const version = opts.version > 0 ? opts.version : 0;

  const attempt = lossy => {
    const geo = detectGeometry(tiles, moduleSize, opts.preferQuiet, { lossy, minCoverage, version });
    log(lossy
      ? `Chế độ chịu lỗi: thử ${geo.options.length} cỡ ảnh khả dĩ`
      : `Ảnh gốc: ${geo.W}×${geo.W} px = ${geo.total} module mỗi cạnh`);
    if (opts.onStage) opts.onStage({ phase: "geometry", W: geo.W, moduleSize, total: geo.total });

    const seamNote = [];
    const tried = [];
    for (const opt of geo.options) {
      log(`Thử QR version ${opt.version} (${opt.size} module) + viền trắng ${opt.quiet} module`
        + (lossy ? ` — các mảnh phủ ${(opt.coverage * 100).toFixed(1)}% ảnh ${opt.W}×${opt.W} px` : ""));
      const tpl = buildTemplate(opt.version, opt.quiet, moduleSize);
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
        const item = { solution: sol, ...a, format: readFormat(a.mods, a.M, opt.quiet, opt.size, a.known) };
        try {
          const d = decodeQR(a.mods, a.M, opt.quiet, a.known);
          item.decoded = d.text; item.errors = d.errors;
          item.erasures = d.erasures; item.margin = d.margin; item.blocks = d.blocks;
        } catch (e) {
          item.decoded = null; item.errors = Infinity; item.erasures = Infinity; item.margin = -Infinity; item.blocks = [];
        }
        built.push(item);
        if (item.errors === 0 && item.erasures === 0) return "stop";
      };
      const res = search(cands, opt.W, moduleSize, Object.assign({}, opts, {
        trace, onSolution, onStage: opts.onStage,
        maxSkip: lossy ? (opts.maxSkip || 0) : 0,
        minCoverage: lossy ? minCoverage : 0
      }));
      log(`  Duyệt ${res.nodes} nhánh, quay lui ${res.backtracks} lần → ${built.length} lời giải khác nhau`
        + (res.timedOut ? " (hết thời gian cho phép)" : ""));
      if (!built.length) { tried.push({ opt, reason: "không ghép kín được" }); continue; }
      built.sort((x, y) => (x.errors - y.errors) || (y.margin - x.margin)
                        || (y.format.score - x.format.score) || (x.format.fmtDist - y.format.fmtDist));
      const clean = built.filter(b => b.errors === 0 && b.erasures === 0).length;
      const readable = built.filter(b => b.decoded !== null).length;
      log(`  ${built.length} lời giải khác nhau; ${readable} giải mã được, ${clean} chắc chắn đúng`);
      const usable = built.filter(b => b.decoded !== null);
      if (usable.length) { built.length = 0; built.push(...usable); }
      return { moduleSize, W: opt.W, alignedOffsets: seamNote[0], version: opt.version, quiet: opt.quiet,
               size: opt.size, results: built, nodes: res.nodes, backtracks: res.backtracks,
               exhausted: res.exhausted, timedOut: res.timedOut, trace, candCounts, lossy };
    }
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
```

- [ ] **Step 4: Chạy test chịu lỗi**

```bash
node tools/build.mjs && node tools/test-lossy.cjs
```

Kỳ vọng: `0 hỏng`, và in ra số mảnh giấu được tối đa cho mức Q và H. Ghi lại con số này — sẽ đưa vào README ở Task 12.

- [ ] **Step 5: Chạy toàn bộ test cũ**

```bash
node tools/build.mjs && node tools/test-e2e.cjs && node tools/test-worker.cjs && node tools/test-viz.cjs && node tools/test-reassembly.cjs && node tools/test-versions.cjs && node tools/test-known.cjs && node tools/test-search.cjs && node tools/test-geometry.cjs && node tools/test-format.cjs && node tools/test-erasure.cjs
```

Kỳ vọng: tất cả xanh, `test-e2e.cjs` vẫn `20/20`.

- [ ] **Step 6: Commit**

```bash
git add src/core/solver.js tools/test-lossy.cjs
git commit -m "feat(solve): đường chặt trước, rơi xuống đường chịu lỗi khi cần"
```

---

### Task 9: Worker mang mặt nạ về luồng giao diện

Worker xoá `result.px` vì quá nặng. Phải xoá `pxKnown` tương tự nhưng **giữ** `known` — nó ở độ phân giải module, `M×M`, rất nhẹ.

**Files:**
- Modify: `src/worker.js:11`
- Modify: `src/ui/solve.js:35` (bản sao `WORKER_GLUE`)
- Test: `tools/test-worker.cjs` (chạy lại, không sửa)

**Interfaces:**
- Consumes: `solve()` trả `results[i].known` (Task 4)
- Produces: thông điệp `done` mang `results[i].known`, không mang `px`/`pxKnown`

- [ ] **Step 1: Sửa `src/worker.js`**

Đổi dòng `src/worker.js:11`:

```js
    for (const r of res.results) { delete r.px; delete r.pxKnown; }   // ảnh pixel quá nặng để gửi qua lại
```

- [ ] **Step 2: Sửa bản sao trong `src/ui/solve.js`**

Đổi dòng `src/ui/solve.js:35` bên trong chuỗi `WORKER_GLUE`:

```js
    for (const r of res.results) { delete r.px; delete r.pxKnown; }
```

- [ ] **Step 3: Kiểm tra hai bản đã khớp nhau**

```bash
node tools/build.mjs && node tools/test-worker.cjs
```

Kỳ vọng: xanh. `test-worker.cjs` chạy đúng bản `WORKER_GLUE` lấy ra từ HTML đã gộp.

- [ ] **Step 4: Xác nhận `known` thật sự đi qua được worker**

```bash
node -e "
const fs=require('fs'), vm=require('vm');
const page=fs.readFileSync('dist/ban-ghep-qr.html','utf8');
const parts=page.split(/<script[^>]*>/).slice(1).map(x=>x.split('</script>')[0]);
const CORE=parts[0], glue=parts[1].match(/const WORKER_GLUE = \\\`([\s\S]*?)\\\`;/)[1];
const msgs=[]; const ws={console,TextEncoder,TextDecoder,self:{postMessage:m=>msgs.push(m),onmessage:null}};
ws.self.self=ws.self; vm.createContext(ws); vm.runInContext(CORE+'\n'+glue,ws);
const q=ws.makeQR('KIEM-TRA-KNOWN-QUA-WORKER',{ec:'M',quiet:4});
const ms=3,W=q.M*ms,px=new Uint8Array(W*W);
for(let r=0;r<q.M;r++)for(let c=0;c<q.M;c++){if(!q.mods[r*q.M+c])continue;
  for(let dy=0;dy<ms;dy++){const row=(r*ms+dy)*W+c*ms;for(let dx=0;dx<ms;dx++)px[row+dx]=1;}}
const xs=[0,25,47,W],ys=[0,25,47,W],tiles=[];
for(let r=0;r<3;r++)for(let c=0;c<3;c++){
  const w=xs[c+1]-xs[c],h=ys[r+1]-ys[r],b=new Uint8Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)b[y*w+x]=px[(ys[r]+y)*W+xs[c]+x];
  const v=ws.applyTransform(b,w,h,(r*3+c)%8); tiles.push({name:'m'+tiles.length,w:v.w,h:v.h,bits:v.bits});}
ws.self.onmessage({data:{tiles,opts:{}}});
const done=msgs.find(m=>m.type==='done');
const b=done.res.results[0];
console.log('px đã xoá:', b.px===undefined, '| pxKnown đã xoá:', b.pxKnown===undefined, '| known còn:', !!b.known, '| giải mã:', b.decoded);
if(b.px!==undefined||b.pxKnown!==undefined||!b.known) process.exit(1);
"
```

Kỳ vọng: `px đã xoá: true | pxKnown đã xoá: true | known còn: true | giải mã: KIEM-TRA-KNOWN-QUA-WORKER`

- [ ] **Step 5: Commit**

```bash
git add src/worker.js src/ui/solve.js
git commit -m "fix(worker): giữ mặt nạ known, bỏ pxKnown khi gửi kết quả"
```

---

### Task 10: Giao diện — ô nhập mới cho chế độ chịu lỗi

**Files:**
- Modify: `index.html:92-105` (khối `Tham số`)
- Modify: `src/ui/solve.js:72-80` (gom `opts`)
- Modify: `tools/build.mjs:76-78` (mảng `REQUIRED`)

**Interfaces:**
- Produces: `opts` gửi vào `solve()` mang thêm `lossy`, `maxSkip`, `version`

- [ ] **Step 1: Thêm ba ô nhập vào `index.html`**

Chèn ngay sau dòng `index.html:95` (ô `quiet`), trước ô `mirror`:

```html
    <div class="field"><label for="ver">Version</label><input id="ver" type="number" min="0" max="40" value="0" placeholder="tự động"></div>
    <div class="field"><label for="lossy" title="Bật khi ảnh mảnh có thể bị thiếu, hoặc có mảnh không thuộc đề lẫn vào. Tắt thì chạy nhanh hơn và lời giải chắc chắn hơn.">Đề có thể thiếu/thừa mảnh</label><input id="lossy" type="checkbox"></div>
    <div class="field"><label for="skip">Tối đa mảnh bỏ qua</label><input id="skip" type="number" min="0" max="8" value="0"></div>
```

- [ ] **Step 2: Gom ba giá trị đó vào `opts`**

Thay `src/ui/solve.js:72-80`:

```js
  const opts = {
    allowMirror: $("mirror").checked,
    tolerance: Math.max(0, +$("tol").value) / 100,
    maxSolutions: Math.max(1, +$("cap").value),
    timeoutMs: Math.max(0, +$("tmo").value) * 1000,
    trace: $("viz").checked,
    lossy: $("lossy").checked,
    maxSkip: Math.max(0, +$("skip").value)
  };
  if (+$("mod").value > 0) opts.moduleSize = +$("mod").value;
  if (+$("quiet").value >= 0) opts.preferQuiet = +$("quiet").value;
  if (+$("ver").value > 0) opts.version = +$("ver").value;
```

- [ ] **Step 3: Báo cho người dùng khi đã phải nới lỏng**

Trong `src/ui/solve.js`, thêm vào đầu thân hàm `finish` (ngay sau `src/ui/solve.js:86`):

```js
    if (res.lossy)
      log("Đã phải dùng chế độ chịu lỗi: bản ghép có vùng chưa biết, nội dung đọc ra dựa một phần vào khả năng sửa lỗi của QR. Hãy xem mục Độ chắc chắn.", "err");
```

- [ ] **Step 4: Bắt bộ gộp canh các id mới**

Thay `tools/build.mjs:76-78`:

```js
const REQUIRED = ['tabbar', 'pane-forge', 'pane-solve', 'buildPuzzle', 'makeZip', 'cutSizes',
  'makeQR', 'decodeQR', 'rsDecodeBlock', 'function solve', 'latticePhase', 'vizSetup',
  'runSolve', 'initTabs', '__QR_CORE_SRC__', 'id="viz"', 'id="cancel"', 'id="tmo"', 'id="vizrange"',
  'id="ver"', 'id="lossy"', 'id="skip"'];
```

- [ ] **Step 5: Build và kiểm tra bằng mắt**

```bash
node tools/build.mjs && python3 -m http.server 8000
```

Mở `http://localhost:8000`, vào tab **Giải đề**. Kỳ vọng: ba ô mới hiện ra trong khối Tham số, `Đề có thể thiếu/thừa mảnh` mặc định tắt. Tạo một đề bình thường ở tab Tạo đề, đưa vào bàn ghép, bấm Ghép lại — kết quả và tốc độ không khác trước.

- [ ] **Step 6: Chạy test**

```bash
node tools/build.mjs && node tools/test-worker.cjs && node tools/test-viz.cjs
```

Kỳ vọng: xanh.

- [ ] **Step 7: Commit**

```bash
git add index.html src/ui/solve.js tools/build.mjs
git commit -m "feat(ui): ô nhập version, chế độ chịu lỗi và hạn mức bỏ mảnh"
```

---

### Task 11: Giao diện — vẽ vùng chưa biết và độ chắc chắn

Hiện vùng do Reed–Solomon đoán ra trông **giống hệt** mảnh thật. Đây chính là cái bẫy mà `README.md` đang phải cảnh báo bằng chữ.

**Files:**
- Modify: `index.html:149-157` (bảng thông số)
- Modify: `src/ui/render.js:6-15` (`modsToCanvas`), `src/ui/render.js:17-78` (`render`), `src/ui/render.js:101-105` (tải PNG)
- Modify: `tools/build.mjs:76-78` (`REQUIRED`)

**Interfaces:**
- Consumes: `results[i].known`, `.erasures`, `.margin` (Task 4, Task 9)
- Produces: `modsToCanvas(mods, M, scale, known = null) → HTMLCanvasElement`

- [ ] **Step 1: Thêm hai dòng vào bảng thông số**

Chèn vào `index.html` ngay sau dòng `<div><dt>Ô phải sửa lỗi</dt><dd id="r-err">—</dd></div>` (`index.html:156`):

```html
      <div><dt>Ô chưa biết</dt><dd id="r-unknown">—</dd></div>
      <div><dt>Độ chắc chắn</dt><dd id="r-conf">—</dd></div>
```

- [ ] **Step 2: Cho `modsToCanvas` vẽ ô caro**

Thay `src/ui/render.js:6-15`:

```js
const CONF_KHA_CHAC = 4;   // biên dư tối thiểu để còn đủ chỗ kiểm chứng kết quả

export function modsToCanvas(mods, M, scale, known = null) {
  const c = document.createElement("canvas");
  c.width = c.height = M * scale;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  for (let r = 0; r < M; r++) for (let col = 0; col < M; col++) {
    const x = col * scale, y = r * scale;
    if (known && !known[r * M + col]) {
      // ô chưa biết: caro xám để phân biệt hẳn với module trắng thật
      const half = Math.max(1, scale >> 1);
      ctx.fillStyle = "#C9CFC6"; ctx.fillRect(x, y, scale, scale);
      ctx.fillStyle = "#EDF0EB";
      ctx.fillRect(x, y, half, half);
      ctx.fillRect(x + half, y + half, scale - half, scale - half);
      continue;
    }
    if (mods[r * M + col]) { ctx.fillStyle = "#000"; ctx.fillRect(x, y, scale, scale); }
  }
  return c;
}
```

- [ ] **Step 3: Truyền mặt nạ vào lúc vẽ và điền hai dòng mới**

Trong `src/ui/render.js`, đổi dòng dựng canvas (`render.js:21`):

```js
  const cv = modsToCanvas(b.mods, b.M, scale, b.known);
```

Thêm ngay sau dòng điền `r-err` (`render.js:47`):

```js
  const unknown = b.known ? b.known.reduce((s, v) => s + (v ? 0 : 1), 0) : 0;
  $("r-unknown").textContent = unknown ? `${unknown} ô` : "0";
  const conf = !dec0(b) ? null
    : (b.errors === 0 && b.erasures === 0) ? "chắc chắn"
    : (b.margin >= CONF_KHA_CHAC) ? "khá chắc" : "mong manh";
  $("r-conf").innerHTML = conf === null ? "—"
    : conf === "chắc chắn" ? '<span class="tag good" title="Không phải sửa ô nào và không có ô nào phải đoán. Nội dung này chắc chắn đúng.">chắc chắn</span>'
    : conf === "khá chắc" ? `<span class="tag" title="Reed–Solomon đã phải bù cho một phần dữ liệu, nhưng vẫn còn ${b.margin} ký hiệu dư để kiểm chứng kết quả.">khá chắc</span>`
    : `<span class="tag bad" title="Reed–Solomon đã dùng gần cạn khả năng sửa lỗi, chỉ còn ${b.margin} ký hiệu dư. Nội dung đọc ra có thể sai.">mong manh</span>`;
```

Và thêm hàm trợ giúp ngay trên `export function render()` (`render.js:17`):

```js
const dec0 = b => b && b.decoded !== null && b.decoded !== undefined;
```

- [ ] **Step 4: Cảnh báo khi độ chắc chắn thấp**

Thay khối `decnote` `src/ui/render.js:69-76`:

```js
  if (dec && b.margin !== undefined && b.margin < CONF_KHA_CHAC && b.erasures > 0) {
    $("decnote").textContent = `Bản ghép có ${unknown} ô chưa biết và chỉ còn ${b.margin} ký hiệu dư để kiểm chứng. `
      + "Reed–Solomon đã bù phần thiếu, nhưng ở mức dư thấp như vậy nội dung đọc ra có thể sai. Hãy tìm thêm mảnh còn thiếu.";
  } else if (dec && n > 1) {
    const distinct = new Set(state.decoded.filter(Boolean));
    $("decnote").textContent = distinct.size === 1
      ? "Nhiều cách ghép cùng hợp lệ về hình học nhưng đều cho ra một nội dung — nội dung này chắc chắn đúng."
      : "Các lời giải cho ra nội dung khác nhau; hãy xem qua từng lời giải.";
  } else if (dec && b.erasures > 0) {
    $("decnote").textContent = `Bản ghép có ${unknown} ô chưa biết, được Reed–Solomon bù lại. Còn ${b.margin} ký hiệu dư để kiểm chứng nên nội dung này đáng tin.`;
  } else if (dec && errs > 0) {
    $("decnote").textContent = `Mã đọc được nhờ sửa ${errs} ô sai. Nếu bạn tin các mảnh đều nguyên vẹn thì con số này nên bằng 0 — khác 0 nghĩa là bản ghép có thể chưa chuẩn.`;
  } else $("decnote").textContent = "";
```

Và đổi điều kiện nhãn `badge` (`render.js:78`) để chỉ xác nhận khi thật sự chắc chắn:

```js
  $("badge").innerHTML = dec && b.errors === 0 && !b.erasures ? '<span class="tag good">đã xác nhận</span>' : "";
```

- [ ] **Step 5: PNG có caro, SVG thì không**

Đổi dòng tải PNG (`render.js:103`):

```js
    const cv = modsToCanvas(b.mods, b.M, 8, b.known);
```

Phần tải SVG **giữ nguyên** — file đó để đem đi quét nên phải là QR sạch, không caro.

- [ ] **Step 6: Bắt bộ gộp canh id mới**

Thay `tools/build.mjs:76-78`:

```js
const REQUIRED = ['tabbar', 'pane-forge', 'pane-solve', 'buildPuzzle', 'makeZip', 'cutSizes',
  'makeQR', 'decodeQR', 'rsDecodeBlock', 'function solve', 'latticePhase', 'vizSetup',
  'runSolve', 'initTabs', '__QR_CORE_SRC__', 'id="viz"', 'id="cancel"', 'id="tmo"', 'id="vizrange"',
  'id="ver"', 'id="lossy"', 'id="skip"', 'id="r-unknown"', 'id="r-conf"'];
```

- [ ] **Step 7: Kiểm tra bằng mắt**

```bash
node tools/build.mjs && python3 -m http.server 8000
```

Trên `http://localhost:8000`: tạo đề 3×3, tải ZIP, giải nén, **xoá bớt một file mảnh**, thả 8 mảnh còn lại vào bàn ghép, bật `Đề có thể thiếu/thừa mảnh`, bấm Ghép lại.

Kỳ vọng: ra đúng nội dung, vùng thiếu hiện **ô caro xám**, `Ô chưa biết` khác 0, `Độ chắc chắn` hiện `khá chắc` hoặc `mong manh`, và khung nội dung có dòng cảnh báo.

Rồi thả đủ 9 mảnh, tắt cờ, bấm lại: không còn caro, `Ô chưa biết` bằng 0, `Độ chắc chắn` là `chắc chắn`, nhãn `đã xác nhận` hiện lên.

- [ ] **Step 8: Chạy test**

```bash
node tools/build.mjs && node tools/test-viz.cjs && node tools/test-worker.cjs
```

Kỳ vọng: xanh.

- [ ] **Step 9: Commit**

```bash
git add index.html src/ui/render.js tools/build.mjs
git commit -m "feat(ui): vẽ vùng chưa biết bằng ô caro, hiện độ chắc chắn"
```

---

### Task 12: Xưởng tạo đề sinh đề thiếu và thừa mảnh, dọn dẹp

Phần tối thiểu của nhóm C: cần có để người dùng tự dựng được đề thử chế độ chịu lỗi mà không phải xoá file bằng tay.

**Files:**
- Modify: `index.html:56-58` (khối tuỳ chọn xưởng)
- Modify: `src/ui/forge.js:41-84` (`buildPuzzle`), `src/ui/forge.js:97-117` (`showPuzzle`), `src/ui/forge.js:133-148` (nút ngẫu nhiên)
- Modify: `tools/build.mjs:76-78` (`REQUIRED`)
- Modify: `package.json` (khai `pngjs`, sửa `npm test`)
- Modify: `README.md` (mục Giới hạn đã biết)

**Interfaces:**
- Consumes: `makeQR`, `applyTransform` (đã có)
- Produces: `forge.puzzle` thêm `hidden: tile[]` (mảnh bị giấu) và `noise: tile[]` (mảnh nhiễu)

- [ ] **Step 1: Thêm hai ô nhập vào `index.html`**

Chèn ngay sau dòng `gshuffle` (`index.html:56`), trước thẻ `<p class="hint" id="ghint">`:

```html
      <div class="field"><label for="ghide">Giấu bớt N mảnh</label><input id="ghide" type="number" min="0" max="8" value="0"></div>
      <div class="field"><label for="gnoise">Thêm N mảnh nhiễu</label><input id="gnoise" type="number" min="0" max="8" value="0"></div>
```

- [ ] **Step 2: Sinh mảnh nhiễu và giấu mảnh trong `buildPuzzle`**

Trong `src/ui/forge.js`, thay đoạn từ dòng gán `nT` tới dòng `return` của `buildPuzzle` (`forge.js:69-83`):

```js
  const nT = +$("gxform").value;
  const tiles = [];
  for (let ri = 0; ri < rows; ri++) for (let ci = 0; ci < cols; ci++) {
    const w = colW[ci], h = rowH[ri], b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = px[(ys[ri] + y) * W + xs[ci] + x];
    const t = nT === 1 ? 0 : rndInt(nT);
    const v = applyTransform(b, w, h, t);
    tiles.push({ w: v.w, h: v.h, bits: v.bits, truth: { col: ci + 1, row: ri + 1, t } });
  }

  // mảnh nhiễu: cắt từ một QR khác nhưng cùng cỡ module, nếu khác cỡ thì bàn ghép loại được ngay
  const nNoise = Math.min(Math.max(0, +$("gnoise").value), tiles.length);
  const noise = [];
  if (nNoise > 0) {
    const q2 = makeQR(`NHIEU-${Date.now().toString(36)}`, { ec: "H", quiet: 4 });
    const W2 = q2.M * moduleSize, px2 = new Uint8Array(W2 * W2);
    for (let r = 0; r < q2.M; r++) for (let c = 0; c < q2.M; c++) {
      if (!q2.mods[r * q2.M + c]) continue;
      for (let dy = 0; dy < moduleSize; dy++) {
        const row = (r * moduleSize + dy) * W2 + c * moduleSize;
        for (let dx = 0; dx < moduleSize; dx++) px2[row + dx] = 1;
      }
    }
    for (let k = 0; k < nNoise; k++) {
      const src = tiles[k % tiles.length], w = src.w, h = src.h;
      const b = new Uint8Array(w * h);
      const ox = rndInt(Math.max(1, W2 - w)), oy = rndInt(Math.max(1, W2 - h));
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
        b[y * w + x] = px2[((oy + y) % W2) * W2 + ((ox + x) % W2)];
      noise.push({ w, h, bits: b, truth: null });
    }
  }

  // giấu bớt mảnh
  const nHide = Math.min(Math.max(0, +$("ghide").value), tiles.length - 1);
  const hidden = [];
  for (let k = 0; k < nHide; k++) hidden.push(tiles.splice(rndInt(tiles.length), 1)[0]);

  const out = tiles.concat(noise);
  if ($("gshuffle").checked)
    for (let i = out.length - 1; i > 0; i--) { const j = rndInt(i + 1);[out[i], out[j]] = [out[j], out[i]]; }
  out.forEach((t, i) => t.name = `manh-${String(i + 1).padStart(2, "0")}.png`);

  const alignedCuts = [...xs.slice(1, -1), ...ys.slice(1, -1)].filter(p => p % moduleSize === 0).length;
  return { qr, px, W, moduleSize, tiles: out, hidden, noise, colW, rowH, alignedCuts, rows, cols };
```

- [ ] **Step 3: Nhắc người dùng bật chế độ chịu lỗi**

Trong `src/ui/forge.js`, thay khối gán `ghint` (`forge.js:113-115`):

```js
  const lossyNote = (f.hidden.length || f.noise.length)
    ? ` Đã giấu ${f.hidden.length} mảnh và thêm ${f.noise.length} mảnh nhiễu — bên bàn ghép phải bật “Đề có thể thiếu/thừa mảnh”`
      + (f.noise.length ? ` và đặt “Tối đa mảnh bỏ qua” ít nhất ${f.noise.length}` : "") + "."
    : "";
  $("ghint").innerHTML = (f.alignedCuts === 0
    ? "Mọi đường cắt đều xuyên qua module — bài này giải được chắc chắn."
    : `<strong>${f.alignedCuts}</strong> đường cắt trùng biên module — bài có thể có nhiều lời giải khác nhau.`) + lossyNote;
```

- [ ] **Step 4: Ghi thông tin mới vào file kèm trong ZIP**

Trong `src/ui/forge.js`, thêm hai dòng vào chuỗi `info` của nút `gzip` (sau dòng `Lưới cắt:`, `forge.js:174`):

```js
  Số mảnh trong gói: ${f.tiles.length} (${f.tiles.length - f.noise.length} thật + ${f.noise.length} nhiễu)
  Số mảnh đã bị giấu: ${f.hidden.length}
```

- [ ] **Step 5: Cho nút "Ngẫu nhiên toàn bộ" đặt lại hai ô mới**

Trong `src/ui/forge.js`, thêm vào thân hàm của nút `grandom`, ngay trước `$("gmake").click()` (`forge.js:147`):

```js
    $("ghide").value = 0;
    $("gnoise").value = 0;
```

- [ ] **Step 6: Bắt bộ gộp canh id mới**

Thay `tools/build.mjs:76-78`:

```js
const REQUIRED = ['tabbar', 'pane-forge', 'pane-solve', 'buildPuzzle', 'makeZip', 'cutSizes',
  'makeQR', 'decodeQR', 'rsDecodeBlock', 'function solve', 'latticePhase', 'vizSetup',
  'runSolve', 'initTabs', '__QR_CORE_SRC__', 'id="viz"', 'id="cancel"', 'id="tmo"', 'id="vizrange"',
  'id="ver"', 'id="lossy"', 'id="skip"', 'id="r-unknown"', 'id="r-conf"', 'id="ghide"', 'id="gnoise"'];
```

- [ ] **Step 7: Sửa `npm test` và khai `pngjs`**

`npm test` hiện trỏ tới `tools/test-core.cjs` và `tools/test-solver.cjs` — hai file không tồn tại. Thay `package.json`:

```json
{
  "name": "qr-jigsaw",
  "version": "1.0.0",
  "type": "module",
  "private": true,
  "scripts": {
    "build": "node tools/build.mjs",
    "test": "node tools/build.mjs && node tools/test-erasure.cjs && node tools/test-format.cjs && node tools/test-known.cjs && node tools/test-geometry.cjs && node tools/test-search.cjs && node tools/test-lossy.cjs && node tools/test-e2e.cjs && node tools/test-worker.cjs && node tools/test-viz.cjs && node tools/test-reassembly.cjs && node tools/test-versions.cjs"
  },
  "devDependencies": {
    "pngjs": "^7.0.0"
  }
}
```

- [ ] **Step 8: Chạy toàn bộ bộ test qua `npm test`**

```bash
npm i -D pngjs && npm test
```

Kỳ vọng: tất cả xanh, mã thoát 0.

- [ ] **Step 9: Kiểm tra bằng mắt vòng đầy-cuối**

```bash
node tools/build.mjs && python3 -m http.server 8000
```

Trên `http://localhost:8000`, tab **Tạo đề**: đặt `Số hàng` 3, `Số cột` 3, `Giấu bớt N mảnh` = 1, `Thêm N mảnh nhiễu` = 1 → **Tạo & cắt** → xem dòng gợi ý có nhắc bật chế độ chịu lỗi → **Đưa vào bàn ghép**.

Tab **Giải đề**: bật `Đề có thể thiếu/thừa mảnh`, đặt `Tối đa mảnh bỏ qua` = 1, **Ghép lại**.

Kỳ vọng: giải ra đúng nội dung đã nhập, vùng của mảnh bị giấu hiện ô caro xám, mảnh nhiễu không xuất hiện trong Bản đồ ghép, `Độ chắc chắn` không phải `chắc chắn`.

- [ ] **Step 10: Cập nhật `README.md`**

Thay mục `## Giới hạn đã biết` bằng:

```markdown
## Thiếu mảnh, thừa mảnh

Bật “Đề có thể thiếu/thừa mảnh” bên bàn ghép để giải cả khi thiếu mảnh hoặc có mảnh
lạ lẫn vào. Vùng không mảnh nào phủ được đánh dấu là **chưa biết** và giao cho
Reed–Solomon bù lại — với `nsym` ký hiệu chẵn lẻ, RS bù được tới `nsym` ô đã biết vị
trí, gấp đôi so với `nsym/2` ô sai không biết vị trí.

Trên ảnh kết quả, vùng chưa biết vẽ bằng **ô caro xám** để phân biệt với module trắng
thật. Mục “Độ chắc chắn” cho biết còn bao nhiêu dư để kiểm chứng: `chắc chắn` là
không phải sửa gì và không phải đoán gì; `mong manh` nghĩa là RS đã dùng gần cạn khả
năng và nội dung đọc ra có thể sai.

Đề đủ mảnh vẫn đi đường cũ — cùng tốc độ, cùng kết quả.

## Giới hạn đã biết

Nếu mọi đường cắt rơi đúng vào biên module thì ràng buộc số 4 biến mất và bài có thể
có hàng nghìn cách ghép hợp lệ như nhau. Trang sẽ cảnh báo. Kiểu cắt mặc định của
xưởng tạo đề được thiết kế để không bao giờ tạo ra tình huống đó.

Cho phép chừa chỗ trống cũng làm yếu ràng buộc số 4: nó chỉ hoạt động khi hai mảnh
thật sự kề nhau, nên càng nhiều lỗ trống thì tìm kiếm càng chậm và càng dễ ra nhiều
lời giải.
```

Sau đó thay mục `## Test` bằng:

```markdown
## Test

```bash
npm i -D pngjs     # ba file test cuối cần tới
npm test           # build rồi chạy tất cả
```

Chạy lẻ từng file cũng được — nhớ `node tools/build.mjs` trước, vì mọi test đều nạp
bản đã gộp:

```bash
node tools/test-erasure.cjs      # Reed–Solomon bù ô đã biết vị trí, ở mức khối và mức cả mã
node tools/test-format.cjs       # đọc format info từ các bit còn lại
node tools/test-known.cjs        # đề đủ mảnh thì mặt nạ phải toàn 1
node tools/test-geometry.cjs     # suy cỡ ảnh khi thiếu mảnh
node tools/test-search.cjs       # bỏ qua mảnh nhiễu
node tools/test-lossy.cjs        # đầu-cuối: giấu mảnh, thêm mảnh nhiễu
node tools/test-e2e.cjs          # tạo → cắt lệch → xoay/lật → ghép → giải mã
node tools/test-viz.cjs          # khung cuối của phần phát lại khớp ảnh gốc
node tools/test-worker.cjs       # đúng đoạn mã chạy trong Worker
node tools/test-reassembly.cjs   # ghép lại ảnh đã cắt, nhiều lưới và tỉ lệ
node tools/test-versions.cjs     # QR do bộ mã hoá khác sinh, nhiều version
node tools/solve-folder.cjs DIR  # giải một thư mục ảnh mảnh từ dòng lệnh
```
```

Thay số liệu ngưỡng thật lấy từ đầu ra của `test-lossy.cjs` ở Task 8 Step 4 vào mục "Thiếu mảnh, thừa mảnh" nếu muốn nêu con số cụ thể.

- [ ] **Step 11: Cập nhật `CLAUDE.md`**

Trong mục `Tests`, thay danh sách file test bằng danh sách đầy đủ ở trên, và xoá dòng cảnh báo `npm test` is broken — nó đã được sửa ở Step 7. Thêm một dòng vào mục `The solver pipeline`, ngay sau đoạn nói về tiêu chí `errors === 0`:

```markdown
**When pieces are missing, `errors === 0` is not enough.** Uncovered modules are
tracked in a `known` mask and passed to `decodeQR` as Reed–Solomon erasures. After
correction, `margin = min(nsym − 2·errors − erasures)` across blocks says how much
redundancy is left to *verify* the answer with. At `margin === 0` nothing verifies
the result and garbage decodes cleanly. Sort order is `errors` then `margin`.
```

- [ ] **Step 12: Chạy lại toàn bộ và commit**

```bash
npm test
```

Kỳ vọng: tất cả xanh.

```bash
git add index.html src/ui/forge.js tools/build.mjs package.json README.md CLAUDE.md
git commit -m "feat(forge): giấu mảnh và thêm mảnh nhiễu; dọn npm test và tài liệu"
```

---

## Tự soát lại kế hoạch

**Bao phủ spec** — đối chiếu từng mục:

| Mục spec | Task |
|----------|------|
| §5.1 mang "chưa biết" đi xuyên pipeline | Task 3 (decoder), Task 4 (assemble) |
| §5.2 format info | Task 2 |
| §5.3 Reed–Solomon erasure, cả đường hỗn hợp | Task 1 |
| §5.4 biên dư | Task 3 |
| §6 hình học nới lỏng | Task 5 (detectGeometry), Task 6 (candidateOffsets) |
| §7 tìm kiếm bỏ mảnh | Task 7 |
| §7.1 xếp hạng và dừng sớm | Task 4 |
| §8.1 ô nhập bàn ghép | Task 10 |
| §8.2 bảng thông số | Task 11 |
| §8.3 vẽ vùng chưa biết | Task 11 |
| §8.4 truyền `known` qua Worker | Task 9 |
| §8.5 xưởng tạo đề | Task 12 |
| §9.1 `test-erasure.cjs` | Task 1, Task 3 |
| §9.2 `test-lossy.cjs` | Task 8 |
| §9.3 không hồi quy | Bước chạy test cũ ở cuối mọi Task |
| §9.4 bẫy bộ gộp | Task 1, 7, 10, 11, 12 (`REQUIRED`, `module.exports`) |
| §4 đường chặt trước | Task 8 |

Không còn mục nào chưa có Task.

**Nhất quán tên gọi** — `known`, `pxKnown`, `erasures`, `margin`, `blocks`, `fmtDist`, `knownBits`, `lossy`, `maxSkip`, `minCoverage`, `coverage` được dùng thống nhất từ Task 1 tới Task 12. `assemble` trả `known` (Task 4); `decodeQR` nhận tham số tên `known` (Task 3); `readFormat` nhận tham số tên `known` (Task 2); giao diện đọc `b.known` (Task 11) — khớp.

**Thứ tự phụ thuộc** — Task 3 cần Task 1 và 2; Task 4 cần Task 3; Task 8 cần Task 4, 5, 6, 7; Task 11 cần Task 9. Thứ tự đánh số đã tôn trọng hết.
