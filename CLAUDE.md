# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A dependency-free browser tool that generates a QR code, cuts it into tiles, rotates/mirrors them, and then reassembles and decodes them. The QR encoder, the Reed–Solomon decoder, and the jigsaw solver are all written in this repo — there is no third-party runtime dependency.

UI strings and source comments are in Vietnamese. Keep new comments and user-facing text in Vietnamese to match.

## Commands

```bash
python3 -m http.server 8000     # dev server; open http://localhost:8000
node tools/build.mjs            # or: npm run build
```

The multi-file version must be served over HTTP (module Web Worker). `dist/ban-ghep-qr.html` is a single file that opens via `file://`.

Tests. **Every test loads `dist/qr-core.cjs` or `dist/ban-ghep-qr.html`, so rebuild first** — otherwise you are testing stale code. `npm test` runs the build then every file below in order; `pngjs` is a declared devDependency (needed by the last three):

```bash
node tools/build.mjs
node tools/test-erasure.cjs      # Reed–Solomon erasure correction, block-level and full-code
node tools/test-format.cjs       # format info recovered from the remaining bits
node tools/test-known.cjs        # a full-tile puzzle must produce an all-1 known mask
node tools/test-geometry.cjs     # image size inference when tiles are missing
node tools/test-search.cjs       # search skips noise tiles
node tools/test-lossy.cjs        # end-to-end: hidden tiles, noise tiles
node tools/test-forge.cjs        # forge runs for every hide × noise combination (fake DOM)
node tools/test-intake.cjs       # xoá từng mảnh trong khay (fake DOM)
node tools/test-e2e.cjs          # generate → offset cut → rotate/flip → solve → decode (20 trials)
node tools/test-worker.cjs       # runs the CORE + WORKER_GLUE extracted from the built HTML
node tools/test-viz.cjs [seed] [grid] [reps]   # replay's final frame must equal the original image
node tools/test-vizgraph.cjs     # model cây radial: bất biến tua, toạ độ, cây theo phương án cỡ ảnh
node tools/test-reassembly.cjs   # needs pngjs
node tools/test-versions.cjs     # needs pngjs
node tools/solve-folder.cjs DIR  # CLI solve of a folder of tile PNGs; needs pngjs
```

Every test file sets a non-zero exit code on failure. One deliberate exception: `tools/test-reassembly.cjs` prints `17/18 PASS` and still exits 0, because the `v40 grid5` case has failed since before the lossy branch — that grid divides the image evenly so *every* cut lands on a module boundary, which is the documented limitation below, not a regression. It exits non-zero if any *other* case fails **or** if `v40 grid5` starts passing (the baseline would have moved and needs a look). The expectation lives in an `EXPECTED_FAIL` array at the bottom of the file.

## Architecture

### Layers

`src/core/` — no DOM access; runs identically in the browser, in a Worker, and in Node. `src/core/index.js` is the **only** entry point the UI imports from; core-internal files import each other directly.

`src/ui/` — each module exports an `init*()` that `main.js` calls in order. `state.js` holds the single shared `state` object plus the `$`/`log` helpers.

`src/worker.js` — thin wrapper that calls `solve()` and posts `log`/`stage`/`done`/`error` messages back. It deletes `result.px` before posting (pixel buffers are too heavy to transfer).

### The solver pipeline

`solve()` in `src/core/solver.js` orchestrates numbered steps that are marked with `step N` comments across `geometry.js`, `template.js`, `solver.js`, and `decoder.js`:

