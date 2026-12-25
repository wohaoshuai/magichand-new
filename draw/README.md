# Magic Hand Draw — Prompt Graph Canvas

A standalone graph view served at **`/draw`**.

It reuses Magic Hand's frontend shell, visual tokens, paper/ink board language, hairline bezier
links, pan/zoom canvas and focus dialog. The graph itself is editable through a Magic Hand-style
prompt composer: the Magic Hand agent can create a new graph (like creating a tree) or rewrite
cards, edges, phases and nested graphs by prompt. Graph boards persist in the browser and each
graph maps to one Magic Hand tree through the existing `/api/sessions`, `/api/tasks` and
`/api/events` endpoints; the renderer never reads the Magic Hand forest/Todo state.

## Files

| File | Purpose |
|---|---|
| `data/default-document.ts` | Empty generic starting document; user graphs are created by prompt and stored only in browser localStorage |
| `types.ts` | Graph/node/view/navigation types shared by draw modules |
| `graph-model.ts` | Builds graph models, derived contract/item graphs, phase labels and grid geometry; `loadDocument` swaps the active graph document at runtime |
| `tree-layout.ts` | Builds the expanded single-path / multi-branch row layout and separated straight tree-link channels (`buildTreeLayout`, `buildExpansionLayout`) |
| `expansion.ts` | Pure multi-branch expansion-tree state helpers (create / add / find / collapse, active path) |
| `focus.ts`, `utils.ts`, `density.ts`, `card-mode.ts`, `scale.ts` | Focus target geometry, focus copy text, clipboard/theme/motion helpers, card-density bounds and storage, standard/ultra card-mode storage, remembered canvas zoom scale |
| `DrawApp.tsx` | State/wiring shell: graph boards, expansion tree, camera view, hover/keyboard/pointer events |
| `components/DrawTopBar.tsx` | Breadcrumbs, graph-prompt toggle, expand mode, card-density and zoom controls and day/night toggle (`styles/topbar.css`) |
| `components/DrawGraphLayer.tsx`, `components/DrawCard.tsx` | Layer SVG edges and card plates (`styles/stage.css`, `styles/cards.css`, `styles/overlays.css`) |
| `components/DrawFocusOverlay.tsx` | Focus detail dialog and focus rail (`styles/focus.css`) |
| `boards.ts`, `graph-agent.ts` | Prompt-editable graph board model, validation/localStorage, `magic-graph` prompt/parse, and the client that edits a graph through the existing Magic Hand Agent API |
| `components/DrawGraphComposer.tsx` | Bottom Magic Hand-style prompt composer: graph switcher, new graph (`+`), reset built-in, Agent status and graph prompt input (`styles/graph-composer.css`) |
| `node-runs.ts`, `use-node-runs.ts` | Board↔Tree binding model, node RUN prompt builder/task API, live SSE/poll task snapshots and progress helpers |
| `live-crud.ts`, `components/DrawLiveFeed.tsx` | Document diff → node/edge CRUD events, transient transition marks and the compact live delta feed (`styles/live-crud.css`) |
| `tidy-layout.ts`, `reorg-motion.ts`, `../scripts/draw-tidy.ts` | Dynamic board tidy layout (grid/layered auto-layout), reorg easing/motion constants and the `npm run draw:tidy` CLI |
| `components/DrawTreeBindModal.tsx`, `components/DrawNodeMenu.tsx`, `long-press.ts` | Tree binding/selection modal, glass right-click / mobile long-press node menu and gesture thresholds (`styles/node-run.css`) |
| `layer-scene.ts` | Pure tree layout/camera helpers for expanded layers |
| `draw.css`, `styles/*.css` | `draw.css` imports per-surface partials; edit only your surface partial |
| `bootstrap.tsx`, `draw.html` | Dedicated Vite HTML entry for `/draw` — not imported by the main app bundle |
| `AGENTS.md` | Agent fast-path guide: draw JSON model, `draw:crud` / `batch` CLI, validation, user-data policy and `draw:crud:bench` |
| `ARCHITECTURE.md` | Ownership map, isolated dev/build workflow and conflict-avoidance rules for parallel todos |

