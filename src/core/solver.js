import { applyTransform, detectModuleSize, detectGeometry, candidateOffsets, latticePhase } from './geometry.js';
import { buildTemplate, readFormat } from './template.js';
import { decodeQR } from './decoder.js';

// Ghép mảnh: lọc ứng viên bằng khuôn QR + pha lưới, rồi tìm kiếm quay lui.

// Số ký hiệu dư tối thiểu còn lại thì mới dám dừng sớm ở chế độ chịu lỗi.
// Mỗi ký hiệu dư cho khoảng 2⁻⁸ khả năng phát hiện một bản ghép sai; 4 ký hiệu
// đưa rủi ro xuống ~2⁻³² , đủ an toàn cả khi duyệt hàng trăm nghìn tổ hợp.
export const STOP_MARGIN = 4;

// Giữ lại nhiều nhất bấy nhiêu lời giải. Khi không tìm được bản ghép chắc chắn, số
// cách ghép hợp lệ có thể lên hàng chục nghìn — giữ hết vừa vô ích vừa gây tràn bộ nhớ.
const MAX_KEPT = 400;

// Xếp hạng lời giải: ít phải sửa nhất trước, rồi còn nhiều dư kiểm chứng nhất,
// rồi format info khớp nhất.
function rankSolutions(x, y) {
  return (x.errors - y.errors) || (y.margin - x.margin)
      || (y.format.score - x.format.score) || (x.format.fmtDist - y.format.fmtDist);
}

/* ---------- step 5: per-tile placement candidates ---------- */
export function findCandidates(tiles, tpl, W, offsets, { allowMirror = true, tolerance = 0 } = {}) {
  const out = [];
  const boundary = new Set(offsets); boundary.add(W);
  // ảnh tích phân của mặt nạ khuôn: đếm số điểm "đã biết" trong một ô cửa sổ ở O(1)
  const ii = new Int32Array((W + 1) * (W + 1));
  for (let y = 0; y < W; y++) {
    let rowSum = 0;
    for (let x = 0; x < W; x++) {
      rowSum += tpl.mskPix[y * W + x];
      ii[(y + 1) * (W + 1) + x + 1] = ii[y * (W + 1) + x + 1] + rowSum;
    }
  }
  const knownIn = (x, y, w, h) =>
    ii[(y + h) * (W + 1) + x + w] - ii[y * (W + 1) + x + w] - ii[(y + h) * (W + 1) + x] + ii[y * (W + 1) + x];
  for (const tile of tiles) {
    const list = [];
    const tMax = allowMirror ? 8 : 4;
    // mảnh đối xứng: nhiều phép biến đổi cho ra cùng một ảnh — chỉ giữ một bản,
    // không thì mỗi cách ghép bị đếm trùng theo cấp số nhân giữa các mảnh và
    // trần maxSolutions bị nuốt sạch trước khi search tới được thế xếp đúng
    const variants = [];
    for (let t = 0; t < tMax; t++) {
      const v = applyTransform(tile.bits, tile.w, tile.h, t);
      let dup = false;
      for (const o of variants) {
        if (o.w !== v.w || o.h !== v.h) continue;
        let same = true;
        for (let i = 0; i < v.bits.length; i++) if (v.bits[i] !== o.bits[i]) { same = false; break; }
        if (same) { dup = true; break; }
      }
      if (!dup) variants.push({ t, w: v.w, h: v.h, bits: v.bits });
    }
    for (const v of variants) {
      const t = v.t;
      const allow = Math.floor(tolerance * v.w * v.h);
      const mSize = tpl.moduleSize;
      const phX = latticePhase(v.bits, v.w, v.h, mSize, 1);
      const phY = latticePhase(v.bits, v.w, v.h, mSize, 0);
      for (const y of offsets) {
        if (y + v.h > W || !boundary.has(y + v.h)) continue;
        if (phY >= 0 && phY !== ((mSize - (y % mSize)) % mSize)) continue;
        for (const x of offsets) {
          if (x + v.w > W || !boundary.has(x + v.w)) continue;
          if (phX >= 0 && phX !== ((mSize - (x % mSize)) % mSize)) continue;
          const known = knownIn(x, y, v.w, v.h);
          if (known === 0) { list.push({ t, x, y, w: v.w, h: v.h, bits: v.bits, bad: 0, seen: 0 }); continue; }
          let bad = 0, seen = 0, ok = true;
          for (let ty = 0; ty < v.h && ok; ty++) {
            const gRow = (y + ty) * W + x, tRow = ty * v.w;
            for (let tx = 0; tx < v.w; tx++) {
              const gi = gRow + tx;
              if (!tpl.mskPix[gi]) continue;
              seen++;
              if (tpl.tplPix[gi] !== v.bits[tRow + tx]) { if (++bad > allow) { ok = false; break; } }
            }
          }
          if (ok) list.push({ t, x, y, w: v.w, h: v.h, bits: v.bits, bad, seen });
        }
      }
    }
    out.push({ tile, list });
  }
  return out;
}

