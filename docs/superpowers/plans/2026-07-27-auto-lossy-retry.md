# Tự bật chế độ chịu lỗi rồi giải lại — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khi bộ giải fail mà ô "Đề có thể thiếu/thừa mảnh" chưa bật, UI tự bật rồi chạy lại đúng một lần; nếu lượt chịu lỗi vẫn thua mà "Tối đa mảnh bỏ qua" = 0 thì gợi ý tăng nó.

**Architecture:** Toàn bộ thay đổi nằm trong `src/ui/solve.js` — tách đường lỗi *của bộ giải* (worker post `type:"error"` + `catch` luồng chính) thành `failSolve`; lỗi spawn worker (`w.onerror`) vẫn đi qua `fail` cũ, không retry. Chống lặp tự nhiên: lượt retry đọc checkbox đã tick nên `opts.lossy = true`. Core, `src/worker.js`, `WORKER_GLUE`, `tools/build.mjs` không đổi; không so khớp chuỗi lỗi ở đâu cả.

**Tech Stack:** Vanilla JS (không dependency runtime), test Node thuần kiểu fake-DOM + `vm` như `tools/test-forge.cjs`.

**Spec:** `docs/superpowers/specs/2026-07-27-auto-lossy-retry-design.md`

## Global Constraints

- Chuỗi hiển thị cho user và comment nguồn viết tiếng Việt, dùng ngoặc kép cong `“ ”` như code hiện có.
- `src/ui/solve.js` nằm trong bundle regex-strip: import phải một dòng bắt đầu cột 0 kết thúc `;`, không thêm tên top-level mới (tránh đụng scope chung của bundle), không đổi tên `initSolve`/id phần tử nào (mảng `REQUIRED` trong `tools/build.mjs` đang assert chúng).
- Không sửa: `src/core/*`, `src/worker.js`, chuỗi `WORKER_GLUE`, `tools/build.mjs`.
- Mọi test chạy trên `dist/qr-core.cjs` → **luôn `node tools/build.mjs` trước khi chạy test**.
- Test file mới là `tools/*.cjs` (CommonJS, không qua bundler), tự `process.exit(1)` khi hỏng.
- Commit message tiếng Việt kiểu `feat(solve): …`, kết thúc bằng trailer `Claude-Session: https://claude.ai/code/session_01WAyhbt78GdvWhUabaYFHci`.

---

### Task 1: Tự bật rồi chạy lại + test 2 ca đầu + nối npm test + doc

**Files:**
- Create: `tools/test-autolossy.cjs`
- Modify: `src/ui/solve.js` (hàm `runSolve` ~dòng 68, nhánh worker ~dòng 118, nhánh luồng chính ~dòng 126, `initSolve` ~dòng 132)
- Modify: `package.json:8` (chuỗi script `test`)
- Modify: `CLAUDE.md` (mục "Lossy mode" + danh sách lệnh test)

**Interfaces:**
- Consumes: `solve()` từ `dist/qr-core.cjs`; helper `$`/`state`/`log`/`resetLog` do sandbox test cấp (vai trò của `src/ui/state.js`).
- Produces: `runSolve(retryNote)` — tham số mới tùy chọn, chuỗi log lý-do-chạy-lại; `failSolve(msg)` closure nội bộ `runSolve`, trả về Promise của lượt retry (hoặc `undefined`). Task 2 sửa tiếp `failSolve` này.

- [ ] **Step 1: Viết test fail — `tools/test-autolossy.cjs`**

Hai ca: (1) thiếu 1 mảnh, checkbox tắt → phải tự bật + giải đúng; (2) đủ mảnh → tuyệt đối không retry. Helper dựng đề chép từ `tools/test-lossy.cjs` (mỗi test file tự chứa, không import chéo). Lưu ý `strip` phải thay `/*BUNDLE:NULL*/…/*:BUNDLE*/` bằng `null` (bắt chước bundler) vì `import.meta` là lỗi cú pháp ngoài module; nhờ vậy `WORKER_URL = null` và sandbox không có `Blob` → spawn worker fail → ép đường giải trên luồng chính.