## Routing / serving

`draw.html` is a second Vite entry, so the draw bundles (`assets/bootstrap-*.js/css`, shared
`theme-*` chunks) are independent from the main app's `assets/main-*` bundle. `npm run build`
emits both `dist/index.html` and `dist/draw.html`. `server/index.ts` serves `dist/draw.html` for
`/draw` before the SPA fallback; older servers without that route still work because
`src/main.tsx` lazy-imports `draw/bootstrap.tsx` for `/draw`.

- Dev (draw only, no API needed): `MAGICHAND_DRAW_DEV_PORT=5184 npm run dev:draw` → open
  `http://127.0.0.1:5184/draw`. Vite rewrites `/draw` to `/draw.html` in dev and preview.
- Production/dev full app: `http://127.0.0.1:5173/draw`.
- Isolated verification build (does not touch `dist`):
  `MAGICHAND_BUILD_OUT_DIR=.tmp/draw-build-<todo> npm run build`.

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the component ownership map and parallel-todo workflow.

> Access: `/draw` is still under Magic Hand's existing password gate (`/__gate`). It is a
> frontend-only page, so if it should be public later, exempt `/draw` and its bundled assets in
> `server/access.ts`.

## Layout / interaction

- **Multi-level drill-down with two expansion modes**: a card with `graph: "<id>"` is a workflow
  card. Clicking it expands that target graph as a child expansion; the renderer keeps an
  **expansion tree**, so nesting can be any depth.
  - **单个 (single, default)**: only the active branch path stays open; expanding/switching a card
    replaces the previous branch. This is the classic focused drill path.
  - **多个 (multi)**: multiple branches / leaves remain expanded at once. Use the `单个 | 多个`
    segmented control in the top bar to switch (`localStorage['magichand.draw-expand-mode']`).
  - **Temporarily disabled**: `MULTI_EXPAND_ENABLED = false` in `expansion.ts`. The app always
    starts and runs in single mode, ignores any stored `multi` value, and hides the mode toggle;
    the multi-branch layout/code is kept in place so it can be re-enabled by flipping the flag.
- User-created graphs drill through the same levels: a card can point to a child graph, leaf
  cards can surface their points/detail fields as derived layers, and final item cards open the
  focus dialog. The repository ships no seeded graph or table content.
- **Transitions**: expanding a card adds a child panel under its anchor card with a light
  fade/slide-in, without changing the card scale; collapsing removes only that card's subtree.
  The camera keeps its current scale and pans to focus the active branch/panel. Interactive state
  changes across the UI (cards, edges, top-bar controls, tree links) use Magic Hand's
  `--archive-ease` curve (`cubic-bezier(0.22, 1, 0.36, 1)`), disabled under
  `prefers-reduced-motion`.
- **Top bar**: only functional controls (130% scale by default). The top-left breadcrumb pill
  starts with the current graph name, and **that name is a dropdown trigger on every layer**: on
  the home layer it is the whole pill, and after drilling it is the first crumb (`My Graph / …`). Clicking it opens the same glass dropdown listing every active graph board
  (revision, current check) so you can switch graphs, plus `＋ 新建图表`; on a
  drilled layer, picking the current graph returns to its root layer. Each row also has an
  archive button (disabled when only one active graph remains), and the footer `已归档 N` entry
  opens an Archived Graphs modal with restore actions. Archiving a non-active graph leaves the
  canvas untouched; archiving the active graph switches to the next active graph, and restored
  graphs return to their original position. The dropdown closes on
  selection, outside click, `Esc` or navigation; `↑ / ↓` move between its items and `Esc` returns
  focus to the trigger. As you drill or switch branches the pill grows to include the back arrow
  (`←`) and clickable ancestors, and its measured width animates with `--archive-ease` (new crumbs
  fade/slide in). Graph prompt (`编辑图表`), expansion mode
  (`单个 | 多个`, hidden while `MULTI_EXPAND_ENABLED` is `false`), ultra-compact card mode
  (`超紧凑`), card density (`密度 − % +`), zoom (`− / % / + / Fit`) and the `Day / Night` pill stay
  on the right.
  On narrow screens the top bar becomes two rows (breadcrumbs first, controls second) and the mode
  buttons/density label collapse to compact forms. `Esc` exits one level when no detail dialog is
  open. `← / →` navigate steps inside a dialog.