1. **Module size** (`detectModuleSize`) — GCD of black/white run lengths, ignoring runs clipped by a tile edge.
2. **Geometry** (`detectGeometry`) — **tight mode only:** total tile area must be a perfect square; that gives the image side, hence the module count, hence a list of candidate (version, quiet-zone) pairs, sorted by proximity to `preferQuiet`. **In lossy mode nothing is inferred from the area** — all 40 × 9 (version, quiet) pairs are enumerated and merely *filtered*: no tile may exceed the image, `area − (the maxSkip largest tiles)` must fit inside `W²`, and `area ≥ minCoverage · W²`. Survivors are sorted tightest-fit-first — where "fit" is the distance from `W²` to the *interval* `[area − skipSlack, area]`, because up to `maxSkip` tiles may be foreign and inflate the area; ties prefer the smaller size (a too-small image is rejected in a few thousand nodes, a too-big one costs millions) — capped at 24, and `solve()` tries them one by one. Do not "optimise" this function on the assumption that the area determines the side.
3. **Template** (`buildTemplate`) — the QR standard's fixed patterns (finders, alignment, timing, version info, quiet border) as a pixel-resolution `tplPix` plus a `mskPix` "is this pixel known" mask.
4. **Candidate offsets** (`candidateOffsets`) — DP over tile dimensions for reachable cut positions. The extra constraint that the column count divides the tile count (and that both sides of a cut decompose into whole tile edges) is **tight mode only**. With tiles missing or foreign tiles present the layout is no longer a rows × columns product, so lossy mode keeps every merely *reachable* offset — many more offsets, a much larger search space.
5. **Per-tile candidates** (`findCandidates`) — for each of 8 dihedral transforms, filter placements by lattice phase and template match. Uses an integral image over `mskPix` for O(1) known-pixel counts.
6. **Backtracking search** (`search`) — exact cover with a most-constrained-tile-first heuristic, pruned incrementally by **module uniformity**: when a cut runs through the middle of a module, adjacent tiles must agree on its color. This is the strongest constraint and the reason the puzzle is usually uniquely solvable. Two dedup layers keep degenerate spaces tractable: `findCandidates` drops transforms whose bits are identical (symmetric tiles), and — lossy mode only, via `tplMod` — once an *uninformative* placement of a tile (one that only re-confirms template-known modules, e.g. an all-white tile inside the quiet zone) has led to at least one solution at a node, its remaining uninformative placements are skipped; they can only produce mods-identical duplicates, and their combinatorial product otherwise eats the whole `maxSolutions` cap before the search reaches the correct arrangement.
7. **Assemble** (`assemble`) — paint the solution to pixels, then sample module centers.
8. **Decode** (`decodeQR`, `readFormat`) — Reed–Solomon with Berlekamp–Massey + Chien + Forney.

**The correctness criterion is `errors === 0`.** A *wrong* reassembly can still decode to text, because QR error correction papers over the mistakes. Only a solution needing zero corrected codewords is certain. `onSolution` stops the search early when it hits `errors === 0 && erasures === 0`.

**When pieces are missing, `errors === 0` is not enough.** Uncovered modules are
tracked in a `known` mask and passed to `decodeQR` as Reed–Solomon erasures. After
correction, `margin = min(nsym − 2·errors − erasures)` across blocks says how much
redundancy is left to *verify* the answer with. At `margin === 0` nothing verifies
the result and garbage decodes cleanly.

**Ranking lives in one place: `rankSolutions()` at the top of `solver.js`, and it has four keys**, in order: `errors` ascending, `margin` descending, format-info `score` descending, `format.fmtDist` ascending. It is used both by the final `built.sort(...)` and by the `MAX_KEPT` trim below, so the two can never drift apart.

Known limitation: if every cut lands exactly on a module boundary, constraint 6 disappears and there can be thousands of equally valid solutions. `solve()` reports `alignedOffsets` and the UI warns. The forge's default `safe` cut mode never produces that situation.

### Lossy mode — missing and extra tiles

`solve()` **always runs the tight path first** and only falls back when it throws *and* `opts.lossy` is set. The returned `result.lossy` says which path produced the answer; a full puzzle therefore costs exactly what it always did.

Options that only matter on the lossy path:

- `lossy` — permit the fallback at all. On its own this handles *missing* tiles.
- `maxSkip` — how many tiles `search` may leave unplaced. **Extra/foreign tiles need this set to at least the number of foreign tiles; `lossy` alone will not do it.** It defaults to 0, and at 0 the geometry filter rejects the correct image size (total area exceeds `W²`) *and* `search` has no budget to drop anything.
- `minCoverage` — default 0.5. Rejects image sizes the tiles cover less of than this, and prunes branches that skip past it.
- `version` — pin the QR version, shrinking the candidate list.

Two constants in `solver.js` relate to the cost of large solution sets:

