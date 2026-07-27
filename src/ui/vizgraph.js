// Góc nhìn "Không gian lời giải": cây radial các nhánh DFS mà search() duyệt.
// Phần model + layout thuần (không DOM) nằm trên cùng để tools/test-vizgraph.cjs
// nạp được bằng Node; phần vẽ canvas và ghép nối panel nằm phía dưới (Task 5).

// khoảng cách giữa hai vòng độ sâu (đơn vị toạ độ model, chưa scale ra canvas)
export const VG_GAP = 26;

// góc vàng: các con của gốc toả đều mà không cần biết trước tổng số con
const VG_GOLDEN = 2.39996322972865332;

export function vgNewModel() {
  return { trees: [], nodes: [], stack: [], maxDepth: 1, count: 0, solutions: 0, sparks: [] };
}

/** ăn một sự kiện onTrace; tất định tuyệt đối — tua là dựng lại từ đầu log */
export function vgIngest(m, ev) {
  if (ev.k === "geo") {
    m.count++;
    for (const t of m.trees) t.closed = true;
    const root = m.nodes.length;
    m.nodes.push({ tree: m.trees.length, x: 0, y: 0, depth: 0, parent: -1, kids: 0, dead: false, sol: false, kind: "root" });
    m.trees.push({ label: ev.W ? `v${ev.version} + viền ${ev.quiet} (${ev.W}×${ev.W} px)` : "", root, closed: false, fade: 1 });
    m.stack = [root];
    return;
  }
  if (!m.trees.length) vgIngest(m, { k: "geo", version: 0, quiet: 0, W: 0 });   // phòng hờ
  m.count++;
  if (ev.k === "put" || ev.k === "skip") {
    const d = typeof ev.d === "number" ? ev.d : m.stack.length - 1;
    if (m.stack.length > d + 1) m.stack.length = d + 1;
    const p = m.stack[Math.min(d, m.stack.length - 1)];
    const par = m.nodes[p];
    const idx = par.kids++;
    // con đầu đi thẳng hướng cha, các anh em sau xoè đối xứng hai bên, tán hẹp dần theo độ sâu
    const fan = idx === 0 ? 0 : (idx % 2 ? (idx + 1) >> 1 : -(idx >> 1));
    const ang = par.parent < 0
      ? idx * VG_GOLDEN
      : Math.atan2(par.y, par.x) + fan * (0.85 / (par.depth + 1));
    const depth = par.depth + 1, r = depth * VG_GAP;
    // skip không có back đối ứng từ search — đánh dấu chết từ lúc sinh; khi còn trên stack, phần vẽ vẫn tô sáng theo stack nên không mất "đường đang đứng"
    m.nodes.push({ tree: par.tree, x: Math.cos(ang) * r, y: Math.sin(ang) * r,
                   depth, parent: p, kids: 0, dead: ev.k === "skip", sol: false, kind: ev.k });
    if (depth + 1 > m.maxDepth) m.maxDepth = depth + 1;
    m.stack[d + 1] = m.nodes.length - 1;
    m.stack.length = d + 2;
  } else if (ev.k === "back") {
    const d = typeof ev.d === "number" ? ev.d : m.stack.length - 2;
    const child = m.stack[d + 1];
    if (child !== undefined && m.nodes[child]) m.nodes[child].dead = true;
    m.stack.length = Math.min(m.stack.length, d + 1);
  } else if (ev.k === "sol") {
    m.solutions++;
    const leaf = m.stack[m.stack.length - 1];
    if (leaf !== undefined) m.nodes[leaf].sol = true;
  } else if (ev.k === "clash") {
    const top = m.nodes[m.stack[m.stack.length - 1]];
    if (top) { m.sparks.push({ x: top.x, y: top.y, at: m.count }); if (m.sparks.length > 40) m.sparks.shift(); }
  }
  // "dead": ngõ cụt — không đổi cấu trúc cây
}