- **Card density**: the `密度` strip adjusts how tightly cards pack from **50% to 300%** in 10%
  steps (100% is the default; the value persists in `localStorage['magichand.draw-density']`).
  Density scales both grid gaps and the panel edge padding (`layoutPad`/`layoutGapX`/`layoutGapY`),
  so 300% makes panels noticeably more compact while cards stay 228×92 and readable in standard
  mode. Card size, the current expansion tree and the canvas zoom scale never change; the camera
  only glides to keep the active branch in view. On narrow screens the value and text label
  collapse to the `− / +` buttons while staying usable.
- **Ultra-compact card mode**: the `超紧凑` toggle in the top bar swaps every card to a
  **title-only** label: the ordinal/phase head, footer summary, border and card background are all
  removed. Each label **hugs its own title** instead of reserving a fixed plate: single-line titles
  are 24px high with a width measured from the text (36px–228px), and long titles clamp at 228px
  and wrap to two lines (36px). Every grid column widens to its widest title and every row to its
  tallest label, so short titles no longer leave large empty gaps; edges, tree links and safe-area
  focus follow this adaptive geometry. Each label carries the page `--paper` color as an invisible
  background (still no visible plate or border) so straight edges that skip columns are masked
  behind the title text instead of striking through it. It is independent of `密度` and canvas
  zoom, persists in
  `localStorage['magichand.draw-card-mode']`, and restores the full plates when toggled off.
  On narrow screens the label collapses to the icon while keeping its accessible name.
- **Remembered zoom scale**: the canvas zoom (`− / +` or `Fit`) is saved in
  `localStorage['magichand.draw-scale']` and restored on the next open/reload at the same scale
  (panned to keep the active graph in view) instead of always resetting to Fit. Switching or
  updating graph boards also keeps the current scale rather than fitting again. Invalid or
  out-of-range stored values fall back to Fit / clamp to the allowed scale range.
- **Graph prompt editing** (`编辑图表` button in the top bar): toggles a Magic Hand-style prompt
  space pinned to the bottom of the canvas. The graph stays visible and interactive behind it, so
  prompt edits appear live; the composer stays mounted while hidden, so an Agent request keeps
  running and applies its result if the composer is closed. `Enter` sends and `Shift+Enter` adds a
  newline (IME composition is respected); the send button shows a spinner while running. Opening
  the composer reserves bottom camera space (`cameraInsetsForViewport`) so active cards sit above
  it; on Focus detail the composer hides.
  - **Create a graph like creating a tree**: the `＋` button creates a new empty graph board
    (`新图表`, or `新图表 N`) and switches to it; an empty-graph hint points at the prompt field,
    which receives focus. Creating the graph also opens its own Magic Hand tree
    (`POST /api/sessions`, title `图表 · <graph title>`) immediately, just like Magic Hand's
    "New tree". The prompt field then creates the graph from scratch (`"创建一个 3 步流程图…"`).
    The graph picker in the composer switches between every board stored in this browser.
  - **Prompt editing**: sending a prompt posts the graph and instruction to `POST /api/tasks`
    (`mode: inherit`) in that graph's Magic Hand tree and asks the agent to reply with one
    `magic-graph` fenced JSON block (`version/title/subtitle/startGraph/phases/graphs` with
    nodes/edges). Empty boards get a compact quick-sketch contract (no empty graph JSON echo);
    existing boards send the complete current graph JSON and preserve untouched cards/coords. The
    UI follows `/api/events` SSE (falling back to `/api/state` polling)
    until the task settles, parses the fence (or a JSON fence / raw JSON fallback), validates and
    normalizes it in `boards.ts` (unique node ids, valid edge endpoints, phase reconciliation,
    auto-placed `col`/`row`, dangling `graph` refs removed, size caps) and applies the updated
    document. The canvas re-renders at the graph root, the board revision becomes `v2`, `v3`, …,
    and the agent `outcome` appears in the status pill and as `上次 AGENT`. Invalid JSON or API
    errors leave the current graph untouched and keep the prompt for retry. While a graph's Agent
    request runs, its prompt input is disabled and the status pill shows the latest activity.
  - **Persistence / user data**: all graph boards, their Magic Hand `sessionId`, revision, last
    agent note and `archivedAt` archive marker are saved to `localStorage['magichand.draw-boards.v1']`
    (archived boards keep their full card/edge content and stay out of the switcher and composer
    picker; a store with every board archived defensively restores the first board), and the active board id is
    restored on reload. Graph/table content is user data and must never be committed to the repo
    (see `ARCHITECTURE.md`); the repo only ships the empty default document.
