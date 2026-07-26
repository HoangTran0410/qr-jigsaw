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
