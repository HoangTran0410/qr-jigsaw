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
node tools/test-e2e.cjs          # generate → offset cut → rotate/flip → solve → decode (20 trials)
node tools/test-worker.cjs       # runs the CORE + WORKER_GLUE extracted from the built HTML
node tools/test-viz.cjs [seed] [grid] [reps]   # replay's final frame must equal the original image
node tools/test-reassembly.cjs   # needs pngjs
node tools/test-versions.cjs     # needs pngjs
node tools/solve-folder.cjs DIR  # CLI solve of a folder of tile PNGs; needs pngjs
```

## Architecture

### Layers

`src/core/` — no DOM access; runs identically in the browser, in a Worker, and in Node. `src/core/index.js` is the **only** entry point the UI imports from; core-internal files import each other directly.

`src/ui/` — each module exports an `init*()` that `main.js` calls in order. `state.js` holds the single shared `state` object plus the `$`/`log` helpers.

`src/worker.js` — thin wrapper that calls `solve()` and posts `log`/`stage`/`done`/`error` messages back. It deletes `result.px` before posting (pixel buffers are too heavy to transfer).

### The solver pipeline

`solve()` in `src/core/solver.js` orchestrates numbered steps that are marked with `step N` comments across `geometry.js`, `template.js`, `solver.js`, and `decoder.js`:

1. **Module size** (`detectModuleSize`) — GCD of black/white run lengths, ignoring runs clipped by a tile edge.
2. **Geometry** (`detectGeometry`) — total tile area must be a perfect square; that gives the image side, hence the module count, hence a list of candidate (version, quiet-zone) pairs, sorted by proximity to `preferQuiet`.
3. **Template** (`buildTemplate`) — the QR standard's fixed patterns (finders, alignment, timing, version info, quiet border) as a pixel-resolution `tplPix` plus a `mskPix` "is this pixel known" mask.
4. **Candidate offsets** (`candidateOffsets`) — DP over tile dimensions for reachable cut positions, constrained so the column count divides the tile count.
5. **Per-tile candidates** (`findCandidates`) — for each of 8 dihedral transforms, filter placements by lattice phase and template match. Uses an integral image over `mskPix` for O(1) known-pixel counts.
6. **Backtracking search** (`search`) — exact cover with a most-constrained-tile-first heuristic, pruned incrementally by **module uniformity**: when a cut runs through the middle of a module, adjacent tiles must agree on its color. This is the strongest constraint and the reason the puzzle is usually uniquely solvable.
7. **Assemble** (`assemble`) — paint the solution to pixels, then sample module centers.
8. **Decode** (`decodeQR`, `readFormat`) — Reed–Solomon with Berlekamp–Massey + Chien + Forney.

**The correctness criterion is `errors === 0`.** A *wrong* reassembly can still decode to text, because QR error correction papers over the mistakes. Only a solution needing zero corrected codewords is certain. Results are sorted by `errors` then by format-info `score`; `onSolution` stops the search early when it hits `errors === 0`.

**When pieces are missing, `errors === 0` is not enough.** Uncovered modules are
tracked in a `known` mask and passed to `decodeQR` as Reed–Solomon erasures. After
correction, `margin = min(nsym − 2·errors − erasures)` across blocks says how much
redundancy is left to *verify* the answer with. At `margin === 0` nothing verifies
the result and garbage decodes cleanly. Sort order is `errors` then `margin`.

Known limitation: if every cut lands exactly on a module boundary, constraint 6 disappears and there can be thousands of equally valid solutions. `solve()` reports `alignedOffsets` and the UI warns. The forge's default `safe` cut mode never produces that situation.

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

## Layout

`index.html` is a fixed skeleton of element ids that the UI modules look up via `$(id)`. Under 820px the two areas (`#pane-forge`, `#pane-solve`) collapse into tabs driven by `body[data-pane]`; above that the CSS media query shows both.
