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

  // 5. chỉ còn vài bit → nhiều giá trị hợp lệ cùng khớp, phải báo không đọc được
  {
    const known = new Uint8Array(q.M * q.M).fill(1);
    for (let i = 1; i < 30; i++) known[(cells[i][0] + q.quiet) * q.M + (cells[i][1] + q.quiet)] = 0;
    const f = L.readFormat(q.mods, q.M, q.quiet, n, known);
    check(f.knownBits === 1, `${ec}: chỉ chừa 1 bit thì knownBits phải là 1`);
    check(f.ambiguous === true, `${ec}: 1 bit thì phải nhận ra là mơ hồ`);
    check(f.valid === false && f.score === 0, `${ec}: mơ hồ thì không được báo valid`);
    check(f.ec === null && f.mask === null, `${ec}: mơ hồ thì không được đoán ec/mask`);
  }
}

console.log(`Format info: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