```js
// Tự bật “Đề có thể thiếu/thừa mảnh” rồi giải lại khi bộ giải bó tay mà cờ chưa bật.
// VM-load src/ui/solve.js với DOM giả lập, ép đường giải trên luồng chính (không Worker).
const fs = require('fs'), vm = require('vm'), L = require(__dirname + '/../dist/qr-core.cjs');

const strip = src => src.replace(/^import\s[^\n]*?;\s*$/gm, '')
                        .replace(/^export\s+(function|const|let|class|async)\b/gm, '$1')
                        .replace(/\/\*BUNDLE:NULL\*\/[\s\S]*?\/\*:BUNDLE\*\//, 'null');
const solveSrc = strip(fs.readFileSync(__dirname + '/../src/ui/solve.js', 'utf8'));

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

/* ---- DOM giả lập vừa đủ cho runSolve()/initSolve() ---- */
const mkNode = () => ({
  className: '', title: '', textContent: '', innerHTML: '', hidden: false, disabled: false,
  checked: false, value: 0, children: [],
  addEventListener(t, f) { (this.handlers || (this.handlers = {}))[t] = f; }
});
let els = {};
const $ = id => els[id] || (els[id] = mkNode());
const logs = [];
const sandbox = {
  console, Date, performance, setTimeout, window: {},
  solve: L.solve,
  $, state: { tiles: [], res: null, decoded: [], idx: 0, showSeams: false },
  log: m => logs.push(String(m)), resetLog() { },
  render() { }, modsToCanvas() { }, vizSetup() { }
};
vm.createContext(sandbox);
vm.runInContext(solveSrc + '\nglobalThis.__init = initSolve;', sandbox);

/* ---- dựng đề: chép từ tools/test-lossy.cjs ---- */
let seed = 2027; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const ri = n => Math.floor(rnd() * n);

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

/** mảnh nhiễu cùng cỡ module, cùng kích thước với một mảnh thật (dùng ở ca 3, Task 2) */
function makeNoise(ms, w, h, tag) {
  const q2 = L.makeQR('NHIEU-' + tag + '-khong-thuoc-de-nay', { ec: 'H', quiet: 4 });
  const p2 = paint(q2, ms);
  const b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    b[y * w + x] = p2.px[((y + 9) % p2.W) * p2.W + ((x + 9) % p2.W)];
  return { name: 'nhieu-' + tag, w, h, bits: b };
}

/* ---- một lượt bấm Ghép với DOM mới tinh ---- */
function freshRun({ tiles, lossyOn = false, skip = 0, tmo = 30 }) {
  els = {}; logs.length = 0;
  sandbox.state.tiles = tiles; sandbox.state.res = null; sandbox.state.decoded = [];
  $('mirror').checked = true;  $('viz').checked = false;  $('lossy').checked = lossyOn;
  $('tol').value = 0;  $('cap').value = 2000;  $('tmo').value = tmo;
  $('skip').value = skip;  $('mod').value = 0;  $('quiet').value = -1;  $('ver').value = 0;
  sandbox.__init();
  return els.run.handlers.click();     // promise của runSolve()
}

(async () => {
  /* ---- 1. thiếu 1 mảnh, cờ tắt → tự bật rồi giải được ---- */
  {
    const p = buildTiles('TU-BAT-CHIU-LOI', 'H', 3, 3, 3);
    await freshRun({ tiles: p.tiles.slice(0, 8) });      // giấu 1 mảnh → diện tích hết vuông
    await new Promise(r => setImmediate(r));             // xả microtask của finish()
    check(els.lossy.checked === true, 'thiếu mảnh: phải tự bật ô “thiếu/thừa mảnh”');
    check(logs.some(m => m.includes('tự bật')), 'thiếu mảnh: log phải nói rõ đã tự bật rồi thử lại');
    const res = sandbox.state.res;
    check(!!res && res.lossy === true, 'thiếu mảnh: kết quả phải đến từ đường chịu lỗi');
    const b = res && res.results[0];
    check(!!b && b.decoded === p.text, `thiếu mảnh: phải giải đúng nội dung (thực tế ${JSON.stringify(b && b.decoded)})`);
  }

  /* ---- 2. đủ mảnh → đường chặt như cũ, tuyệt đối không retry ---- */
  {
    const p = buildTiles('DU-MANH-KHONG-RETRY', 'M', 3, 3, 3);
    await freshRun({ tiles: p.tiles });
    await new Promise(r => setImmediate(r));
    check(els.lossy.checked === false, 'đủ mảnh: không được tự bật ô “thiếu/thừa mảnh”');
    check(!logs.some(m => m.includes('tự bật')), 'đủ mảnh: không được log dòng tự bật');
    const res = sandbox.state.res;
    check(!!res && res.lossy === false, 'đủ mảnh: phải giải bằng đường chặt');
    const b = res && res.results[0];
    check(!!b && b.decoded === p.text && b.errors === 0, 'đủ mảnh: giải đúng, sạch');
  }

  console.log(`Tự bật chịu lỗi: ${pass} đạt, ${fail} hỏng`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('LỖI KHÔNG NGỜ:', e); process.exit(1); });
```

