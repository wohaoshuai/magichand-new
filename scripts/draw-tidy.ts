/**
 * Tidy / auto-layout /draw board positions.
 *
 *   npm run draw:tidy -- --file .magichand/draw-boards.json --board <id>
 *   npm run draw:tidy -- --file .magichand/draw-boards.json --all
 *   npm run draw:tidy -- --file .magichand/draw-boards.json --dry-run
 *
 * Works on explicit local files only (user data policy): either the server
 * store envelope written by BoardFileStore or a raw DrawBoardsStore/board JSON.
 */
import fs from 'node:fs'
import path from 'node:path'
import { validateBoardStore } from '../server/board-files'
import type { DrawBoard, DrawBoardsStore } from '../draw/boards'
import { tidyBoardLayout } from '../draw/tidy-layout'

interface Args {
  file: string
  boardId: string | null
  all: boolean
  dryRun: boolean
  pretty: boolean
}

function fail(message: string): never {
  process.stderr.write(`${JSON.stringify({ ok: false, error: message })}\n`)
  process.exit(1)
}

function parseArgs(argv: string[]): Args {
  const args: Args = { file: '', boardId: null, all: false, dryRun: false, pretty: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--file') args.file = argv[++index] ?? ''
    else if (arg === '--board') args.boardId = argv[++index] ?? ''
    else if (arg === '--all') args.all = true
    else if (arg === '--dry-run') args.dryRun = true
    else if (arg === '--pretty') args.pretty = true
    else fail(`unknown argument: ${arg}`)
  }
  if (!args.file) fail('missing --file <path>')
  return args
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function atomicWrite(file: string, text: string, mode = 0o600): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    fs.writeFileSync(temp, text, { mode })
    fs.renameSync(temp, file)
  } finally {
    try {
      if (fs.existsSync(temp)) fs.unlinkSync(temp)
    } catch {
      // Ignore temp cleanup failures.
    }
  }
}

interface TidySummary {
  boardId: string
  changed: boolean
  moved: number
  graphIds: string[]
}

function tidyBoards(boards: DrawBoard[], args: Args): {
  boards: DrawBoard[]
  summaries: TidySummary[]
} {
  const active = args.boardId
    ? args.boardId
    : null
  let targetIds: Set<string>
  if (args.all) {
    targetIds = new Set(boards.map((board) => board.id))
  } else if (active) {
    targetIds = new Set([active])
  } else {
    fail('use --board <id> or --all to choose which board(s) to tidy')
  }
  const summaries: TidySummary[] = []
  const nextBoards = boards.map((board) => {
    if (!targetIds.has(board.id)) return board
    const result = tidyBoardLayout(board)
    summaries.push({
      boardId: board.id,
      changed: result.changed,
      moved: result.moved,
      graphIds: result.graphIds,
    })
    return result.board
  })
  return { boards: nextBoards, summaries }
}

const args = parseArgs(process.argv.slice(2))
const file = path.resolve(args.file)
if (!fs.existsSync(file)) fail(`file not found: ${file}`)
let parsed: unknown
try {
  parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
} catch {
  fail(`invalid JSON file: ${file}`)
}
if (!isRecord(parsed)) fail('file must contain a JSON object')

let mode: 'envelope' | 'store' | 'board'
if (parsed.kind === 'draw' && parsed.store !== undefined) mode = 'envelope'
else if (Array.isArray(parsed.boards)) mode = 'store'
else if (isRecord(parsed.graphs)) mode = 'board'
else fail('unsupported JSON shape: expected server envelope, board store or board')

if (mode === 'board') {
  const board = parsed as unknown as DrawBoard
  if (!args.all && args.boardId && args.boardId !== board.id) {
    fail(`board id mismatch: file has ${board.id}`)
  }
  const result = tidyBoardLayout(board)
  const summary = {
    ok: true,
    file,
    changed: result.changed,
    dryRun: args.dryRun,
    boards: [
      {
        boardId: board.id,
        changed: result.changed,
        moved: result.moved,
        graphIds: result.graphIds,
      },
    ],
  }
  if (result.changed && !args.dryRun) {
    atomicWrite(file, `${JSON.stringify(result.board, null, 2)}\n`)
  }
  process.stdout.write(`${JSON.stringify(summary, null, args.pretty ? 2 : 0)}\n`)
  process.exit(0)
}

const storeSource = mode === 'envelope' ? (parsed.store as DrawBoardsStore) : (parsed as unknown as DrawBoardsStore)
if (!storeSource || !Array.isArray(storeSource.boards)) fail('store must contain a boards array')
if (!args.all && !args.boardId) {
  args.boardId = storeSource.activeBoardId
}
const result = tidyBoards(storeSource.boards, args)
const changed = result.summaries.some((summary) => summary.changed)
const output = {
  ok: true,
  file,
  changed,
  dryRun: args.dryRun,
  boards: result.summaries,
}

if (changed && !args.dryRun) {
  if (mode === 'envelope') {
    const nextStore: DrawBoardsStore = { ...storeSource, boards: result.boards }
    const problem = validateBoardStore('draw', nextStore)
    if (problem) fail(problem)
    const revision = Number(parsed.revision)
    if (!Number.isFinite(revision) || revision < 0) fail('envelope revision is invalid')
    const envelope = {
      version: 1,
      kind: 'draw',
      revision: Math.floor(revision) + 1,
      updatedAt: new Date().toISOString(),
      store: nextStore,
    }
    atomicWrite(file, `${JSON.stringify(envelope, null, 2)}\n`)
  } else {
    atomicWrite(file, `${JSON.stringify({ ...storeSource, boards: result.boards }, null, 2)}\n`)
  }
}
process.stdout.write(`${JSON.stringify(output, null, args.pretty ? 2 : 0)}\n`)
