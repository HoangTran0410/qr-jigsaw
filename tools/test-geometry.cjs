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

// 5. mảnh thừa + maxSkip: cỡ ảnh đúng không được bị diện tích phồng đẩy xuống dưới.
//    9 mảnh 33×33 lát kín 99×99 (v2 + viền 4) cộng 2 mảnh nhiễu 33×33; với maxSkip=2
//    thì diện tích khả dĩ là cả khoảng [area − 2 mảnh lớn nhất, area], nên 99 phải
//    được coi là khớp hoàn hảo và đứng trước các cỡ to hơn như 111.
{
  const nine = [];
  for (let i = 0; i < 11; i++) nine.push({ name: 'n' + i, w: 33, h: 33, bits: new Uint8Array(1089) });
  const g = L.detectGeometry(nine, 3, 4, { lossy: true, maxSkip: 2 });
  check(g.options[0].W === 99,
    `mảnh thừa: phương án đầu phải là W = 99 (thực tế W = ${g.options[0].W})`);
  check(g.options[0].quiet === 4,
    `mảnh thừa: phương án đầu phải là viền 4 (thực tế ${g.options[0].quiet})`);
}

// 6. mảnh to hơn mọi cỡ ảnh khả dĩ → phải throw
{
  let threw = false;
  try { L.detectGeometry([{ name: 'x', w: 9000, h: 9000, bits: new Uint8Array(1) }], 3, 4, { lossy: true }); }
  catch (e) { threw = true; }
  check(threw, 'nới lỏng: không có cỡ ảnh nào vừa thì phải throw');
}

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

console.log(`Hình học: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