- `STOP_MARGIN = 4` — the tight early-stop (`errors === 0 && erasures === 0`) essentially never fires in lossy mode, since there are almost always erasures. Lossy instead stops at `errors === 0` **plus** at least `STOP_MARGIN` unused parity symbols. This constant is **lossy mode only**. Fewer than that and the chance a *wrong* assembly matches by luck is not small enough across hundreds of thousands of candidates.
- `MAX_KEPT = 400` — a cap on how many distinct assemblies `built` **retains**, unrelated to the search cap. When `built` reaches it, the list is ranked with `rankSolutions` and trimmed to half, so the best-so-far always survives. This applies to **both tight and lossy paths**. Retaining every distinct assembly — each carrying a `px` buffer — measured 2.1 GB RSS, i.e. an OOM inside a browser Worker that reaches the user as the misleading "Không chạy được luồng nền".

The *search* cap is a separate number: lossy multiplies the caller's `maxSolutions` by 100 with **no hard ceiling**. That is 200,000 at the UI default of 2,000, but `#cap` accepts up to 50,000, so it can reach 5,000,000. `timeoutMs` is what actually bounds the run — in lossy mode it is a budget for the whole `solve()` call, not per geometry candidate.

`assemble()` still builds a pixel-resolution `pxKnown` internally — it is where the `known` module mask comes from — but it is deliberately **not** attached to solution objects: nothing in the UI reads it and it doubled the memory per solution. `px` **is** attached and must stay: `tools/test-e2e.cjs` and `tools/test-reassembly.cjs` compare against it, and `src/worker.js` / `WORKER_GLUE` delete it before posting.

### The bundler is a regex stripper — write source to suit it

`tools/build.mjs` does not parse JavaScript. It concatenates files in a hand-declared order and deletes import/export syntax with regexes. Consequences that will bite you:

- **New files must be added to the `CORE` or `UI` array in `tools/build.mjs`**, or they are silently missing from `dist/`.
- Imports must be a single line starting at column 0 and ending in `;`. Multi-line import lists survive the strip and then throw "còn sót import/export trong bản gộp".
- `export default` is unsupported. Use `export function` / `export const` at line start.
- Everything lands in **one shared script scope**, so a top-level name collision between any two core or UI files breaks the bundle without a lint error.
- `import.meta` cannot appear in the bundle. The one use (`WORKER_URL` in `src/ui/solve.js`) is wrapped in `/*BUNDLE:NULL*/ … /*:BUNDLE*/` markers that the bundler rewrites to `null`.
- `lintImports()` verifies every imported name is actually exported by the target file — this catches declarations dropped during refactors. `index.js` re-exports are skipped.
- A `REQUIRED` array of identifier and element-id strings is asserted present in the output HTML. Renaming anything on that list means updating `tools/build.mjs`.

Build emits two artifacts: `dist/ban-ghep-qr.html` (core inlined as a `text/plain` script, re-evaluated at runtime and also stashed in `globalThis.__QR_CORE_SRC__`) and `dist/qr-core.cjs` (CommonJS, for the Node tests — its `module.exports` list is at the bottom of `build.mjs`).

### Worker has two spawn paths

`src/ui/solve.js` prefers `new Worker(WORKER_URL, {type:"module"})`. In the single-file bundle `WORKER_URL` is `null`, so it builds a Blob worker from `globalThis.__QR_CORE_SRC__` + the inline `WORKER_GLUE` string. If both fail (e.g. `file://` restrictions), it falls back to solving on the main thread.

**`WORKER_GLUE` in `src/ui/solve.js` duplicates `src/worker.js`.** Change one and you must change the other; `tools/test-worker.cjs` exercises the `WORKER_GLUE` copy specifically.

Besides `log`/`stage`/`done`/`error`, the worker also posts `viztrace` batches (the
core's `opts.onTrace` events, gated by `opts.trace`, capped at 100,000 — mirrored by
`VG_LOG_CAP` in `src/ui/vizgraph.js`) feeding the "solution space" radial-tree view.
The model half of `vizgraph.js` is DOM-free and deterministic — scrubbing rebuilds it
by re-ingesting the log — and is tested by `tools/test-vizgraph.cjs`.

## Layout

`index.html` is a fixed skeleton of element ids that the UI modules look up via `$(id)`. Under 820px the two areas (`#pane-forge`, `#pane-solve`) collapse into tabs driven by `body[data-pane]`; above that the CSS media query shows both.
