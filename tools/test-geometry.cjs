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