/* ---------- step 6: exact cover + module-uniformity search ---------- */
export function search(cands, W, moduleSize, opts = {}) {
  const { maxSolutions = 2000, maxNodes = 20000000, timeoutMs = 20000, trace = null, traceCap = 6000,
          onSolution = null, onStage = null, maxSkip = 0, minCoverage = 0, tplMod = null, onTrace = null } = opts;
  const deadline = Date.now() + (timeoutMs > 0 ? timeoutMs : 1e9);
  const modsPerSide = W / moduleSize;
  const modVal = new Int8Array(modsPerSide * modsPerSide).fill(-1);
  const placed = new Array(cands.length).fill(null);
  const rects = [];
  const solutions = [];
  // giá trị canh cho ô "đã quyết định bỏ mảnh này"; để trong hàm để không đụng phạm vi gộp chung
  const SKIP = { skip: true };
  const tileArea = cands.map(c => c.tile.w * c.tile.h);
  const totalArea = tileArea.reduce((a, b) => a + b, 0);
  const needArea = minCoverage * W * W;
  let skipsUsed = 0, skippedArea = 0;
  let nodes = 0, exhausted = true, stop = false, backtracks = 0, timedOut = false;

  // onTrace phát mọi sự kiện cho phần visualize không gian lời giải — không dính trần
  // traceCap (trần đó chỉ dành cho bản ghi phát lại bàn ghép)
  const rec = ev => {
    if (onTrace) onTrace(ev);
    if (trace && trace.length < traceCap) trace.push(ev);
  };
  const overlaps = c => rects.some(r =>
    c.x < r.x + r.w && r.x < c.x + c.w && c.y < r.y + r.h && r.y < c.y + c.h);

  function commit(c) {
    const undo = [];
    for (let ty = 0; ty < c.h; ty++) {
      const my = ((c.y + ty) / moduleSize) | 0, tRow = ty * c.w;
      for (let tx = 0; tx < c.w; tx++) {
        const mi = my * modsPerSide + (((c.x + tx) / moduleSize) | 0);
        const v = c.bits[tRow + tx], cur = modVal[mi];
        if (cur === -1) { modVal[mi] = v; undo.push(mi); }
        else if (cur !== v) { for (const u of undo) modVal[u] = -1; return null; }
      }
    }
    return undo;
  }

  function recurse(depth) {
    if (stop || solutions.length >= maxSolutions) return;
    if (++nodes > maxNodes) { exhausted = false; stop = true; return; }
    if (nodes % 4096 === 0) {
      if (Date.now() > deadline) { exhausted = false; timedOut = true; stop = true; return; }
      if (onStage) onStage({ phase: "search", nodes, found: solutions.length });
    }
    // bỏ thêm mảnh nữa thì phần phủ được không còn đủ để giải mã
    if (totalArea - skippedArea < needArea) return;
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
    let pick = -1, best = Infinity, bestList = null;
    for (let i = 0; i < cands.length; i++) {
      if (placed[i]) continue;
      const list = cands[i].list, free = [];
      let over = false;
      for (let k = 0; k < list.length; k++) {
        if (overlaps(list[k])) continue;
        free.push(list[k]);
        if (free.length >= best) { over = true; break; }
      }
      if (over) continue;
      best = free.length; pick = i; bestList = free;
      if (best === 0) break;
    }
    if (pick < 0) return;
    if (best === 0) {
      rec({ k: "dead", i: pick, d: depth });
      if (skipsUsed >= maxSkip) return;
      bestList = [];        // không đặt được ở đâu cả, chỉ còn nước bỏ qua
    }
    // vị trí "vô thông tin": chỉ xác nhận lại các module khuôn đã biết (mảnh trắng
    // nằm gọn trong vùng lặng chẳng hạn). Mọi vị trí như thế cho ra cùng một bản ghép
    // module, nên khi một vị trí như vậy đã dẫn tới lời giải thì các vị trí "vô thông
    // tin" còn lại của cùng mảnh chỉ đẻ thêm bản trùng — bỏ, không thì tích tổ hợp của
    // các mảnh trắng trôi nổi nuốt sạch trần lời giải trước khi tới thế xếp đúng. Nhưng
    // nếu nhánh đại diện bế tắc (có thể do chắn chỗ mảnh khác) thì vẫn thử vị trí kế.
    // Chỉ chế độ chịu lỗi (tplMod chỉ được truyền khi đó): đường chặt phải duyệt đủ.
    let nullProductive = false;
    for (const c of bestList) {
      const undo = commit(c);
      if (!undo) { rec({ k: "clash", i: pick, t: c.t, x: c.x, y: c.y, d: depth }); continue; }
      let isNull = false;
      if (tplMod) {
        isNull = true;
        for (const mi of undo) if (tplMod[mi] !== modVal[mi]) { isNull = false; break; }
        if (isNull && nullProductive) { for (const u of undo) modVal[u] = -1; continue; }
      }
      const solsBefore = solutions.length;
      placed[pick] = c; rects.push(c);
      rec({ k: "put", i: pick, t: c.t, x: c.x, y: c.y, w: c.w, h: c.h, d: depth });
      recurse(depth + 1);
      rects.pop(); placed[pick] = null;
      for (const u of undo) modVal[u] = -1;
      if (isNull && solutions.length > solsBefore) nullProductive = true;
      if (stop || solutions.length >= maxSolutions || nodes > maxNodes) return;
      backtracks++;
      rec({ k: "back", i: pick, x: c.x, y: c.y, w: c.w, h: c.h, d: depth });
    }
    if (skipsUsed < maxSkip && !stop && solutions.length < maxSolutions) {
      skipsUsed++; skippedArea += tileArea[pick]; placed[pick] = SKIP;
      rec({ k: "skip", i: pick, d: depth });
      recurse(depth + 1);
      placed[pick] = null; skippedArea -= tileArea[pick]; skipsUsed--;
    }
  }
  recurse(0);
  return { solutions, nodes, exhausted, backtracks, timedOut };
}

