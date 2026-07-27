// Góc nhìn "Không gian lời giải": cây radial các nhánh DFS mà search() duyệt.
// Phần model + layout thuần (không DOM) nằm trên cùng để tools/test-vizgraph.cjs
// nạp được bằng Node; phần vẽ canvas và ghép nối panel nằm phía dưới (Task 5).

import { $ } from './state.js';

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

/* ---------- phần vẽ + ghép nối panel (không nằm trong test Node) ---------- */

// trần log khớp với trần phát bên worker
const VG_LOG_CAP = 100000;
// mỗi frame ăn bấy nhiêu sự kiện khi đang giải — cho cảm giác "mọc", không phải hiện rụp
const VG_FEED = 600;

export const vgLive = { view: "board", log: [], capped: false, model: null,
                        cursor: 0, solving: false, playing: false, raf: 0, ctx: null };

function vgCanvas() {
  if (vgLive.ctx) return vgLive.ctx;
  const c = document.createElement("canvas");
  c.width = 460; c.height = 460;
  $("vizgstage").appendChild(c);
  vgLive.ctx = c.getContext("2d");
  return vgLive.ctx;
}

export function vizgraphReset() {
  vgLive.log = []; vgLive.capped = false;
  vgLive.model = vgNewModel(); vgLive.cursor = 0;
  vgLive.solving = true; vgLive.playing = false;
  cancelAnimationFrame(vgLive.raf);
  vgCanvas();
  const loop = () => {
    // ăn dần log vào model để cây mọc theo nhịp; reduced-motion thì hiện thẳng
    const feed = matchMedia("(prefers-reduced-motion: reduce)").matches ? Infinity : VG_FEED;
    const to = Math.min(vgLive.log.length, vgLive.cursor + feed);
    while (vgLive.cursor < to) vgIngest(vgLive.model, vgLive.log[vgLive.cursor++]);
    if (vgLive.view === "graph") vgDraw();
    if (vgLive.solving || vgLive.cursor < vgLive.log.length) vgLive.raf = requestAnimationFrame(loop);
    else if (vgLive.view === "graph") vizgraphShow();
  };
  vgLive.raf = requestAnimationFrame(loop);
}

export function vizgraphIngest(evs) {
  for (const e of evs) {
    if (vgLive.log.length >= VG_LOG_CAP) { vgLive.capped = true; return; }
    vgLive.log.push(e);
  }
}

export function vizgraphFinish() { vgLive.solving = false; }

export function vizgraphShow() {
  $("vizrange").max = vgLive.log.length;
  $("vizrange").value = vgLive.cursor;
  $("vizrange").disabled = vgLive.solving;
  vgDraw();
}

export function vizgraphOnRange(v) {
  vgLive.playing = false;
  if (v < vgLive.cursor) { vgLive.model = vgNewModel(); vgLive.cursor = 0; }   // tua lùi: dựng lại
  while (vgLive.cursor < v && vgLive.cursor < vgLive.log.length)
    vgIngest(vgLive.model, vgLive.log[vgLive.cursor++]);
  vgDraw();
}

export function vizgraphPlay() {
  vgLive.playing = !vgLive.playing;
  $("vizplay").textContent = vgLive.playing ? "Tạm dừng" : "Phát";
  if (!vgLive.playing) return;
  if (vgLive.cursor >= vgLive.log.length) vizgraphOnRange(0);
  const step = () => {
    if (!vgLive.playing || vgLive.view !== "graph") { vgLive.playing = false; $("vizplay").textContent = "Phát"; return; }
    const per = { 1: 40, 6: 240, 30: 1200 }[+$("vizspeed").value] || 240;
    const to = Math.min(vgLive.log.length, vgLive.cursor + per);
    while (vgLive.cursor < to) vgIngest(vgLive.model, vgLive.log[vgLive.cursor++]);
    $("vizrange").value = vgLive.cursor;
    vgDraw();
    if (vgLive.cursor >= vgLive.log.length) { vgLive.playing = false; $("vizplay").textContent = "Phát"; return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function vgDraw() {
  const ctx = vgCanvas(), m = vgLive.model, side = 460;
  ctx.fillStyle = "#10141C"; ctx.fillRect(0, 0, side, side);
  if (!m || !m.nodes.length) return;
  const cx = side / 2, cy = side / 2;
  const sc = Math.min(1, (side / 2 - 14) / (m.maxDepth * VG_GAP));
  const X = n => cx + n.x * sc, Y = n => cy + n.y * sc;
  const onStack = new Set(m.stack);
  for (const t of m.trees) if (t.closed && t.fade > 0.02) t.fade *= 0.94;   // cây cũ tan dần
  // cạnh trước, nút sau — duyệt theo chỉ số, tuyệt đối không indexOf (O(n²) với trăm nghìn nút)
  for (let i = 0; i < m.nodes.length; i++) {
    const n = m.nodes[i];
    if (n.parent < 0) continue;
    const a = m.trees[n.tree].closed ? m.trees[n.tree].fade * 0.3 : 1;
    if (a < 0.03) continue;
    const p = m.nodes[n.parent], active = onStack.has(i);
    ctx.strokeStyle = active ? `rgba(55,214,122,${a})`
      : n.dead ? `rgba(115,125,150,${a * 0.22})` : `rgba(70,160,120,${a * 0.5})`;
    ctx.lineWidth = active ? 1.8 : 0.7;
    ctx.beginPath(); ctx.moveTo(X(p), Y(p)); ctx.lineTo(X(n), Y(n)); ctx.stroke();
  }
  for (let i = 0; i < m.nodes.length; i++) {
    const n = m.nodes[i];
    const a = m.trees[n.tree].closed ? m.trees[n.tree].fade * 0.3 : 1;
    if (a < 0.03) continue;
    if (n.sol) { ctx.fillStyle = `rgba(232,185,60,${a})`; ctx.shadowColor = "#E8B93C"; ctx.shadowBlur = 8; }
    else if (n.parent < 0) ctx.fillStyle = `rgba(240,244,250,${a})`;
    else if (onStack.has(i)) ctx.fillStyle = `rgba(55,214,122,${a})`;
    else ctx.fillStyle = n.dead ? `rgba(115,125,150,${a * 0.35})` : `rgba(120,200,160,${a * 0.7})`;
    ctx.beginPath(); ctx.arc(X(n), Y(n), n.sol ? 3 : n.parent < 0 ? 3 : onStack.has(i) ? 2.2 : 1.5, 0, 7);
    ctx.fill(); ctx.shadowBlur = 0;
  }
  for (const s of m.sparks) {                             // clash loé đỏ rồi tắt
    const age = m.count - s.at; if (age > 24) continue;
    ctx.strokeStyle = `rgba(228,87,74,${1 - age / 24})`;
    ctx.beginPath(); ctx.arc(cx + s.x * sc, cy + s.y * sc, 3 + age / 3, 0, 7); ctx.stroke();
  }
  const cur = m.trees[m.trees.length - 1];
  ctx.fillStyle = "rgba(200,210,225,.85)"; ctx.font = "11px system-ui";
  if (cur && cur.label) ctx.fillText(cur.label, 8, 16);
  ctx.fillText(`bước ${vgLive.cursor}/${vgLive.log.length}` +
    ` · ${m.solutions} lời giải` + (vgLive.capped ? " · bản ghi đã đầy" : ""), 8, side - 8);
}