- **Keyboard navigation**: `↑ / ↓ / ← / →` move focus between visible cards (spatial navigation;
  the focused card uses Magic Hand's 1.5px yellow `--highlight` ring in both light and dark themes;
  `↑` first prefers a card directly above in the same layer, otherwise the parent anchor card that
  opened the current expansion). Focusing a non-item card from the keyboard (Tab or arrows)
  **auto-expands** its child graph; in multi mode every already-expanded branch stays open, while in
  single mode the active path switches like a card click. DOM focus stays on the focused card and
  the camera keeps the focused card plus its new child in view, only nudging when the focused card
  leaves the safe area (card scale stays unchanged). Safe margins are symmetric — at least 20%
  of the viewport width on left/right and 15% of the viewport height on top/bottom (always
  clearing the top bar) — so extreme cases near any edge stay fully visible. Item cards are leaves:
  focusing them only activates their branch, and `Enter` opens the focus overlay. Text inputs keep
  their native arrow-key behaviour, and mouse clicks never trigger focus auto-expand.
- **Tree expansion** (two modes implemented, but multi mode is temporarily disabled via
  `MULTI_EXPAND_ENABLED = false`; single mode is the only active mode for now; tidy
  one-row-per-depth layout; no bottom panel and no global footer):
  - **Single mode**: only the active path is expanded; clicking/focusing another branch replaces
    the previous expansion, breadcrumb jumps collapse deeper nodes, and the layout is the classic
    anchor-centered vertical chain. This is the default for a focused view.
  - **Multi mode**: every non-item card is independently expandable. Clicking a collapsed card adds
    its child graph; clicking an already-expanded card collapses only that subtree; other branches
    stay open. Breadcrumb clicks activate an ancestor without collapsing other branches; `Esc` /
    back collapses the active branch. Expanded cards show `▾`, a stronger border and
    `aria-expanded`.
  - **Row layout** (`buildExpansionLayout` in `tree-layout.ts`): every depth is a single row.
    In multi mode sibling panels sit side by side on the same depth row, anchored under their
    parent cards and packed left-to-right with the density-scaled panel gap, so the tree stays
    orderly instead of scattering panels above/below or sideways. A simple chain keeps the exact
    original anchor-centered geometry.
  - **Straight link channels**: each parent→child link is an orthogonal straight path from the
    anchor card's bottom center through its column gutter and a horizontal bus to the child cards'
    top centers. Bus lanes in the gutter between two rows are separated by `LINK_LANE_GAP = 12px`
    and kept clear of panels by `LINK_LANE_EDGE = 14px`; the row gap grows automatically when a row
    has more links, and panels that fan out to multiple children route each stem through its own
    gutter. Lines stay straight and parallel instead of crossing, with small endpoint dots.
  - **Active branch vs. expanded branches**: the last interacted branch is active and drives the
    top-bar breadcrumb/title, the highlighted (`is-frontier`) panel, and Focus detail resolution.
    In multi mode clicking a card in another branch switches active without closing the others;
    Focus detail opened from any visible item card activates that branch and closing keeps all
    branches.
  - **Crisp scale (Magic Hand style)**: canvas scale is applied explicitly when laying out the
  graph instead of with CSS `zoom` or a CSS transform scale on text. Each layer is sized at
  `world width/height × scale`; card positions, dimensions, padding and typography use the same
  `--draw-scale` multiplier (like Magic Hand's `--ui-font-scale` / `--ui-scale` pattern), with
  font sizes written as `calc(<base>px * var(--draw-scale))`. Text is therefore laid out and
  rasterized at the final size on Chrome, Safari and iPadOS, grows with the canvas scale, and stays
  crisp at high or restored scales. `translate3d` is reserved for panning, SVG edges and tree links
  scale through their viewBox so `vector-effect: non-scaling-stroke` keeps every line exactly 1px
  at any zoom, density or card mode, and the inner graph keeps `will-change` only while its
  enter/leave animation runs.
- **Camera**: expansion, collapse, branch switches, keyboard navigation, and density changes
    **never change the card scale**; the shared camera animates/pan to focus the active panel so it
    stays visible in the wide side-by-side row layout (keyboard auto-expand frames the focused
    parent and new child span when they fit). `Fit` remains the explicit way to zoom the whole
    expanded tree to fit. The canvas uses the full viewport below the top bar; the bottom-left
    shortcut hint and bottom-right source line remain removed.
- **Leaf cards** (no explicit `graph`) drill into an **auto-generated contract detail graph** built
  from the card's own fields: `输入 / 数据权限 → 规则 → 质量门禁 → 输出`, with an optional
  `失败与降级` branch. Info cards with `points` instead expose their bullet points as a child
  card layer (mindmap-style), without input/output contract nodes.
- **Contract cards** inside that detail graph (`kind: "contract"`) drill one more level into an
  auto-generated **item graph**: a left-hand `ALL` root card fans out to one card per bullet
  (`IN / RULE / GATE / OUT / FAIL`). The permissions contract card first splits into
  `READ / WRITE / API / DENY` group cards, and each group then opens its item cards. The `ALL` root
  card opens the full group in the focus dialog.
- **Item cards** (`kind: "item"`) are the final atomic layer. Clicking one opens a Magic Hand-style
  **focus overlay** that morphs out of the clicked card rect into a large reading surface sized by
  the main page's 130% default scale (`focusTargetRect`, ~1064×686 on a 1440×900 viewport). The top
  bar hides and the canvas blurs/dims while it is open, matching Magic Hand's focus state.
  - Readable typography: title 25px × 1.3 = 32.5px, body lists 13px × 1.3 = 16.9px, section labels
    and meta 9.5px × 1.3 = 12.35px. Mobile keeps a full-height panel with 20px × 1.3 = 26px titles
    and 11.5px × 1.3 = 14.95px lists.
  - Functional action bar above the figure: previous/next item, copy (writes the full detail text
    and confirms `已复制`), and close. Clicking the dimmed canvas/backdrop or pressing `Esc` morphs
    the figure back to its origin card and closes. `← / →` keys also move across sibling items.
  - Desktop shows Magic Hand's sibling rail below the figure (clickable tiles jump to another item
    in the same group); the rail is hidden on narrow screens.
