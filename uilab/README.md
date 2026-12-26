# Magic Hand UILab — `/UILab`

UILab is a standalone product beside `/draw`: a board-based library for **browsing, collecting,
recomposing and demoing UI components**. Its home board is a curated showcase of Magic Hand's
visual language, and every board can be managed through a local Magic Hand agent chat.

The default view is a clean **infinite canvas** with the live components placed directly on the
paper grid and only their titles underneath. Component previews are **directly interactive**:
clicks, buttons, inputs and demos run inside each preview instead of opening a detail sheet; the
detail sheet opens from the **info icon** or by clicking the item title. A **Grid** view is
available in settings. The UI scale is adjustable in settings and defaults to **130%** (fonts,
controls, cards and component previews scale together). Each board keeps its own **undo/redo**
history (toolbar buttons or `⌘/Ctrl+Z`, `⌘/Ctrl+Shift+Z` / `Ctrl+Y`). Components can be moved
without the pencil: **hold `⌘` (Meta) and drag any item preview** on desktop, or **long-press an
item preview (~460 ms) and drag** on desktop mouse/touch/mobile (desktop long press works with
mouse, touch and pen; hold still, then move). In edit mode, components can also be dragged with
the visible drag overlay. Panning also works when a drag starts **on top of a component preview**
or with the wheel/trackpad over a preview, unless the component owns that gesture
(inputs/editable controls, component pointer/touch handlers, or scrollable/wheel-handling areas);
a plain click on buttons/links still works, and holding still for long-press or holding `⌘`
continues to move the item instead of panning. Pan physics match the main Magic Hand canvas and
`/draw` via shared `src/lib/pan.ts`: mouse 4 px / touch+pen 6 px slop with an anchor at the slop
boundary, coalesced pointer sampling, direct mouse panning, and touch/pen flick inertia using
exponential friction (disabled under `prefers-reduced-motion`).

## Routes / entry

- Production URL: **`/UILab`** (case-insensitive `/uilab` also works).
- Magic Hand main app exposes it via a **UI Lab ↗** link in the desktop top bar
  (`src/components/TopBar.tsx`, next to Draw) and a UI Lab tab in the mobile tab bar
  (`src/components/MobileForest.tsx`, icon-only on narrow phones to keep all primary tabs visible).
  Both open `/UILab` in a new tab with `noopener noreferrer` and are hidden/visible alongside the
  existing Draw link at the same breakpoints.
- Standalone Vite HTML entry: `uilab.html` → `uilab/bootstrap.tsx`; it imports Magic Hand's
  shared tokens (`src/styles.css`, `src/theme.css`) plus `uilab/uilab.css`.
- `server/index.ts` serves `dist/uilab.html` for `/uilab` once the backend is restarted.
  For servers that predate that route, `src/main.tsx` lazily imports `uilab/bootstrap` when
  the pathname is `/UILab`/`/uilab`, so the product works without a backend restart.
- Dev only: `npx vite --host 127.0.0.1 --port 5190 --strictPort` → `http://127.0.0.1:5190/UILab`.
  Vite rewrites `/draw`, `/UILab` and `/uilab` to their HTML entries in dev/preview.
- Access stays behind Magic Hand's existing `/__gate` password gate, same as `/draw`.

## External component data (source of truth)

