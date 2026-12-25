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
| Archived graph boards | `components/DrawArchivePanel.tsx`, `boards.ts` | `styles/archive.css`, `styles/topbar.css` | archive/restore boards, hidden from switcher/composer |
| Tree binding + node RUN | `node-runs.ts`, `use-node-runs.ts`, `run-aggregate.ts`, `components/DrawTreeBindModal.tsx`, `components/DrawNodeMenu.tsx`, `long-press.ts` | `styles/node-run.css`, `styles/run-aggregate.css` | board↔tree binding, right-click / mobile touch long-press node menu, Cmd/Ctrl+Enter, live task progress and parent aggregate status on cards |
| Live CRUD diff + transitions | `live-crud.ts`, `components/DrawLiveFeed.tsx` | `styles/live-crud.css` | dynamic node/edge create/update/delete from tree, Agent or another tab, per-CRUD card/edge transitions and live delta feed |
| Dynamic tidy / reorg | `tidy-layout.ts`, `reorg-motion.ts`, `scripts/draw-tidy.ts` | `styles/live-crud.css` | compact grid / layered auto-layout for board cards, position-only reorg glide (cards + edge interpolation) and CLI tidy |
| Tree expansion / layer labels | `expansion.ts`, `tree-layout.ts`, `layer-scene.ts` | `stage.css`, `overlays.css` | multi-branch expansion tree, tree links, band labels, camera |
| Tree camera math, remembered scale | `tree-layout.ts`, `layer-scene.ts`, `scale.ts`, `focus.ts` | — | camera focus curves, fit/focus geometry, persisted zoom scale |
| Graph model & derived data | `types.ts`, `graph-model.ts` | — | node schema, runtime `loadDocument`, derived contract/item graphs |
| App shell / wiring | `DrawApp.tsx` | `styles/base.css`, `styles/responsive.css` | only cross-cutting state or pointer/keyboard wiring |
| Agent CRUD guide + benchmark | `AGENTS.md`, `../scripts/draw-crud.ts`, `../scripts/draw-crud-benchmark.ts` | — | fast draw JSON CRUD / batch, guide sync, `tests/draw-crud.test.ts` |
| Board filesystem persistence + realtime messages | `../server/board-files.ts`, `../server/board-routes.ts`, `../server/board-events.ts`, `../shared/board-events.ts`, `../src/lib/board-store-sync.ts`, `board-sync.ts` | — | revisioned JSON files under `.magichand/`, `/api/draw/boards` + `/api/uilab/boards`, `/api/events?channel=draw-boards\|uilab-boards&since=<seq>` SSE incremental snapshots/CRUD replay + resync, client hydrate/flush/poll/merge (localStorage stays cache) |

Rules of thumb:

- Change the smallest owning file above. Prefer adding a prop/handler in `DrawApp.tsx` over
  rewriting unrelated surfaces.
- Graph content is user data created via the prompt and stored in browser `localStorage`; never
  add seeded user graphs/tables to the repo. `data/default-document.ts` only defines the empty
  starting document.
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

## Graph data policy

Draw graphs, boards, tables and workflow content are **user data**. They must never enter the
repository at any time: no `draw/data/graphs/*.json`, seeded workflow/optimization boards, fixtures,
or README examples containing real user content. Keep user data in browser
`localStorage['magichand.draw-boards.v1']` (or another git-ignored local store).
`draw/data/default-document.ts` must stay generic and empty; `.gitignore` blocks common Draw data
paths as a safety net.

The graph document model is `{ version, title, subtitle?, description?, sourceDoc?, startGraph,
phases[], graphs }`; each graph is `{ title, subtitle?, nodes[], edges[] }`.

- `node.graph` points to another graph id for workflow drill-down; cards with `points` expand a
  bullet-card layer; otherwise leaf cards synthesize detail layers from `inputs`, `outputs`,
  `reads`, `writes`, `apis`, `forbidden`, `rules`, `gates`, and `failures` when present.
- Node ids must be unique within a graph, edges must reference existing node ids, and `col`/`row`
  are non-negative grid coordinates (missing ones are auto-placed).
- Tests must build synthetic graphs locally instead of importing bundled user data.
- `data/ui-kit-summary.ts` and `data/draw-architecture.ts` hold the curated built-in
  project-documentation boards (UIkit summary, UILab P0–P2 todo suggestions, Draw architecture &
  progress), each injected once into browser stores when its id is missing; keep them project
  documentation only and keep `data/default-document.ts` empty.
- A board may bind one Magic Hand tree (`boundTreeId`, `boundTreeName`) and persist per-node run
  snapshots (`runs`, keyed by `graphId:nodeId` with the Magic Hand `taskId`). Bound P0–P2 boards
  also auto-file newly created tree tasks into their matching P0/P1/P2 graph (`tree-todo-sync.ts`,
  ledged in `autoTodos` metadata keyed by task id so syncing is idempotent, survives reloads, and
  never resurrects cards the user removed). These are board metadata, not graph content: keep them
  preserved through normalization/agent edits, and keep node RUN prompts free of `magic-graph` edit
  instructions. Live task state comes from the shared `/api/events?delta=1` stream plus
  `/api/state` fallback; a bound tree runs independent tasks per node, without touching the Magic
  Hand forest view.
- Every change to the active board document is diffed by `diffDrawDocuments()` (`live-crud.ts`)
  into node/edge/graph create/update/delete events, regardless of whether it came from tree
  auto-file, the graph Agent, or another tab/agent writing `localStorage` (observed through the
  `storage` event; the local active board choice is preserved when it still exists). Transient
  marks drive per-CRUD transitions (`NEW`/`UPD`/`DEL` badges, create enter, update flash, delete
  ghost exit, edge draw/update/delete), while `DrawLiveFeed` shows the incremental counts and
  source (`TREE` / `AGENT` / `SYNC`). Delete ghosts use the pre-change geometry snapshot and are
  removed by timer; marks never persist into saved board data.
- `run-aggregate.ts` folds runs from child graphs (`node.graph`) into every ancestor card
  (`runAggregates` → `DrawCard.runAggregate`): active/queued/error/done/cancelled counts, compact
  chip label and tooltip summary. It recomputes from `nodeRunsByGraph` (live snapshots included),
  so a leaf inside a hidden layer still surfaces task creation/execution progress on the visible
  parent card; graph cycles and runs for deleted cards are harmless.
- Board tidy uses `tidyDrawGraph`/`tidyBoardLayout` (`tidy-layout.ts`): edge-less graphs pack by `order`
  into compact rows preserving their column count (max 5), edge graphs layer left-to-right by longest-path
  rank with isolated notes below. Position-only `col`/`row` updates are marked `positionOnly` by
  `live-crud.ts`; `GraphLayer` runs a layout effect that animates moved cards from their previous
  geometry (WAAPI) and interpolates edge paths with `reorg-motion.ts` on the same cubic-bezier curve,
  while the LIVE feed collapses the batch into one `布局 · 整理布局` row. `npm run draw:tidy` applies
  the same engine to explicit local files (server envelope or raw store/board).
- Agent file CRUD goes through [`AGENTS.md`](AGENTS.md) and `npm run draw:crud -- ...`; the CLI
  operates only on explicit local/untracked JSON paths and reuses the board normalization rules
  in `boards.ts` for validation (`validate --fix`).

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