- An explicit `node.graph` always wins over the auto detail graph, so any card can be given a
  hand-authored child graph when its internal process deserves its own layout.
- Solid edges = required flow; dashed edges = optional steps. Intra-layer card edges are
  straight cubic S-curves (52% horizontal control points; same-row edges are a straight horizontal
  line). Inter-layer tree links are straight orthogonal channels. Both share the same 1px
  `rgb(var(--ink-rgb) / 0.13)` hairline, `stroke-width: 1` and `vector-effect:
  non-scaling-stroke`, so line thickness is identical at every canvas scale, card density and
  ultra-compact mode. Edges that skip over intermediate cards stay straight and pass behind those
  labels; ultra-compact labels are filled with the invisible page `--paper` color and paint above
  the edge SVG, so the line is masked behind the text instead of showing through it. Every line
  has a wide invisible hover target: hovering darkens the stroke and nudges it only to 1.4px
  (never thick), while hovering a card continues to highlight its connected intra-layer edges.
  No arrowheads or labels.
- Cards mirror Magic Hand's `task-summary` plate: ordinal on the left, compact status pill on the
  right, 11px two-line prompt, hairline divider, uppercase footer label (`Workflow · N steps ›`,
  `Detail`, `Contract`, `Item`, `Group`, `Guardrails`) and a two-line semibold summary. Expanded
  cards add a small `▾` badge in the head and a stronger border. Cards are 228×92 with the same
  radius, surface opacity, hover lift and note-card tint; the footer divider sits directly under
  the title (3px gap), and a two-line title keeps the summary to one line so the compact plate
  never clips. In ultra-compact mode only the 11px title remains, vertically centered in a
  transparent label whose width fits the title (24px single line, or 228×36 when wrapped to two
  lines; no border, pill, footer or hover plate). The full detail is always available in the
  focus overlay.
