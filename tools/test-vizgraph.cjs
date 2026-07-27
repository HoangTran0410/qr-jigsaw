// Model cây radial của góc nhìn "Không gian lời giải".
// Bất biến then chốt: dựng-từ-đầu-tới-N phải giống hệt ăn-dần-tới-N (tua được).
const fs = require('fs'), vm = require('vm');
const strip = src => src.replace(/^import\s[^\n]*?;\s*$/gm, '')
                        .replace(/^export\s+(function|const|let|class|async)\b/gm, '$1');
const src = strip(fs.readFileSync(__dirname + '/../src/ui/vizgraph.js', 'utf8'));
const sb = { console, requestAnimationFrame: () => 0, cancelAnimationFrame: () => 0 };
vm.createContext(sb);
vm.runInContext(src + '\nglobalThis.__m = { vgNewModel, vgIngest, VG_GAP };', sb);
const { vgNewModel, vgIngest, VG_GAP } = sb.__m;

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  HỎNG:', msg); } };

const T = [
  { k: 'geo', version: 2, quiet: 4, W: 99 },
  { k: 'put', d: 0 }, { k: 'put', d: 1 }, { k: 'clash' }, { k: 'back', d: 1 },
  { k: 'put', d: 1 }, { k: 'sol', n: 1 }, { k: 'back', d: 1 }, { k: 'back', d: 0 },
  { k: 'geo', version: 1, quiet: 6, W: 99 }, { k: 'put', d: 0 },
  { k: 'skip', d: 1 }, { k: 'sol', n: 2 }
];

// 1. cấu trúc sau khi ăn hết
const m = vgNewModel();
for (const e of T) vgIngest(m, e);
check(m.trees.length === 2, `phải có 2 cây (thực tế ${m.trees.length})`);
check(m.trees[0].closed === true && m.trees[1].closed !== true, 'cây cũ phải đóng khi geo mới tới');
check(m.trees[0].label.includes('v2') && m.trees[0].label.includes('99'), `nhãn cây phải nêu version + cỡ (thực tế "${m.trees[0].label}")`);
check(m.nodes.length === 7, `2 gốc + 4 put + 1 skip = 7 nút (thực tế ${m.nodes.length})`);
const d1 = m.nodes.filter(n => n.depth === 1).length, d2 = m.nodes.filter(n => n.depth === 2).length;
check(d1 === 2 && d2 === 3, `độ sâu: 2 nút d1, 3 nút d2 (thực tế ${d1}/${d2})`);
check(m.nodes.filter(n => n.sol).length === 2, 'đúng hai nút lời giải');
check(m.solutions === 2, 'đếm 2 lời giải');
const sk = m.nodes.find(n => n.kind === 'skip');
check(!!sk && sk.dead === true, 'nút skip phải chết từ lúc sinh — search không phát back đối ứng cho nhánh bỏ mảnh');
check(sk && sk.depth === 2, 'nút skip là con của nút ở độ sâu 1');
for (const n of m.nodes) {
  const r = Math.hypot(n.x, n.y);
  check(Number.isFinite(n.x) && Number.isFinite(n.y), 'toạ độ không được NaN');
  check(Math.abs(r - n.depth * VG_GAP) < 1e-9, `bán kính phải = độ sâu × VG_GAP (lệch ${Math.abs(r - n.depth * VG_GAP)})`);
}
check(m.sparks.length === 1, 'clash phải để lại một spark');

// 2. bất biến tua: dựng-từ-đầu ≡ ăn-dần, ở mọi prefix
const proj = x => JSON.stringify({ n: x.nodes, s: x.stack, c: x.count, sol: x.solutions, md: x.maxDepth });
const inc = vgNewModel();
for (let N = 0; N <= T.length; N++) {
  const fresh = vgNewModel();
  for (let i = 0; i < N; i++) vgIngest(fresh, T[i]);
  check(proj(fresh) === proj(inc), `prefix ${N}: dựng-từ-đầu phải ≡ ăn-dần`);
  if (N < T.length) vgIngest(inc, T[N]);
}

// 3. trace không mở đầu bằng geo vẫn không sập (phòng hờ)
const m2 = vgNewModel();
vgIngest(m2, { k: 'put', d: 0 });
check(m2.nodes.length === 2 && m2.trees.length === 1, 'thiếu geo mở đầu: tự tạo cây mặc định');

console.log(`Vizgraph model: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