- [ ] **Step 2: Chạy test, xác nhận fail đúng kiểu**

```bash
node tools/build.mjs && node tools/test-autolossy.cjs
```

Expected: exit 1. Ca 1 HỎNG ở "phải tự bật" (checkbox vẫn tắt vì chưa có retry — đường chặt ném lỗi rồi dừng); ca 2 ĐẠT sẵn. Nếu fail vì lý do khác (ReferenceError, treo…) thì sửa sandbox/test trước, chưa đụng `src/`.

- [ ] **Step 3: Sửa `src/ui/solve.js` — thêm retry**

Bốn mẩu sửa, giữ nguyên mọi thứ khác:

(a) chữ ký `runSolve` + log ghi chú sống sót qua `resetLog()`:

```js
async function runSolve(retryNote) {
  resetLog();
  if (retryNote) log(retryNote, "err");
```

(b) ngay dưới `const fail = msg => {…};` thêm:

```js
  // Bộ giải bó tay mà chưa bật chế độ chịu lỗi: tự bật rồi chạy lại đúng một lần —
  // lượt sau đọc checkbox nên opts.lossy = true, không thể lặp. Lỗi mở worker không đi qua đây.
  const failSolve = msg => {
    if (!opts.lossy) {
      $("lossy").checked = true;
      return runSolve(`Không ghép được: ${msg} — tự bật “Đề có thể thiếu/thừa mảnh” rồi thử lại.`);
    }
    fail(msg);
  };
```

(c) hai điểm gọi lỗi-của-bộ-giải chuyển sang `failSolve` (giữ `w.onerror` dùng `fail`):

```js
      else if (d.type === "error") { w.terminate(); solveWorker = null; failSolve(d.msg); }
```

```js
    try { finish(solve(state.tiles, Object.assign({}, opts, { log }))); }
    catch (e) { await failSolve(e.message); }
```

(d) listener nút Ghép — chặn click Event lọt vào `retryNote`:

```js
  $("run").addEventListener("click", () => runSolve());
```

- [ ] **Step 4: Chạy lại test, xác nhận pass**

```bash
node tools/build.mjs && node tools/test-autolossy.cjs
```

Expected: `Tự bật chịu lỗi: 8 đạt, 0 hỏng`, exit 0.

- [ ] **Step 5: Nối vào `npm test` — sửa `package.json`**

Trong chuỗi script `test`, chèn ngay sau `node tools/test-intake.cjs`:

```
… && node tools/test-intake.cjs && node tools/test-autolossy.cjs && node tools/test-e2e.cjs && …
```

- [ ] **Step 6: Cập nhật `CLAUDE.md`**

(a) Danh sách lệnh test, thêm sau dòng `test-intake.cjs`:

```
node tools/test-autolossy.cjs    # bộ giải fail khi chưa bật lossy → UI tự bật rồi chạy lại (fake DOM)
```

(b) Mục "Lossy mode — missing and extra tiles", thêm đoạn sau danh sách options:

```
The UI flips the switch itself: when a run fails while `#lossy` was unchecked, `runSolve` in `src/ui/solve.js` ticks the box and reruns once — solver errors only, worker-spawn failures do not trigger it, and the second run cannot loop because it reads the now-checked box. Core semantics are unchanged.
```

- [ ] **Step 7: Commit**

```bash
git add src/ui/solve.js tools/test-autolossy.cjs package.json CLAUDE.md
git commit -m "feat(solve): bộ giải bó tay thì tự bật “Đề có thể thiếu/thừa mảnh” rồi chạy lại

