# /draw agent CRUD guide (fast path)

Use this file first when you need to **create / read / update / delete** draw graph data.
It replaces reading `README.md` + `ARCHITECTURE.md` + `types.ts` + `boards.ts` for normal CRUD.

> **User data policy:** draw graphs/boards are user data. Operate only on local/untracked
> files (e.g. `.tmp/...`, `.magichand/...`, or files the user explicitly provides). Never commit
> user graph content, never copy it into tests/README, and keep `draw/data/default-document.ts`
> generic and empty. The repo ships an empty starting document plus curated built-in project
> boards (`draw/data/ui-kit-summary.ts` and `draw/data/draw-architecture.ts`, each injected once
> when missing); user boards are persisted in the git-ignored server file
> `.magichand/draw-boards.json` (API `/api/draw/boards`) with browser
> `localStorage['magichand.draw-boards.v1']` as cache/fallback.

## One command for CRUD

```sh
npm run draw:crud -- <command> --file <path> [flags]
# equivalent: npx tsx scripts/draw-crud.ts <command> --file <path> [flags]
```

- `--file` accepts three JSON shapes (auto-detected): a **store** (`{ boards, activeBoardId }`),
  a single **board** (has `id`, `revision`, `graphs`), or a **document** (`{ graphs, ... }`).
- Output is compact JSON on stdout; errors are `{"ok":false,"error":"..."}` on stderr with exit 1.
  Add `--pretty` for human-readable JSON.
- Mutating commands validate references, auto-fill new node defaults/coordinates, add new phase
  ids, and bump the board `revision`/`updatedAt`. Run `validate` (or `validate --fix` for legacy
  hand-written JSON) after bulk edits; stale files are never normalized behind your back.
- Use `--board <id>` on store files when not operating on `activeBoardId`.
- `--graph` is always the **target graph container**. For a node's drill-down pointer use
  `--field graph=<childGraphId>` (or `--json '{"graph":"..."}'`).

### Read

```sh
npm run draw:crud -- list --file .tmp/graph.json                  # store: boards; board/doc: graphs
npm run draw:crud -- list --file .tmp/graph.json --graph flow     # graph nodes + edges
npm run draw:crud -- get  --file .tmp/graph.json --graph flow --node n2
npm run draw:crud -- find --file .tmp/graph.json --query "draft" [--active-only]
npm run draw:crud -- get  --file .tmp/graph.json                  # whole active board/document (large)
```

### Create

```sh
# new store (default kind) / board / document; optional --id sets the board id
npm run draw:crud -- create --file .tmp/graph.json --title "My Graph" [--graph flow] [--id board-1]
npm run draw:crud -- create --file .tmp/doc.json --kind document --title "My Graph" --graph main

# add board to store (becomes active), add graph, add node, add edge
npm run draw:crud -- add-board --file .tmp/graph.json --title "Second" --graph flow [--id board-2]
npm run draw:crud -- add-graph --file .tmp/graph.json --id workflow --title "Workflow"
npm run draw:crud -- add-node --file .tmp/graph.json --graph flow --id n1 --title "Research" \
  --summary "Collect facts" --points "one|two" --phase research --col 0 --row 0
npm run draw:crud -- add-node --file .tmp/graph.json --graph flow --id n2 --title "Draft" \
  --field graph=workflow            # n2 drills into the workflow child graph
npm run draw:crud -- add-edge --file .tmp/graph.json --graph flow --from n1 --to n2 \
  [--kind main|optional|feedback] [--label "..."]
```

### Update

```sh
# update node fields: repeatable --set key=value, --field key=value, --json '{...}', --unset key
npm run draw:crud -- update-node --file .tmp/graph.json --graph flow --id n1 \
  --set "title=Research v2" --set "summary=Updated facts" --field "points=a|b|c" --unset phase
npm run draw:crud -- update-graph --file .tmp/graph.json --graph flow --set "title=Main Flow"
npm run draw:crud -- update-document --file .tmp/graph.json --set "subtitle=New subtitle"
npm run draw:crud -- archive-board --file .tmp/graph.json --board <boardId>
npm run draw:crud -- restore-board --file .tmp/graph.json --board <boardId>
```

List fields (`points`, `inputs`, `outputs`, `reads`, `writes`, `apis`, `forbidden`, `rules`,
`gates`, `failures`) accept `a|b|c` or a JSON array. Numbers: `order`, `col`, `row`. Booleans:
`--optional` or `--field optional=true`. Unknown node fields and changing `node.id` are rejected.

### Delete

```sh
npm run draw:crud -- delete-node  --file .tmp/graph.json --graph flow --id n2   # cascades incident edges
npm run draw:crud -- delete-edge  --file .tmp/graph.json --graph flow --from n1 --to n2 [--kind ...]
npm run draw:crud -- delete-graph --file .tmp/graph.json --id workflow         # clears node.graph refs / startGraph
npm run draw:crud -- delete-board --file .tmp/graph.json --board <boardId>     # store only, keeps last board
npm run draw:crud -- validate     --file .tmp/graph.json [--fix]
```

