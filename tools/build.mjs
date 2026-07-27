// Gộp toàn bộ nguồn thành một file HTML chạy được bằng cách mở trực tiếp (file://),
// và một bundle CommonJS để bộ test chạy trên Node.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(ROOT, p), 'utf8');

// Thứ tự phụ thuộc, khai báo tường minh để bản gộp khỏi phải phân tích import.
const CORE = ['src/core/tables.js', 'src/core/geometry.js', 'src/core/template.js',
              'src/core/encoder.js', 'src/core/decoder.js', 'src/core/solver.js'];
const UI = ['src/ui/state.js', 'src/ui/tabs.js', 'src/ui/intake.js', 'src/ui/render.js',
            'src/ui/zip.js', 'src/ui/vizgraph.js', 'src/ui/viz.js', 'src/ui/forge.js', 'src/ui/solve.js', 'src/ui/main.js'];

const strip = src => src
  .replace(/^import\s[^\n]*?;\s*$/gm, '')          // bỏ import
  .replace(/^export\s+\{[^}]*\};\s*$/gm, '')       // bỏ export {...}
  .replace(/^export\s+(function|const|let|class|async)\b/gm, '$1')
  .replace(/\/\*BUNDLE:NULL\*\/[\s\S]*?\/\*:BUNDLE\*\//g, 'null');   // import.meta không dùng được trong script thường

const bundle = files => files.map(f => `/* ===== ${f} ===== */\n` + strip(read(f))).join('\n');


// Lint: mọi import phải trỏ tới file có thật và tên phải thực sự được export.
// Bước tách file suýt để lọt một khai báo bị rơi mất; kiểm tra này bắt đúng loại lỗi đó.
function lintImports(files) {
  const exportsOf = f => {
    const src = read(f), names = new Set();
    for (const m of src.matchAll(/^export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of src.matchAll(/^export\s+(?:const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      names.add(m[1]);
      const line = src.slice(m.index, src.indexOf('\n', m.index));
      for (const d of line.matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=/g)) names.add(d[1]);  // nhiều biến một dòng
    }
    for (const m of src.matchAll(/^export\s*\{([^}]*)\}\s*from\s*'([^']+)'/gm)) {
      const from = f.replace(/[^/]+$/, '') + m[2].replace('./', '');
      for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop(); if (n) names.add(n); }
      void from;
    }
    for (const m of src.matchAll(/^export\s*\{([^}]*)\}\s*;/gm))
      for (const part of m[1].split(',')) { const n = part.trim(); if (n) names.add(n); }
    return names;
  };
  const problems = [];
  for (const f of files) {
    const dir = f.replace(/[^/]+$/, '');
    for (const m of read(f).matchAll(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)'/gm)) {
      const target = (dir + m[2]).replace(/\/\.\//g, '/').replace(/[^/]+\/\.\.\//g, '');
      let exp;
      try { exp = exportsOf(target); }
      catch { problems.push(`${f}: không tìm thấy ${m[2]}`); continue; }
      if (target.endsWith('index.js')) continue;   // index chỉ tái xuất
      for (const raw of m[1].split(',')) {
        const n = raw.trim();
        if (n && !exp.has(n)) problems.push(`${f}: '${n}' không được export từ ${m[2]}`);
      }
    }
  }
  if (problems.length) throw new Error('lỗi import:\n  ' + problems.join('\n  '));
  console.log(`lint: ${files.length} file, mọi import đều hợp lệ`);
}
lintImports([...CORE, ...UI, 'src/worker.js', 'src/core/index.js']);

const coreSrc = bundle(CORE);
const uiSrc = bundle(UI);

let html = read('index.html')
  .replace('<link rel="stylesheet" href="css/style.css">', `<style>\n${read('css/style.css')}\n</style>`)
  .replace('<script type="module" src="src/ui/main.js"></script>',
    `<script id="qr-core" type="text/plain">\n${coreSrc}\n</script>\n<script>\n`
    + `globalThis.__QR_CORE_SRC__ = document.getElementById("qr-core").textContent;\n`
    + `(function(){ const s = document.createElement("script"); s.textContent = globalThis.__QR_CORE_SRC__; document.head.appendChild(s); })();\n`
    + uiSrc + `\n</script>`);

const REQUIRED = ['tabbar', 'pane-forge', 'pane-solve', 'buildPuzzle', 'makeZip', 'cutSizes',
  'makeQR', 'decodeQR', 'rsDecodeBlock', 'function solve', 'latticePhase', 'vizSetup',
  'runSolve', 'initTabs', '__QR_CORE_SRC__', 'id="viz"', 'id="cancel"', 'id="tmo"', 'id="vizrange"',
  'id="ver"', 'id="lossy"', 'id="skip"', 'id="r-unknown"', 'id="r-conf"', 'id="ghide"', 'id="gnoise"',
  'id="vizmode-board"', 'id="vizmode-graph"', 'id="vizgstage"'];
const missing = REQUIRED.filter(k => !html.includes(k));
if (missing.length) throw new Error('bản gộp thiếu: ' + missing.join(', '));
if (/^\s*(import|export)\s/m.test(coreSrc + uiSrc)) throw new Error('còn sót import/export trong bản gộp');
if ((coreSrc + uiSrc).includes('import.meta')) throw new Error('bản gộp còn import.meta');

mkdirSync(resolve(ROOT, 'dist'), { recursive: true });
writeFileSync(resolve(ROOT, 'dist/ban-ghep-qr.html'), html);
writeFileSync(resolve(ROOT, 'dist/qr-core.cjs'), coreSrc +
  '\nmodule.exports = { solve, STOP_MARGIN, makeQR, decodeQR, rsDecodeBlock, applyTransform, buildTemplate, readFormat, formatCodeword, TRANSFORM_NAMES, detectGeometry, candidateOffsets, findCandidates, search, assemble };\n');
console.log(`dist/ban-ghep-qr.html  ${(html.length / 1024).toFixed(1)} KB`);
console.log(`dist/qr-core.cjs       ${(coreSrc.length / 1024).toFixed(1)} KB`);