Claude-Session: https://claude.ai/code/session_01WAyhbt78GdvWhUabaYFHci"
```

---

### Task 2: Gợi ý tăng "Tối đa mảnh bỏ qua" khi lượt chịu lỗi vẫn thua với skip = 0

**Files:**
- Modify: `tools/test-autolossy.cjs` (thêm ca 3 trước dòng `console.log` tổng kết)
- Modify: `src/ui/solve.js` (nhánh `opts.lossy` trong `failSolve` của Task 1)

**Interfaces:**
- Consumes: `failSolve(msg)` closure từ Task 1; helper `buildTiles`/`makeNoise` đã có sẵn trong test file.
- Produces: hành vi cuối cùng của spec — không task nào tiêu thụ tiếp.

- [ ] **Step 1: Thêm ca 3 vào `tools/test-autolossy.cjs`**

Đề thừa 1 mảnh nhiễu, skip = 0: lượt chặt fail → tự bật → lượt lossy với `maxSkip: 0` cũng fail (bộ lọc hình học loại cỡ ảnh đúng vì diện tích dôi; các cỡ khác không khớp khuôn) → thông điệp cuối phải kèm gợi ý. Chèn trước `console.log` tổng kết:

```js
  /* ---- 3. thừa mảnh, skip = 0 → lượt chịu lỗi vẫn thua, phải gợi ý tăng skip ---- */
  {
    const p = buildTiles('THUA-MANH-GOI-Y-SKIP', 'H', 3, 3, 3);
    const withNoise = p.tiles.concat([makeNoise(3, p.tiles[0].w, p.tiles[0].h, 'x')]);
    await freshRun({ tiles: withNoise, skip: 0, tmo: 10 });
    await new Promise(r => setImmediate(r));
    check(els.lossy.checked === true, 'thừa mảnh: vẫn phải tự bật rồi thử lại');
    check(sandbox.state.res === null, 'thừa mảnh skip=0: không được có kết quả');
    check(els.stage.innerHTML.includes('Tối đa mảnh bỏ qua'),
      `thừa mảnh skip=0: thông điệp lỗi phải gợi ý tăng “Tối đa mảnh bỏ qua” (thực tế: ${els.stage.innerHTML})`);
  }
```

- [ ] **Step 2: Chạy test, xác nhận fail đúng kiểu**

```bash
node tools/build.mjs && node tools/test-autolossy.cjs
```

Expected: exit 1, chỉ HỎNG ở khẳng định "gợi ý tăng" (hai check đầu của ca 3 đạt nhờ Task 1). Nếu `state.res` lại khác null — lượt lossy trả về "ghép được nhưng không giải mã được" thay vì ném lỗi — thì đổi hạt giống `seed` đầu file (2027 → thử 2028, 2029…) cho tới khi lượt lossy ném lỗi thật; ca 1–2 dùng chung seed nên chạy lại toàn bộ để chắc chúng vẫn đạt.

- [ ] **Step 3: Sửa `failSolve` trong `src/ui/solve.js`**

Nhánh `opts.lossy` (đang chỉ có `fail(msg);`) thành:

```js
    if (!(+$("skip").value > 0))
      msg += " Nếu đề có mảnh thừa, hãy đặt “Tối đa mảnh bỏ qua” ≥ số mảnh lạ rồi chạy lại.";
    fail(msg);
```

- [ ] **Step 4: Chạy lại test, xác nhận pass**

```bash
node tools/build.mjs && node tools/test-autolossy.cjs
```

Expected: `Tự bật chịu lỗi: 11 đạt, 0 hỏng`, exit 0.

- [ ] **Step 5: Chạy trọn bộ test hồi quy**

```bash
npm test
```

Expected: mọi file đạt; riêng `test-reassembly.cjs` in `17/18 PASS` là baseline đã biết. Nếu file nào khác đỏ → dừng, điều tra trước khi commit.

- [ ] **Step 6: Commit**

```bash
git add src/ui/solve.js tools/test-autolossy.cjs
git commit -m "feat(solve): lượt chịu lỗi vẫn thua với skip 0 thì gợi ý tăng “Tối đa mảnh bỏ qua”

Claude-Session: https://claude.ai/code/session_01WAyhbt78GdvWhUabaYFHci"
```