- Drag canvas or scroll (mouse wheel / two-finger trackpad) to pan; plain wheel scrolls both axes (Shift + wheel scrolls horizontally). Panning is smooth like Magic Hand's canvas: wheel and drag updates apply `translate3d` transforms directly to the DOM from a camera ref (layers and tree links) without a React render per event; React state and the remembered view sync once after the gesture settles (or before any camera button/focus action). The whole map is draggable including cards and pills, for mouse and touch/pen alike: panning engages only after a 6px touch slop (4px for mouse), so a plain click/tap still clicks cards while a drag pans the canvas and suppresses the trailing click; coalesced pointer events feed pointer sampling, and a touch/pen flick coasts with Magic Hand's exponential friction (`decayAxis`) before settling. While panning, cards stay flat with transitions disabled, and the stage disables iOS callouts, tap highlights and overscroll. Scale is only changed with the zoom `− / +` buttons and `Fit`, and the last scale is remembered across reloads; trackpad pinch / Ctrl-wheel gestures are ignored instead of zooming. Card density is adjusted separately with the `密度` `− / +` buttons, and the `超紧凑` toggle switches cards to title-only labels without touching the scale.
- Theme toggle respects `localStorage['magichand.theme']`; initial theme follows the existing
  Magic Hand bootstrap script in `index.html`.

## Editing the graph

> **Agents / automation:** read [`AGENTS.md`](AGENTS.md) first. It provides the compact CRUD
> guide (`npm run draw:crud -- ...` and `batch`), validation rules, data policy and the
> reproducible `npm run draw:crud:bench` benchmark.

Graphs are edited in the browser with the `编辑图表` prompt composer; user boards live in
`localStorage` and are never bundled into the repository.

- `data/default-document.ts` defines only the generic empty starting board (`title`, `phases`,
  one empty `graphs.flow`). There are no seeded user graphs, tables, workflows, or optimization
  lists in the default document.
- `data/ui-kit-summary.ts` contains the curated **built-in project boards** `UIkit · 设计、体验与
  进展` (id `builtin_uikit_summary`) documenting the UIkit design language and UILab progress, and
  `UILab · P0–P2 Todo 建议` (id `builtin_uilab_todo`) with suggested P0–P2 UILab todos and
  acceptance criteria. `data/draw-architecture.ts` contains the third curated board
  `Draw · 总览、架构与进展` (id `builtin_draw_architecture`) summarising Draw's overall
  architecture, capabilities and recent work. `readDrawBoardsStore()` appends each board once to a
  browser store when its id is missing, without removing or overwriting existing user boards; the
  newest injected
  board opens on first load, after which the stored active choice is honored. Once injected each
  behaves like any other board (can be archived, prompt-edited, and its stored copy is preserved;
  it is not re-injected or reset). Fresh/corrupt stores start with the newest built-in board
  active plus one empty `新图表` board.
- User boards are created/edited by the prompt agent and persisted to the server filesystem at
  `.magichand/draw-boards.json` (`GET/PUT /api/draw/boards`, revisioned optimistic concurrency);
  `localStorage['magichand.draw-boards.v1']` stays the instant cache/offline fallback. The first
  browser uploads existing local boards when the file is missing; devices poll the file revision
  every ~2s as a safety net (per-board merge on conflicts). `activeBoardId` is a per-device
  preference; existing user boards are preserved across reloads.