/* ---------- step 7: assemble to module matrix ---------- */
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

/* ---------- orchestration ---------- */
export function solve(tiles, opts = {}) {
  const log = opts.log || (() => { });
  const moduleSize = opts.moduleSize || detectModuleSize(tiles);
  log(`Cỡ module: ${moduleSize} px`);
  const wantLossy = !!opts.lossy;
  const minCoverage = typeof opts.minCoverage === "number" ? opts.minCoverage : 0.5;
  const version = opts.version > 0 ? opts.version : 0;

  const attempt = lossy => {
    const geo = detectGeometry(tiles, moduleSize, opts.preferQuiet, { lossy, minCoverage, version, maxSkip: opts.maxSkip || 0 });
    log(lossy
      ? `Chế độ chịu lỗi: thử ${geo.options.length} cỡ ảnh khả dĩ`
      : `Ảnh gốc: ${geo.W}×${geo.W} px = ${geo.total} module mỗi cạnh`);
    if (lossy) log("  Nâng trần số lời giải xét — không gian ứng viên khi nới lỏng lớn hơn nhiều, cần duyệt sâu hơn mới chắc chắn tìm ra đáp án đúng.");
    if (opts.onStage) opts.onStage({ phase: "geometry", W: geo.W, moduleSize, total: geo.total });

    // ở chế độ chịu lỗi có thể phải thử nhiều phương án hình học, nên hạn giờ là
    // ngân sách chung cho cả lượt chứ không phải cho từng phương án
    const budgetMs = opts.timeoutMs > 0 ? opts.timeoutMs : 0;
    const deadline = budgetMs ? Date.now() + budgetMs : 0;

    const seamNote = [];
    const tried = [];
    let fallback = null;   // phương án ghép kín được nhưng chưa giải mã được, giữ lại phòng khi không còn gì hơn
    for (const opt of geo.options) {
      if (opts.onTrace) opts.onTrace({ k: "geo", version: opt.version, quiet: opt.quiet, W: opt.W });
      if (lossy && deadline && Date.now() >= deadline) {
        log("Hết hạn giờ chung, dừng thử thêm phương án hình học.", "err");
        break;
      }
      log(`Thử QR version ${opt.version} (${opt.size} module) + viền trắng ${opt.quiet} module`
        + (lossy ? ` — các mảnh phủ ${(opt.coverage * 100).toFixed(1)}% ảnh ${opt.W}×${opt.W} px` : ""));
      if (lossy && opts.onStage) opts.onStage({ phase: "geometry", W: opt.W, moduleSize, total: opt.total });
      const tpl = buildTemplate(opt.version, opt.quiet, moduleSize);
      // khuôn ở mức module cho phép cắt tỉa "vị trí vô thông tin" trong search (chỉ lossy)
      let tplMod = null;
      if (lossy) {
        const mps = opt.W / moduleSize, half = (moduleSize / 2) | 0;
        tplMod = new Int8Array(mps * mps).fill(-1);
        for (let r = 0; r < mps; r++) for (let c = 0; c < mps; c++) {
          const i = (r * moduleSize + half) * opt.W + c * moduleSize + half;
          if (tpl.mskPix[i]) tplMod[r * mps + c] = tpl.tplPix[i];
        }
      }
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
        // gắn tường minh: pxKnown không ai đọc mà lại nhân đôi bộ nhớ mỗi lời giải
        const item = { solution: sol, px: a.px, mods: a.mods, known: a.known, M: a.M,
                       format: readFormat(a.mods, a.M, opt.quiet, opt.size, a.known) };
        try {
          const d = decodeQR(a.mods, a.M, opt.quiet, a.known);
          item.decoded = d.text; item.errors = d.errors;
          item.erasures = d.erasures; item.margin = d.margin; item.blocks = d.blocks;
        } catch (e) {
          item.decoded = null; item.errors = Infinity; item.erasures = Infinity; item.margin = -Infinity; item.blocks = [];
        }
        built.push(item);
        if (built.length >= MAX_KEPT) { built.sort(rankSolutions); built.length = MAX_KEPT >> 1; }
        if (item.errors === 0 && item.erasures === 0) return "stop";
        // ở chế độ chịu lỗi thì gần như luôn có ô phải đoán, nên tiêu chí trên không bao giờ
        // kích hoạt. Cần còn ít nhất STOP_MARGIN ký hiệu dư chưa dùng mới dám dừng sớm —
        // ít hơn thì khả năng một bản ghép SAI vẫn trùng khớp ngẫu nhiên không đủ nhỏ.
        if (lossy && item.errors === 0 && item.margin >= STOP_MARGIN) return "stop";
      };
      const res = search(cands, opt.W, moduleSize, Object.assign({}, opts, {
        trace, onSolution, onStage: opts.onStage, tplMod,
        maxSkip: lossy ? (opts.maxSkip || 0) : 0,
        minCoverage: lossy ? minCoverage : 0,
        // không gian nới lỏng lớn hơn hẳn nên cần trần cao hơn, nhưng vẫn theo tỉ lệ
        // với con số người dùng đặt chứ không ghi đè nó
        maxSolutions: lossy ? Math.max(1, opts.maxSolutions || 2000) * 100 : opts.maxSolutions,
        timeoutMs: lossy && deadline ? Math.max(1000, deadline - Date.now()) : opts.timeoutMs
      }));
      log(`  Duyệt ${res.nodes} nhánh, quay lui ${res.backtracks} lần → ${built.length} lời giải khác nhau`
        + (res.timedOut ? " (hết thời gian cho phép)" : ""));
      if (!built.length) { tried.push({ opt, reason: "không ghép kín được" }); continue; }
      built.sort(rankSolutions);
      const clean = built.filter(b => b.errors === 0 && b.erasures === 0).length;
      const readable = built.filter(b => b.decoded !== null).length;
      log(`  ${built.length} lời giải khác nhau; ${readable} giải mã được, ${clean} chắc chắn đúng`);
      const usable = built.filter(b => b.decoded !== null);
      if (usable.length) { built.length = 0; built.push(...usable); }
      const result = { moduleSize, W: opt.W, alignedOffsets: seamNote[0], version: opt.version, quiet: opt.quiet,
               size: opt.size, results: built, nodes: res.nodes, backtracks: res.backtracks,
               exhausted: res.exhausted, timedOut: res.timedOut, trace, candCounts, lossy };
      if (lossy && !usable.length) {
        // ghép kín được nhưng không đọc ra chữ nào — nhớ lại rồi thử tiếp phương án khác
        if (!fallback) fallback = result;
        tried.push({ opt, reason: "ghép được nhưng không giải mã được" });
        continue;
      }
      return result;
    }
    // không phương án nào giải mã được; trả về cái ghép kín được đầu tiên còn hơn không
    if (fallback) return fallback;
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

