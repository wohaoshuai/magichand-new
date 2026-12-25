# Draw architecture & parallel development guide

`/draw` is a standalone Vite HTML entry (`draw.html` → `draw/bootstrap.tsx`), not a lazy branch
inside the Magic Hand app bundle. Multiple Magic Hand todos can therefore work on different draw
surfaces at the same time: each surface owns a component file, a CSS partial, and (when relevant)
a pure helper or graph data file.

## Ownership map

| Surface | Component / logic | Styles | Typical todo |
|---|---|---|---|
| Top bar, breadcrumbs, zoom, day/night, card mode | `components/DrawTopBar.tsx`, `card-mode.ts` | `styles/topbar.css` | toolbar, crumb animation, zoom UI, standard/ultra toggle |
| Graph plate / card | `components/DrawCard.tsx` | `styles/cards.css` | card typography, pills, hover/active states |
| Layers, edges, card placement | `components/DrawGraphLayer.tsx` | `styles/stage.css`, `styles/overlays.css` | edge routing, layer motion, link hover |
| Focus detail overlay | `components/DrawFocusOverlay.tsx` | `styles/focus.css` | detail content, focus morph, copy/prev/next |
| Graph prompt editing (boards + Agent composer) | `components/DrawGraphComposer.tsx`, `boards.ts`, `graph-agent.ts` | `styles/graph-composer.css` | graph board model/validation, prompt parse, graph prompt UI |
| Tree expansion / layer labels | `expansion.ts`, `tree-layout.ts`, `layer-scene.ts` | `stage.css`, `overlays.css` | multi-branch expansion tree, tree links, band labels, camera |
| Tree camera math, remembered scale | `tree-layout.ts`, `layer-scene.ts`, `scale.ts`, `focus.ts` | — | camera focus curves, fit/focus geometry, persisted zoom scale |
| Graph model & derived data | `types.ts`, `graph-model.ts` | — | node schema, runtime `loadDocument`, derived contract/item graphs |
| Graph content | `data/graphs/<id>.json` | — | add/edit one workflow graph file |
| App shell / wiring | `DrawApp.tsx` | `styles/base.css`, `styles/responsive.css` | only cross-cutting state or pointer/keyboard wiring |

Rules of thumb:

- Change the smallest owning file above. Prefer adding a prop/handler in `DrawApp.tsx` over
  rewriting unrelated surfaces.
- New graph content is one new file in `data/graphs/`; `data/article-production.ts` discovers all
  `graphs/*.json` with `import.meta.glob`, so there is **no central registry to edit**.
- Styles are split by surface (`draw.css` only imports partials). Put selectors for your component
  in its own partial; use `.draw-*` prefixes and the existing Magic Hand CSS tokens.
- Shared types belong in `types.ts`; pure calculations belong in `graph-model.ts`, `focus.ts`,
  `tree-layout.ts`, or `layer-scene.ts` so they can be unit-tested without React.
- Avoid changing `vite.config.ts`, `draw.html`, or `src/main.tsx` unless the task is about the
  entry/build itself.

## Routing and build

- `draw.html` is a second Vite entry; `npm run build` emits `dist/index.html` and `dist/draw.html`
  with independent asset chunks. Main app changes never need to rebuild/re-import draw code and
  vice versa in source.
- `server/index.ts` serves `dist/draw.html` for `/draw` (before the SPA fallback). Older servers
  without that route still work because `src/main.tsx` lazy-imports `draw/bootstrap.tsx` for the
  `/draw` path.
- `vite.config.ts` rewrites `/draw` → `/draw.html` for dev and preview so the clean URL works.
- `draw.html` keeps `/ui-refresh.js` connected for idle-tab refreshes, same as `index.html`.

## Parallel todo workflow

1. **Isolated dev server** (no Magic Hand API needed, no shared port):
   ```sh
   MAGICHAND_DRAW_DEV_PORT=5184 npm run dev:draw
   # open http://127.0.0.1:5184/draw
   ```
   Each todo should pick a distinct port if several are running together.
2. **Isolated verification build** (does not touch production `dist`):
   ```sh
   MAGICHAND_BUILD_OUT_DIR=.tmp/draw-build-<todo> npm run build
   ```
   This is safe to run while another todo builds or while production `dist` is being served.
3. **Tests**:
   ```sh
   npx vitest run tests/draw-graph.test.ts
   npm run typecheck
   ```
4. Only the release/merge todo publishes the final production build to `dist` after all parallel
   draw changes have landed. Do not run `npm run build` into `dist` from several draw todos at the
   same time (Vite cleans/rewrites the output directory).

## Adding a graph file

Drop `data/graphs/<id>.json` with:

```json
{
  "title": "Workflow title",
  "subtitle": "Optional subtitle",
  "nodes": [
    { "id": "step-1", "order": 1, "kicker": "Step 01", "phase": "brief", "title": "…", "summary": "…", "col": 0, "row": 0 }
  ],
  "edges": []
}
```

- The filename (without `.json`) is the graph id used by `node.graph` and the URL drill stack.
- `phase` must exist in `phases[]` in `data/article-production.ts` (`brief`, `research`, `write`,
  `ship`, `after`, `guardrail`).
- Node ids must be unique within the graph, edges must reference existing node ids, and
  `col`/`row` must be non-negative. `tests/draw-graph.test.ts` validates these invariants.
- `node.graph` overrides the auto-generated contract/item graph; otherwise leaf cards synthesize
  detail levels from `inputs`, `outputs`, `reads`, `writes`, `apis`, `forbidden`, `rules`, `gates`,
  and `failures`.

## Render performance invariants

Keep these in place when adding draw features; dense boards (80 cards/graph, multiple expanded
layers) regress quickly if they slip:

- Panning and same-scale camera focus animations update layer/link DOM transforms directly
  (`applyViewToDom`); never call `setView` per pointermove/rAF frame or sync the camera back into
  React state on pan end. Scale-changing operations still go through React state so text stays
  crisp.
- Card hover state lives inside `GraphLayer`; moving across cards re-renders only that layer, not
  `DrawApp`, the top bar, composer, or other layers.
- `DrawCard`, `GraphLayer`, `DrawTopBar`, `DrawGraphComposer` and the tree-link SVG are memoized.
  Keep callbacks stable (ref-backed wrappers in `DrawApp`) or memoization silently stops working.
- Edge path strings are derived via `useMemo` from `model + density + cardMode + geometry`, not
  recomputed on hover.
- Do not add a `ResizeObserver` per card, and avoid React state for measured classes: toggle the
  title-wrap class on the prompt element directly in `useLayoutEffect` (zoom does not re-measure
  because text and card box scale together).
- The post-commit layout effect re-applies the authoritative camera ref so local renders without a
  camera state change can never snap the canvas back to a stale transform.