- **Cross-device realtime messages**: every successful PUT publishes one event on the existing
  `/api/events` SSE route via `?channel=draw-boards&since=<revision>` (same auth gate and proxy
  buffering-off location as Magic Hand events). Events carry `{ kind, seq, revision, at, actorId,
  changes, boards, removedBoardIds }`: `seq == revision` stays monotonic across restarts,
  `boards` holds snapshots of only the created/updated boards, and `changes` lists board plus
  per-node/edge/graph CRUD deltas computed with `draw/live-crud.ts`. Clients patch the store
  incrementally, skip their own `actorId` echo, and reuse the existing live-crud diff/transition
  (`NEW`/`UPD`/`DEL` cards + edges + `LIVE` feed `SYNC`). A reconnect replays missed events from
  the server's bounded in-memory history; if the gap is too old or the server restarted, the
  server sends a `resync` event and the client pulls the full snapshot and diffs it. Same-browser
  tabs still use the `storage` event.
- `node.graph` (string) points to another graph id in the same board; the card becomes a workflow
  card that expands that graph. Without `node.graph`, a card with `points` expands a bullet-card
  layer; otherwise the renderer synthesizes detail layers from `inputs`/`outputs`/`rules`/`gates`/
  `failures` when present.
- `node.col` / `node.row` place a card on that graph's local grid (0-based; 228×92 cards);
  missing coordinates are auto-placed. `order` is the step number on the card (0 = standalone
  note); `optional: true` renders a dashed card/edge; `phase` must match `phases[].id`.
- `edges[]` connect node ids inside the same graph; `kind: "optional"` renders a dashed edge.
- `inputs`, `outputs`, `reads`, `writes`, `apis`, `forbidden`, `rules`, `gates`, `failures` are
  rendered as detail lists in the focus dialog on leaf cards; empty lists are omitted. Info cards
  prefer plain `points` bullet lists.

## Tree binding & node RUN