The real component data lives **outside** this repo in the private skill repo
[`wohaoshuai/ui-component-skill`](https://github.com/wohaoshuai/ui-component-skill)
(local checkout at `/home/contact/heyemmett/ui-component-skill`):

- `components/<id>/meta.json`, `preview.html`, `preview.css` — live component demos
- `tokens.css` — Magic Hand light/dark tokens used by previews
- `build-catalog.mjs` → committed `catalog.json`
- `SKILL.md` — agent workflow for browsing/composing/accumulating components
- `sources.md` — Magic Hand source map for the curated highlights

`npm run uilab:sync` runs `scripts/uilab-sync-catalog.mjs`, validates the external
`catalog.json` (schema v1, ids, previews, size caps) and updates the bundled snapshot
`uilab/data/catalog.json`. The first board is seeded from that snapshot on first load; user
created/recomposed components stay in browser localStorage, while the curated catalog is
refreshed from the external repo.

### Current showcase (7 highlights)

- **Task Summary Card** — paper plate, status pill, prompt + footer, hover lift, yellow focus ring
- **Bloom Curved Connector** — 1px cubic bezier `bloomLinkPath`, spring bloom, cool/warm/hot strokes
- **Focus Reading Sheet** — morphing reading panel at 130% scale with Copy / Close top bar
- **Prompt Composer** — quiet glass prompt pill expanding into a focused workspace
- **Topbar Glass Controls** — transparent topbar, status/activity links, Aa text-size stepper
- **Procedural Task Art** — deterministic seeded paper palettes + geometric SVG covers
- **Design Tokens & Motion Curve** — paper/ink/surface/live/highlight tokens and `--archive-ease`

## Boards, canvas & local data

- Boards are user data: persisted on the server filesystem at `.magichand/uilab-boards.json`
  (`GET/PUT /api/uilab/boards`, revisioned optimistic concurrency), with
  `localStorage['magichand.uilab-boards.v1']` as instant cache/offline fallback. The first browser
  uploads existing local boards when the file is missing; devices poll the revision every ~2s,
  merge per board on conflicts and adopt remote changes live (`activeBoardId` stays per-device).
  Realtime updates also arrive over the shared SSE route `/api/events?channel=uilab-boards&since=
  <revision>` (board snapshots/increments, replay + `resync` on gaps), so another device sees
  board/item edits immediately.
  Nothing in the repo ships seeded user boards beyond the catalog-derived showcase board.
- The board dropdown creates (`新建 Board`), switches and deletes boards (at least one board is
  always kept). New boards start empty and show compact add/Agent actions.
- **Settings** (`Scale`, `View`, `Theme`):
  - `Scale` defaults to **130%** (`localStorage['magichand.uilab-scale']`, 70%–160% step 10%).
    UILab chrome uses explicit CSS scaling via `--uilab-scale` (not an ancestor transform/zoom
    hack); preview iframes render at `480×300 × scale` design pixels with a matching internal
    CSS zoom so component fonts scale cleanly with the UI.
  - `View` switches between **Canvas** (default) and **Grid** (`localStorage['magichand.uilab-view']`).
  - `Theme` switches Day / Night and stays on Magic Hand's `magichand.theme` key.
- **Infinite canvas** (`UiLabCanvas`):
  - Each item has a persisted base-world position (`item.x`, `item.y`) rendered at
    `position × scale`; item previews are `480×300 × scale` with only the title below
    (no card chrome or metadata). Seeded/new items are placed in a 2-column showroom grid;
    newly added/agent-created items are moved into view.
  - Panning: drag any empty canvas area, drag the title-row gutter, wheel/trackpad scroll, or
    drag/wheel **directly over a component preview**. Previews stay live interactive regions:
    dragging over a preview pans after the shared slop threshold (mouse 4 px, touch/pen 6 px,
    anchored at the boundary so there is no dead-zone jump) and keeps the component's own
    events when the target is an input/editable control, has component-authored
    pointerdown/mousedown/touchstart/wheel handlers (or pointer capture / preventDefault /
    stopPropagation), is a scrollable area, or uses `data-uillab-own-gesture` /
    `data-uillab-longpress` / `data-uillab-own-wheel`; a plain tap still fires clicks inside the
    preview, and trailing clicks after a pan are suppressed. Holding still ~460 ms or holding
    `⌘` still drags the item instead of panning.
    Pan gestures use the shared `src/lib/pan.ts` physics: coalesced pointer samples, `panVelocity`
    release speed, direct mouse panning, and touch/pen flick inertia via exponential friction
    (`PAN_FRICTION` / `PAN_STOP_SPEED`; disabled under `prefers-reduced-motion`). On the
    unbounded canvas there are no pan limits/edge springs (like `/draw`). Wheel deltas honor
    `deltaMode` and shift+wheel maps vertical to horizontal; ctrl/meta+wheel (pinch) is swallowed
    and never zooms or pans; a new pointer down, wheel, item drag or board switch cancels any
    coasting inertia.
    Clicking the title or the info icon opens the detail sheet; `Esc` exits edit mode.
  - **Direct move gestures**: holding `⌘` (Meta) makes previews draggable (grab overlay) without
    entering edit mode, including when the key is pressed while a preview iframe has focus; the
    Cmd state, panning and long-press gestures are forwarded from the sandboxed preview via
    `postMessage`. Holding still on a preview for ~460 ms (mouse, touch or pen) starts an item
    drag; movement over 6 px before the threshold starts a canvas pan instead (component-owned
    events still win, and the trailing click after a pan is suppressed). Only a real window blur
    cancels a pending press/long-press (blurring an inner input does not). Long-press drag movements are forwarded as
    screen-space deltas (not iframe-local coordinates), so the moving iframe cannot feed its own
    translation back into the drag and cause position drift; the dragged item tracks the pointer
    1:1. Every canvas preview shows a quiet external dashed bounds outline by default (no edit
    mode needed); the hovered/held item's outline brightens and the dragged item gets the active
    highlight.
    **Internal long-press events take priority**: the bridge detects component-owned
    `pointerdown` / `mousedown` / `touchstart` listeners (including inline handlers), pointer
    capture, and `preventDefault()` / `stopPropagation()` claims; editable controls, text selection,
    and components using `data-uillab-longpress` or `data-uillab-own-gesture` (or dispatching
    `uilab-longpress-claim`) keep their own gesture instead of starting a board drag.
    Both gestures commit through the same `moveBoardItem` path, so they are undoable/redoable,
    and the canvas view no longer re-fits on item moves/edits/release (only on board switch or
    explicit Fit/resize before interaction; add-item reveal panning runs once per added item).
  - **Edit mode** (pencil icon): previews pause interaction and become draggable, and the dashed
    bounds outline brightens; the title row shows the info icon and a remove ×;
    positions are committed on drag end, scaled back to base units, persisted and survive reload.
- **Grid view**: same live components in a responsive grid (2 columns at 1440px / 130%), with
  only the preview + title row; previews are directly interactive, and the title or info icon
  opens detail; hover × removes. No header, repo links, stats, versions, filters or footer text
  are rendered.
- **Undo / redo**: every board keeps a per-board history stack (50 steps). Add, remove, move and
  Agent board updates are undoable; the toolbar undo/redo buttons are disabled when empty and
  `⌘/Ctrl+Z`, `⌘/Ctrl+Shift+Z` and `Ctrl+Y` work outside text inputs and dialogs. Switching boards
  keeps each board's stack; history is not persisted across reloads. Board create/delete stay
  destructive (delete already asks for confirmation).
- Preview HTML/CSS renders in a sandboxed iframe (`sandbox="allow-scripts allow-forms"`, no
  same-origin) with `catalog.baseCss` injected before item CSS. Cards/picker/canvas/focus all use
  `UiPreviewFrame` (480×300 design viewport scaled to fit, crisp internal zoom), with pointer
  interaction enabled on canvas (outside edit mode), grid and focus previews. Day/Night passes
  `data-theme` into every preview. Canvas previews additionally inject the `postMessage` gesture
  bridge (Cmd key state and long-press drag for mouse/touch/pen, with component long-press
  listeners taking priority) and set `touch-action: none` inside the iframe so the browser does
  not cancel a long-press drag with native scrolling; grid/focus previews keep their normal native
  interaction.

## Agent chat

The floating composer (`Agent` button, bottom center) uses the same Magic Hand Agent API as
`/draw` (`POST /api/sessions`, `POST /api/tasks`, `GET /api/events` with `/api/state` polling):

- Each board owns a Magic Hand tree/session titled `UILab · <board title>` (`sessionId` stored
  on the board; a missing/deleted session is recreated automatically on 404/409).
- The prompt embeds the current board summary (item ids, kinds, captions; **not** full existing
  preview code) and the current external catalog snapshot (`baseCss` + component previews) so
  the agent can place existing components by id or recompose new ones.
- The agent must answer with one fenced `magic-uilab` JSON block plus `magic-meta`:

```json
{
  "title": "Optional new board title",
  "subtitle": "Optional new subtitle",
  "remove": ["existing-item-id"],
  "add": [
    { "componentId": "task-summary-card", "caption": "Optional note" },
    {
      "kind": "component",
      "title": "Curved Summary Row",
      "description": "Composed from the card and bloom link.",
      "tags": ["composed"],
      "tokens": ["--archive-ease", "--highlight"],
      "preview": { "html": "<div>...</div>", "css": ".card{...}" }
    },
    {
      "kind": "demo",
      "title": "Onboarding Demo",
      "description": "A self-contained HTML demo page.",
      "preview": { "html": "<main>...</main>", "css": "main{...}" }
    }
  ]
}
```

- Items not listed in `remove` are preserved. `add` entries are normalized and validated:
  catalog ids must exist, custom/demo entries need a title plus non-empty preview HTML/CSS within
  size caps (HTML ≤ 40k chars, CSS ≤ 20k chars), max 30 items per board. A full `items`
  replacement is also accepted defensively by the parser.
- The composer shows queued/running progress, the final summary and errors; draft input is kept
  on failure. While a board agent is running the composer locks its submit button.
- The agent does **not** write back to `ui-component-skill` automatically yet: new components
  can be copied from the detail sheet / exported from the board and curated into the external
  repo (`components/<id>/…` → `node build-catalog.mjs` → `npm run uilab:sync`).

## Source map (this repo)

| File | Role |
| --- | --- |
| `uilab/types.ts` | Catalog, board/item and agent reply types |
| `uilab/catalog.ts` | Bundled catalog validation/loading (`uilab/data/catalog.json`) |
| `uilab/boards.ts` | Store normalization, seeded first board, board/item CRUD, localStorage, positions/move |
| `uilab/history.ts` | Per-board undo/redo snapshot stacks for board edits |
| `uilab/layout.ts` | Canvas base dimensions, 2-column showroom slots and next-free-position helper |
| `uilab/scale.ts` | UI scale (default 130%) + view-mode persistence/clamping |
| `uilab/prompt.ts` | Agent prompt builder, `magic-uilab` parser + applying add/remove/compose |
| `uilab/agent.ts` | Magic Hand Agent session/task/SSE client (same endpoint contract as `/draw`) |
| `uilab/UILabApp.tsx` | App shell/state wiring (canvas ↔ grid, scale/theme/view, agent runs, modal state) |
| `uilab/components/UiLabTopBar.tsx` | Minimal board pill, icon controls and Settings popover |
| `uilab/components/UiLabCanvas.tsx` | Infinite canvas scale-aware layout, pan/click/reveal, edit-mode drag & move |
| `uilab/components/UiPreviewFrame.tsx` | Scaled/crisp live preview iframe (fit-to-box, optional interactive) |
| `uilab/components/*` | Grid card, focus sheet, catalog picker, composer, icons |
| `uilab/uilab.css` | Complete product surface styles (paper/glass/hairline/dark/responsive) |
| `uilab/data/catalog.json` | Snapshot synced by `npm run uilab:sync` (do not hand-edit) |
| `scripts/uilab-sync-catalog.mjs` | External repo → snapshot sync + schema validation |
| `tests/uilab.test.ts` | Catalog/board/store/agent prompt/parse/apply tests |

## Verify & build

```sh
npm run typecheck
npx vitest run tests/uilab.test.ts
# isolated production build (does not touch dist):
MAGICHAND_BUILD_OUT_DIR=.tmp/uilab-build npm run build
# after an isolated build is verified, publish assets first and HTML last (see root AGENTS.md)
```

Live agent requests require a signed-in Magic Hand session and an online DSH runtime; offline
tests mock the session/task/state endpoints. Playwright verification covers the 130% default
scale and settings persistence, canvas pan/drag/click-to-open, edit-mode item movement and
position persistence, grid view, board switching, catalog picker, focus sheet, composer,
mocked agent apply, Day/Night and mobile layouts.