### Batch (fastest for multiple edits)

`batch` reads the file once, applies an ordered JSON array of CRUD operations in memory, validates
each operation, and writes once. Read-only `list/get/find` ops are allowed; `create`, `validate`
and nested `batch` must be separate commands.

```sh
npm run draw:crud -- batch --file .tmp/graph.json --ops '[
  {"command":"add-node","graph":"flow","id":"a","title":"A"},
  {"command":"add-node","graph":"flow","id":"b","title":"B"},
  {"command":"add-edge","graph":"flow","from":"a","to":"b"},
  {"command":"update-node","graph":"flow","id":"a","set":["summary=Done"]}
]'
npm run draw:crud -- validate --file .tmp/graph.json
```

## Tidy board layout (fast path)

```sh
# auto-arrange card col/row for one board / every board in a local store or server envelope
npm run draw:tidy -- --file .magichand/draw-boards.json --board <boardId> [--dry-run] [--pretty]
npm run draw:tidy -- --file .magichand/draw-boards.json --all [--dry-run]
```

Edge-less graphs pack by `order` into compact rows preserving their current column count (capped at 5);
graphs with edges use left-to-right layered columns (longest-path rank) with isolated notes packed
beneath. The command only writes explicit local files, bumps the envelope revision, validates the
store, and keeps user content out of the repo. In the browser, the top-bar `整理` button performs
the same tidy and triggers the live-CRUD reorg glide animation.

## Data model (minimum you need)

```ts
DrawDocument { version, title, subtitle?, description?, sourceDoc?, startGraph,
  phases: { id, label, title }[], graphs: Record<string, {
    title, subtitle?, description?, nodes: DrawNode[], edges: DrawEdge[] }> }

DrawNode { id, order, kicker, phase, title, summary, col, row,
  optional?, kind?: 'step'|'note'|'contract'|'item', label?, categoryTitle?, categoryShort?,
  graph?, points?, inputs?, outputs?, reads?, writes?, apis?, forbidden?, rules?, gates?, failures? }

DrawEdge { from, to, label?, kind?: 'main'|'optional'|'feedback' }

DrawBoard extends DrawDocument {
  id, createdAt, updatedAt, revision, sessionId?, lastAgent?, archivedAt? }
DrawBoardsStore { version: 1, boards: DrawBoard[], activeBoardId: string }
```

- `startGraph` must be a key in `graphs`. Node ids unique per graph; edges reference node ids in the
  **same** graph; no self-loops; max 30 graphs / 80 nodes / 200 edges per graph.
- `phase` must be in `phases[].id` (new phase ids are auto-added by normalization).
- Missing `col`/`row` are auto-placed on a compact grid; `order` defaults to position, `kicker` to
  `STEP`, `phase` to the first phase. `optional: true` renders dashed; `node.graph` makes a
  workflow card that expands that child graph. Leaf cards preferably use `points` bullets;
  `inputs/outputs/...` are optional contract fields shown in Focus detail.
- `archivedAt` hides a board from the active switcher; at least one active board must remain.
- Board metadata may also include `boundTreeId` / `boundTreeName` (the Magic Hand tree bound for
  node RUN), `runs` (per-node `{ taskId, status, ... }` keyed by `graphId:nodeId`), and
  `autoTodos` (tree task id → `{ graphId, nodeId }` ledger for auto-filed P0–P2 tree tasks). CRUD
  and validation preserve these fields as metadata; they are not part of `DrawDocument`.

## Fast workflow

1. Read this file only; inspect the target file with `list`/`get`/`find` (compact JSON).
2. For multiple edits use one `batch` command (single read/write); use individual `draw:crud` commands for single edits.
3. Run `validate` after multi-step edits (or `validate --fix` for legacy/hand-written JSON).
4. Run tests/benchmark when changing the tool or docs:
   ```sh
   npx vitest run tests/draw-crud.test.ts
   npm run draw:crud:bench     # prints context + CRUD benchmark; report in ../reports/
   npm run typecheck
   ```
5. Only change app UI/source files via the ownership map in `draw/ARCHITECTURE.md`; do not run a
   production build/publish from CRUD-only tasks.

## Benchmark (why this guide is faster)

`npm run draw:crud:bench` compares:

- **Context**: reading this guide vs reading `README.md` + `ARCHITECTURE.md` + `types.ts` +
  `boards.ts` + `default-document.ts`.
- **Agent tool calls**: baseline reads/writes a full JSON file per edit (plus 5 doc reads) vs one
  guide read + `create` + `batch` + `validate` commands for the whole sequence.
- **Execution latency**: the same create/update/delete/archive/validate sequence via
  `draw-crud` (in-memory batch, one write) vs naive full-file JSON editing (measured offline,
  repeated).
- **Output budget**: compact command JSON vs full-file reads/writes.

It writes `draw-crud-benchmark-<date>.md` and `.json` under `../reports/` (outside the repo)
(or `--out-dir`). Rules and synthetic tests live in `tests/draw-crud.test.ts`.