- **Bind any graph board to a Magic Hand tree**: click the bottom-left tree pill (or run an unbound node) to open the binding modal, choose any active tree and confirm. The binding (`boundTreeId` / `boundTreeName`) is saved with the board (synced to the server file, cached in `localStorage`); after binding the tree name stays visible in the bottom-left pill (with a live count while nodes are running). Click the pill to change or unbind the tree.
- **Run any node**: right-click a card on desktop, or **long-press a card (~480 ms) on touch/pen/mobile**, to open the glass node menu and click **Run task**; `⌘Enter / Ctrl+Enter` also runs the focused, hovered, or Focus-detail node (Cmd+R is avoided because browsers reserve it for reload). While holding a card it shows subtle press feedback; moving the finger past 8 px cancels the long press so panning still works, and the trailing tap after a long press is suppressed so the card is not expanded or collapsed. Tapping anywhere outside the open menu dismisses it immediately on pointerdown (the synthesized click is swallowed so nothing underneath activates), and another pointerdown elsewhere cancels a still-pending hold. The whole draw surface defaults to non-selectable text (`user-select: none`, including menus/focus), while inputs, textareas and contenteditable fields remain selectable for typing and IME. Keyboard shortcut hints are hidden on small screens. The first RUN on an unbound board opens the binding modal; confirming **绑定并运行** creates the task immediately. The task is created with `POST /api/tasks` (`mode: inherit`, `sessionId: boundTreeId`) in the bound tree using a prompt built from the node's title, summary, points and contract fields.
- **Live progress on the card**: while the task is queued/running the card shows a `WAIT` / `RUN n%` chip, a live scan layer and bottom progress bar, and replaces the footer with the latest task activity (or queued/running status). Todo ratios drive determinate progress; tasks without todos use an indeterminate bar. Completion shows `DONE` with the outcome, errors show `ERR` with the error, and stopped tasks show `STOP`. Progress comes from the shared `/api/events?delta=1` stream with `/api/state` polling as fallback, and the last state is persisted per node so it survives reloads. One board can run multiple nodes concurrently; each node keeps its own task state.
- **Parent aggregate status**: when a leaf card inside a hidden child graph adds a task (node RUN) or starts executing, every ancestor workflow card folds the descendant runs into a compact aggregate chip (`WAIT 1/2` / `RUN 1/3` / `DONE 2` / `ERR 1/3`) with a `子任务：…` tooltip listing per-status counts. Aggregation recurses through nested `node.graph` child graphs, ignores deleted-card runs and graph cycles, updates live from the same run snapshots, shows a status dot in ultra-compact mode, and accents the parent border while children are active or failed. The chip animates when its state/count changes so progress is noticeable on the nearest visible parent without expanding the layer.
- **Auto-file new tree tasks (tree → draw)**: when a board bound to a tree has `p0`/`p1`/`p2` phases or graphs (such as「UILab · P0–P2 Todo 建议」), task nodes created in that tree are automatically filed into the matching P0/P1/P2 graph as cards (`P0 · TODO`, `P1 · TODO`, `P2 · TODO`). Classification checks an explicit priority marker (`P0 · …`, `优先级：P1`), then urgent keywords (`崩溃/丢失/阻塞/修复…` → P0), later keywords (`以后/后续/可选…` → P2), and defaults to P1. New cards are placed on the next free grid cell, keep the task prompt in their detail bullets, and get an initial live RUN snapshot; Draw's own node RUN tasks, notes/thoughts, and tasks already tracked by a card run are skipped. A per-board `autoTodos` ledger (task id → `{ graphId, nodeId }`, stored with the board and synced to the server file) makes the sync idempotent: cards are added once even across reloads/devices, user edits stay, and deleting a generated card is not undone. The active canvas reloads its document when a card is auto-filed without resetting the camera or expanded layers.
- **Dynamic tidy / reorg (`整理` button + `npm run draw:tidy`)**: the top-bar `整理` button re-flows every graph in the active board into a neat layout without resetting the camera or expanded layers. Edge-less graphs (todo lists, phase grids) pack by `order` into compact rows that preserve the board's column count (capped at 5 columns); graphs with edges use left-to-right layered columns by longest-path rank, with isolated notes packed beneath the flow. The tidy is a normal board position update: it bumps revision, persists/syncs to the server file, and on every connected device (including the current one) animates through the live CRUD path — cards glide from old cells to new cells while edges interpolate along the same `cubic-bezier(0.22, 1, 0.36, 1)` curve, the card update badge/flash is suppressed for pure position moves, and the LIVE feed shows one compact `整理布局 · N 张卡片` row. `npm run draw:tidy -- --file .magichand/draw-boards.json --board <id>` (or `--all`, `--dry-run`) applies the same engine from the CLI/agents; `tidy-layout.ts` is pure and returns the same board reference when already tidy.
- **Live CRUD transitions (tree / Agent / other tab)**: because draw data can change while a board is open (bound-tree auto-file, prompt Agent edits, or another tab/agent writing the shared browser store), the active document is diffed into node, edge and graph create/update/delete events instead of reloading the page. `Create` animates the new card in with a `NEW` badge (new edges draw in), `Update` flashes the card and `UPD` badge with the changed fields (updated edges pulse), and `Delete` keeps a short-lived ghost card/edge that plays an exit transition before disappearing. A compact top-center `LIVE` feed lists the batch counts and source (`TREE` / `AGENT` / `SYNC`) per incremental change and auto-clears; marks are transient and never saved into board data. Cross-tab store writes are picked up via the `storage` event while keeping the local active board choice if it still exists, and camera/expanded layers stay in place during live additions. Stores adopted from the server filesystem (`/api/draw/boards` polling) go through the same path, so changes made on another device animate as `SYNC`/`external` deltas too.

## User data policy

Draw graphs, boards, tables and workflow content created by users are **user data**. Never commit
them, never copy them into fixtures/tests/README examples, and keep them in git-ignored storage:
the server persists them in `.magichand/draw-boards.json` (with browser `localStorage` as cache)
or other git-ignored local storage. `.gitignore` blocks `draw/data/graphs/` and
other graph/table data paths as a safety net; `draw/data/default-document.ts` must stay generic
and empty. The only graph content in the repo is the curated built-in project documentation
boards in `draw/data/ui-kit-summary.ts` and `draw/data/draw-architecture.ts`; keep them project
documentation only and never put user-created content into them (tests and fixtures must
continue to use synthetic graphs).
