/** Prompt-editable /draw graph boards: model, validation and local persistence. */

import type { DrawDocument, DrawEdge, DrawGraphDef, DrawNode, DrawPhase } from './types'
import { defaultDrawDocument } from './data/default-document'
import { DRAW_BOARDS_CHANGE_EVENT } from '../src/lib/board-store-sync'
import {
  UILAB_TODO_BOARD_ID,
  UIKIT_SUMMARY_BOARD_ID,
  uiKitSummaryDocument,
  uiLabTodoDocument,
} from './data/ui-kit-summary'
import {
  DRAW_ARCHITECTURE_BOARD_ID,
  drawArchitectureDocument,
} from './data/draw-architecture'
import type { DrawNodeRun } from './node-runs'

export interface DrawBoardAgentNote {
  prompt: string
  summary: string
  at: string
}

/** One Magic Hand tree task auto-filed as a card on this board. */
export interface AutoTodoRef {
  graphId: string
  nodeId: string
}

export interface DrawBoard extends DrawDocument {
  id: string
  createdAt: string
  updatedAt: string
  revision: number
  /** Magic Hand tree (session) that edits this graph, created lazily. */
  sessionId?: string
  /** Magic Hand tree bound to this board for node RUN tasks. */
  boundTreeId?: string
  boundTreeName?: string
  /**
   * Ledger of tree tasks auto-filed into this board, keyed by task id.
   * Keeps sync idempotent and preserves manual edits/removals of those cards.
   */
  autoTodos?: Record<string, AutoTodoRef>
  /** Latest per-node RUN state, keyed by `${graphId}:${nodeId}`. */
  runs?: Record<string, DrawNodeRun>
  lastAgent?: DrawBoardAgentNote
  /** Set when the graph is archived; archived boards keep all content. */
  archivedAt?: string
}

export interface DrawBoardsStore {
  version: 1
  boards: DrawBoard[]
  activeBoardId: string
}

export interface ParsedGraphReply {
  document: unknown
  summary?: string
}

export const DRAW_BOARDS_STORAGE_KEY = 'magichand.draw-boards.v1'
export const GRAPH_PROMPT_MAX_CHARS = 23000
export const GRAPH_SESSION_TITLE_PREFIX = '图表 · '

const MAX_GRAPHS = 30
const MAX_NODES_PER_GRAPH = 80
const MAX_EDGES_PER_GRAPH = 200
const MAX_TITLE = 120
const MAX_SUBTITLE = 240
const MAX_TEXT = 500
const MAX_NODE_FIELD = 400
const MAX_LIST_ITEMS = 30
const MAX_MESSAGES = 4000

function nowIso(): string {
  return new Date().toISOString()
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`
  }
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asText(value: unknown, max = MAX_NODE_FIELD): string {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
  return text.trim().slice(0, max)
}

function asOptionalText(value: unknown, max = MAX_NODE_FIELD): string | undefined {
  const text = asText(value, max)
  return text || undefined
}

function asStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items = value
    .map((item) => asText(item, 320))
    .filter(Boolean)
    .slice(0, MAX_LIST_ITEMS)
  return items.length > 0 ? items : undefined
}

function sanitizeGraphId(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 48)
}

function defaultPhases(): DrawPhase[] {
  return [{ id: 'flow', label: '01 · FLOW', title: 'Flow' }]
}

function normalizePhases(raw: unknown, fallback: DrawPhase[]): DrawPhase[] {
  const list: DrawPhase[] = []
  const seen = new Set<string>()
  const addPhase = (idInput: string, labelInput?: string, titleInput?: string) => {
    const id = sanitizeGraphId(idInput)
    if (!id || seen.has(id)) return
    seen.add(id)
    const title = asText(titleInput, 80) || id
    const label =
      asText(labelInput, 60) ||
      `${String(list.length + 1).padStart(2, '0')} · ${title.toUpperCase()}`
    list.push({ id, label, title })
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!isRecord(item)) continue
      addPhase(asText(item.id, 40), asText(item.label, 60), asText(item.title ?? item.id, 80))
    }
  }
  if (list.length === 0) {
    const source = Array.isArray(fallback) && fallback.length > 0 ? fallback : defaultPhases()
    for (const phase of source) addPhase(phase.id, phase.label, phase.title)
  }
  return list.length > 0 ? list : defaultPhases()
}

function normalizeNodes(
  rawNodes: unknown,
  phases: DrawPhase[],
  phaseIds: Set<string>,
  graphIds: Set<string>,
): DrawNode[] {
  if (!Array.isArray(rawNodes)) return []
  const nodes: DrawNode[] = []
  const seenIds = new Set<string>()
  const pendingCoords: Array<{ node: DrawNode; index: number }> = []
  const coords = new Set<string>()

  rawNodes.slice(0, MAX_NODES_PER_GRAPH).forEach((raw, index) => {
    if (!isRecord(raw)) return
    const baseId = asText(raw.id, 60) || `node-${index + 1}`
    let id = baseId
    let suffix = 2
    while (seenIds.has(id)) {
      id = `${baseId}-${suffix}`
      suffix += 1
    }
    seenIds.add(id)

    const rawKind = asText(raw.kind, 20)
    const kind: DrawNode['kind'] =
      rawKind === 'step' || rawKind === 'note' || rawKind === 'contract' || rawKind === 'item'
        ? rawKind
        : undefined
    const label = asOptionalText(raw.label, 24)
    const orderRaw = Number(raw.order)
    const order =
      Number.isFinite(orderRaw) && orderRaw >= 0
        ? Math.floor(orderRaw)
        : kind === 'note' && !label
          ? 0
          : index + 1

    let phaseId = sanitizeGraphId(asText(raw.phase, 40))
    if (!phaseId) phaseId = phases[0]?.id ?? 'flow'
    if (!phaseIds.has(phaseId)) {
      const title = phaseId
      const nextIndex = phases.length + 1
      const phase: DrawPhase = {
        id: phaseId,
        label: `${String(nextIndex).padStart(2, '0')} · ${title.toUpperCase()}`,
        title,
      }
      phases.push(phase)
      phaseIds.add(phaseId)
    }

    const rawGraph = asOptionalText(raw.graph, 60)
    const graph = rawGraph && graphIds.has(rawGraph) ? rawGraph : undefined
    const optional = raw.optional === true ? true : undefined
    const categoryTitle = asOptionalText(raw.categoryTitle, 120)
    const categoryShort = asOptionalText(raw.categoryShort, 24)

    const node: DrawNode = {
      id,
      order,
      kicker: asText(raw.kicker, 40) || 'STEP',
      phase: phaseId,
      title: asText(raw.title, 200) || '未命名卡片',
      summary: asText(raw.summary, MAX_TEXT),
      col: 0,
      row: 0,
      ...(optional ? { optional } : {}),
      ...(kind ? { kind } : {}),
      ...(label ? { label } : {}),
      ...(categoryTitle ? { categoryTitle } : {}),
      ...(categoryShort ? { categoryShort } : {}),
      ...(graph ? { graph } : {}),
      ...(asStringList(raw.points) ? { points: asStringList(raw.points) } : {}),
      ...(asStringList(raw.inputs) ? { inputs: asStringList(raw.inputs) } : {}),
      ...(asStringList(raw.outputs) ? { outputs: asStringList(raw.outputs) } : {}),
      ...(asStringList(raw.reads) ? { reads: asStringList(raw.reads) } : {}),
      ...(asStringList(raw.writes) ? { writes: asStringList(raw.writes) } : {}),
      ...(asStringList(raw.apis) ? { apis: asStringList(raw.apis) } : {}),
      ...(asStringList(raw.forbidden) ? { forbidden: asStringList(raw.forbidden) } : {}),
      ...(asStringList(raw.rules) ? { rules: asStringList(raw.rules) } : {}),
      ...(asStringList(raw.gates) ? { gates: asStringList(raw.gates) } : {}),
      ...(asStringList(raw.failures) ? { failures: asStringList(raw.failures) } : {}),
    }

    const colRaw = Number(raw.col)
    const rowRaw = Number(raw.row)
    if (
      Number.isFinite(colRaw) &&
      Number.isFinite(rowRaw) &&
      colRaw >= 0 &&
      rowRaw >= 0 &&
      Math.floor(colRaw) === colRaw &&
      Math.floor(rowRaw) === rowRaw
    ) {
      node.col = colRaw
      node.row = rowRaw
      coords.add(`${node.col},${node.row}`)
    } else {
      pendingCoords.push({ node, index })
    }
    nodes.push(node)
  })

  // Missing coordinates (common for agent-added cards) get the next free grid cell.
  const columns = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(Math.max(1, nodes.length)))))
  const place = (node: DrawNode, startIndex: number) => {
    let cursor = startIndex
    for (let attempt = 0; attempt < 10000; attempt += 1) {
      const col = cursor % columns
      const row = Math.floor(cursor / columns)
      cursor += 1
      if (!coords.has(`${col},${row}`)) {
        node.col = col
        node.row = row
        coords.add(`${col},${row}`)
        return
      }
    }
  }
  for (const entry of pendingCoords) place(entry.node, entry.index)
  return nodes
}

function normalizeEdges(rawEdges: unknown, nodeIds: Set<string>): DrawEdge[] {
  if (!Array.isArray(rawEdges)) return []
  const edges: DrawEdge[] = []
  const seen = new Set<string>()
  for (const raw of rawEdges.slice(0, MAX_EDGES_PER_GRAPH)) {
    if (!isRecord(raw)) continue
    const from = asText(raw.from, 60)
    const to = asText(raw.to, 60)
    if (!from || !to || from === to) continue
    if (!nodeIds.has(from) || !nodeIds.has(to)) continue
    const rawKind = asText(raw.kind, 20)
    const kind: DrawEdge['kind'] =
      rawKind === 'optional' || rawKind === 'feedback' || rawKind === 'main' ? rawKind : undefined
    const key = `${from}>${to}:${kind ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    const label = asOptionalText(raw.label, 80)
    edges.push({ from, to, ...(label ? { label } : {}), ...(kind ? { kind } : {}) })
  }
  return edges
}

/**
 * Validate and normalize an agent-edited graph document. Tolerant on layout
 * and phase additions, strict on graph/edge references, with hard size caps.
 */
export function normalizeGraphDocument(raw: unknown, fallback: DrawDocument): DrawDocument | null {
  if (!isRecord(raw)) return null
  let candidate: Record<string, unknown> = raw
  if (!isRecord(candidate.graphs)) {
    if (isRecord(candidate.document)) candidate = candidate.document
    else if (isRecord(candidate.board)) candidate = candidate.board
  }
  if (!isRecord(candidate.graphs)) return null
  const rawGraphs = candidate.graphs
  if (!isRecord(rawGraphs)) return null

  const entries = Object.entries(rawGraphs).slice(0, MAX_GRAPHS)
  const graphIds = new Set<string>()
  for (const [rawId] of entries) {
    const id = sanitizeGraphId(rawId)
    if (id) graphIds.add(id)
  }
  if (graphIds.size === 0) return null

  const phases = normalizePhases(candidate.phases, fallback.phases)
  const phaseIds = new Set(phases.map((phase) => phase.id))
  const graphs: Record<string, DrawGraphDef> = {}
  for (const [rawId, rawDef] of entries) {
    const id = sanitizeGraphId(rawId)
    if (!id || graphs[id] || !isRecord(rawDef)) continue
    const nodes = normalizeNodes(rawDef.nodes, phases, phaseIds, graphIds)
    const nodeIds = new Set(nodes.map((node) => node.id))
    const edges = normalizeEdges(rawDef.edges, nodeIds)
    const title = asText(rawDef.title, MAX_TITLE) || id
    const subtitle = asOptionalText(rawDef.subtitle, MAX_SUBTITLE)
    const description = asOptionalText(rawDef.description, MAX_TEXT)
    graphs[id] = {
      title,
      ...(subtitle ? { subtitle } : {}),
      ...(description ? { description } : {}),
      nodes,
      edges,
    }
  }
  if (Object.keys(graphs).length === 0) return null

  const requestedStart = sanitizeGraphId(asText(candidate.startGraph, 60))
  const startGraph = requestedStart && graphs[requestedStart] ? requestedStart : Object.keys(graphs)[0]
  const title = asText(candidate.title, MAX_TITLE) || fallback.title
  const subtitle = asText(candidate.subtitle, MAX_SUBTITLE) || fallback.subtitle || ''
  const description = asOptionalText(candidate.description, MAX_TEXT) ?? fallback.description
  const sourceDoc = asOptionalText(candidate.sourceDoc, 200) ?? fallback.sourceDoc
  return {
    version: asText(candidate.version, 20) || fallback.version || '1.1',
    title,
    subtitle,
    ...(description ? { description } : {}),
    ...(sourceDoc ? { sourceDoc } : {}),
    startGraph,
    phases,
    graphs,
  }
}

function createBuiltInBoard(id: string, source: DrawDocument): DrawBoard {
  const now = nowIso()
  const document: DrawDocument =
    typeof structuredClone === 'function'
      ? structuredClone(source)
      : JSON.parse(JSON.stringify(source)) as DrawDocument
  return {
    ...document,
    id,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  }
}

/** Built-in curated board: project documentation injected once if missing. */
export function createBuiltInUiKitBoard(): DrawBoard {
  return createBuiltInBoard(UIKIT_SUMMARY_BOARD_ID, uiKitSummaryDocument)
}

/** Built-in curated board: suggested P0–P2 UILab todos, injected once if missing. */
export function createBuiltInUiLabTodoBoard(): DrawBoard {
  return createBuiltInBoard(UILAB_TODO_BOARD_ID, uiLabTodoDocument)
}

/** Built-in curated board: Draw architecture, capabilities and recent work. */
export function createBuiltInDrawArchitectureBoard(): DrawBoard {
  return createBuiltInBoard(DRAW_ARCHITECTURE_BOARD_ID, drawArchitectureDocument)
}

const BUILT_IN_BOARD_FACTORIES = [
  createBuiltInUiKitBoard,
  createBuiltInUiLabTodoBoard,
  createBuiltInDrawArchitectureBoard,
]

function seededBoardsStore(): DrawBoardsStore {
  const board = createEmptyDrawBoard([])
  const builtIns = BUILT_IN_BOARD_FACTORIES.map((createBuiltIn) => createBuiltIn())
  return {
    version: 1,
    boards: [board, ...builtIns],
    activeBoardId: builtIns[builtIns.length - 1].id,
  }
}

export function nextGraphTitle(boards: DrawBoard[]): string {
  const used = new Set(boards.map((board) => board.title))
  if (!used.has('新图表')) return '新图表'
  let index = 2
  while (used.has(`新图表 ${index}`)) index += 1
  return `新图表 ${index}`
}

export function createEmptyDrawBoard(boards: DrawBoard[] = []): DrawBoard {
  const title = nextGraphTitle(boards)
  const now = nowIso()
  const graphId = defaultDrawDocument.startGraph
  return {
    version: defaultDrawDocument.version,
    title,
    subtitle: '',
    description: '',
    startGraph: graphId,
    phases: defaultPhases(),
    graphs: {
      [graphId]: {
        title,
        subtitle: '输入 prompt 让 Agent 创建节点与连线',
        nodes: [],
        edges: [],
      },
    },
    id: makeId('graph'),
    createdAt: now,
    updatedAt: now,
    revision: 1,
  }
}

/** Active boards are those still shown in the switcher and editor. */
export function activeDrawBoards(boards: DrawBoard[]): DrawBoard[] {
  return boards.filter((board) => !board.archivedAt)
}

/** Archived boards, most recently archived first (same ordering as Magic Hand trees). */
export function archivedDrawBoards(boards: DrawBoard[]): DrawBoard[] {
  return boards
    .filter((board) => Boolean(board.archivedAt))
    .sort((left, right) => (right.archivedAt ?? '').localeCompare(left.archivedAt ?? ''))
}

/** Mark a board as archived without touching its graph content. */
export function archiveDrawBoard(board: DrawBoard, at: string = nowIso()): DrawBoard {
  return { ...board, archivedAt: at, updatedAt: nowIso() }
}

/** Restore an archived board to the active switcher. */
export function restoreDrawBoard(board: DrawBoard): DrawBoard {
  if (!board.archivedAt) return board
  const { archivedAt: _archivedAt, ...rest } = board
  return { ...rest, updatedAt: nowIso() }
}

const RUN_STATUSES = new Set(['queued', 'running', 'done', 'error', 'cancelled'])

function sanitizeNodeRuns(raw: unknown): Record<string, DrawNodeRun> | undefined {
  if (!isRecord(raw)) return undefined
  const runs: Record<string, DrawNodeRun> = {}
  let count = 0
  for (const [key, value] of Object.entries(raw)) {
    if (count >= 1000) break
    if (!/^[^:]+:.+$/.test(key) || !isRecord(value)) continue
    const taskId = asText(value.taskId, 80)
    if (!taskId) continue
    const rawStatus = asText(value.status, 20)
    if (!RUN_STATUSES.has(rawStatus)) continue
    const startedAt = asText(value.startedAt, 40) || nowIso()
    const updatedAt = asText(value.updatedAt, 40) || startedAt
    const todosDoneRaw = Number(value.todosDone)
    const todosTotalRaw = Number(value.todosTotal)
    const todosDone =
      Number.isFinite(todosDoneRaw) && todosDoneRaw >= 0 ? Math.floor(todosDoneRaw) : 0
    const todosTotal =
      Number.isFinite(todosTotalRaw) && todosTotalRaw >= 0 ? Math.floor(todosTotalRaw) : 0
    const detail = asOptionalText(value.detail, 400)
    const error = asOptionalText(value.error, 600)
    const outcome = asOptionalText(value.outcome, 400)
    const completedAt = asText(value.completedAt, 40)
    runs[key] = {
      taskId,
      status: rawStatus as DrawNodeRun['status'],
      ...(detail ? { detail } : {}),
      todosDone,
      todosTotal,
      startedAt,
      updatedAt,
      ...(completedAt ? { completedAt } : { completedAt: null }),
      ...(error ? { error } : {}),
      ...(outcome ? { outcome } : {}),
    }
    count += 1
  }
  return count > 0 ? runs : undefined
}

function sanitizeAutoTodos(raw: unknown): Record<string, AutoTodoRef> | undefined {
  if (!isRecord(raw)) return undefined
  const autoTodos: Record<string, AutoTodoRef> = {}
  let count = 0
  for (const [taskId, value] of Object.entries(raw)) {
    if (count >= 1000) break
    const key = asText(taskId, 80)
    if (!key || !isRecord(value)) continue
    const graphId = sanitizeGraphId(asText(value.graphId, 60))
    const nodeId = asText(value.nodeId, 80)
    if (!graphId || !nodeId) continue
    autoTodos[key] = { graphId, nodeId }
    count += 1
  }
  return count > 0 ? autoTodos : undefined
}

function sanitizeBoardMetadata(raw: Record<string, unknown>, fallback: DrawDocument): DrawBoard | null {
  const document = normalizeGraphDocument(raw, fallback)
  if (!document) return null
  const id =
    typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 60) : makeId('graph')
  const now = nowIso()
  const revision = Number.isFinite(Number(raw.revision))
    ? Math.max(1, Math.floor(Number(raw.revision)))
    : 1
  const lastAgentSource = isRecord(raw.lastAgent) ? raw.lastAgent : null
  const lastAgent = lastAgentSource
    ? {
        prompt: asText(lastAgentSource.prompt, MAX_MESSAGES),
        summary: asText(lastAgentSource.summary, 400),
        at: asText(lastAgentSource.at, 40) || now,
      }
    : undefined
  const archivedAt = asText(raw.archivedAt, 40)
  const boundTreeId =
    typeof raw.boundTreeId === 'string' && raw.boundTreeId.trim()
      ? raw.boundTreeId.trim().slice(0, 80)
      : undefined
  const boundTreeName = boundTreeId ? asText(raw.boundTreeName, 120) || '未命名 Tree' : undefined
  const autoTodos = sanitizeAutoTodos(raw.autoTodos)
  const runs = sanitizeNodeRuns(raw.runs)
  return {
    ...document,
    id,
    createdAt: asText(raw.createdAt, 40) || now,
    updatedAt: asText(raw.updatedAt, 40) || now,
    revision,
    ...(typeof raw.sessionId === 'string' && raw.sessionId.trim()
      ? { sessionId: raw.sessionId.trim().slice(0, 80) }
      : {}),
    ...(boundTreeId ? { boundTreeId } : {}),
    ...(boundTreeName ? { boundTreeName } : {}),
    ...(autoTodos ? { autoTodos } : {}),
    ...(runs ? { runs } : {}),
    ...(lastAgent ? { lastAgent } : {}),
    ...(archivedAt ? { archivedAt } : {}),
  }
}

/** Normalize any parsed/local/server store into a safe DrawBoardsStore. */
export function normalizeDrawBoardsStore(parsed: unknown): DrawBoardsStore {
  const source = isRecord(parsed) ? parsed : {}
  const boards: DrawBoard[] = []
  const seen = new Set<string>()
  if (Array.isArray(source.boards)) {
    for (const entry of source.boards) {
      if (!isRecord(entry)) continue
      const board = sanitizeBoardMetadata(entry, defaultDrawDocument)
      if (!board || seen.has(board.id)) continue
      seen.add(board.id)
      boards.push(board)
    }
  }
  if (boards.length === 0) boards.push(createEmptyDrawBoard([]))
  let injectedBuiltInId: string | null = null
  for (const createBuiltIn of BUILT_IN_BOARD_FACTORIES) {
    const builtIn = createBuiltIn()
    if (boards.some((board) => board.id === builtIn.id)) continue
    // Inject each curated project board once and show the newest one
    // immediately so newly added docs are visible on first load; subsequent
    // loads honor the user's own active board choice.
    boards.push(builtIn)
    injectedBuiltInId = builtIn.id
  }
  const activeRequested = typeof source.activeBoardId === 'string' ? source.activeBoardId : ''
  const activeBoards = boards.filter((board) => !board.archivedAt)
  // Defensive: never restore a store with every board archived, otherwise the
  // canvas would have no active graph. Bring the first board back instead.
  if (activeBoards.length === 0) {
    boards[0] = restoreDrawBoard(boards[0])
    activeBoards.push(boards[0])
  }
  const activeBoardId =
    (injectedBuiltInId && activeBoards.some((board) => board.id === injectedBuiltInId)
      ? injectedBuiltInId
      : null)
    ?? activeBoards.find((board) => board.id === activeRequested)?.id
    ?? activeBoards[0].id
  return { version: 1, boards, activeBoardId }
}

export function readDrawBoardsStore(): DrawBoardsStore {
  if (typeof window === 'undefined') return seededBoardsStore()
  try {
    const raw = window.localStorage.getItem(DRAW_BOARDS_STORAGE_KEY)
    if (!raw) return seededBoardsStore()
    return normalizeDrawBoardsStore(JSON.parse(raw))
  } catch {
    return seededBoardsStore()
  }
}

function drawBoardFreshness(board: DrawBoard): string {
  return `${board.updatedAt || ''}\u0000${String(board.revision).padStart(6, '0')}`
}

/**
 * Merge local + server board lists per board id. Newer `updatedAt` wins
 * (Draw bumps it on edits even when revision stays at 1); revision is the
 * tie-breaker, and identical metadata prefers local content. The active
 * board stays local when it still exists.
 */
export function mergeDrawBoardsStores(
  local: DrawBoardsStore,
  remote: DrawBoardsStore,
): DrawBoardsStore {
  const remoteById = new Map(remote.boards.map((board) => [board.id, board]))
  const localIds = new Set(local.boards.map((board) => board.id))
  const boards: DrawBoard[] = []
  for (const localBoard of local.boards) {
    const remoteBoard = remoteById.get(localBoard.id)
    if (!remoteBoard) {
      boards.push(localBoard)
      continue
    }
    const localKey = drawBoardFreshness(localBoard)
    const remoteKey = drawBoardFreshness(remoteBoard)
    if (localKey === remoteKey) {
      boards.push(JSON.stringify(localBoard) === JSON.stringify(remoteBoard) ? remoteBoard : localBoard)
    } else {
      boards.push(localKey > remoteKey ? localBoard : remoteBoard)
    }
  }
  for (const remoteBoard of remote.boards) {
    if (!localIds.has(remoteBoard.id)) boards.push(remoteBoard)
  }
  if (boards.length === 0) return remote
  const activeBoardId = boards.some((board) => board.id === local.activeBoardId)
    ? local.activeBoardId
    : boards.some((board) => board.id === remote.activeBoardId)
      ? remote.activeBoardId
      : (boards.find((board) => !board.archivedAt)?.id ?? boards[0].id)
  return { version: 1, boards, activeBoardId }
}

export function persistDrawBoardsStore(store: DrawBoardsStore): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(DRAW_BOARDS_STORAGE_KEY, JSON.stringify(store))
    if (typeof window.dispatchEvent === 'function' && typeof Event === 'function') {
      window.dispatchEvent(new Event(DRAW_BOARDS_CHANGE_EVENT))
    }
  } catch {
    // Storage can be full or disabled; the in-memory board still works.
  }
}

export function graphSessionTitle(board: DrawBoard): string {
  return `${GRAPH_SESSION_TITLE_PREFIX}${board.title || '未命名图表'}`.slice(0, 80)
}

export function applyGraphAgentDocument(
  current: DrawBoard,
  document: DrawDocument,
  note: { prompt: string; summary: string; at?: string },
): DrawBoard {
  const now = note.at ?? nowIso()
  return {
    ...current,
    ...document,
    updatedAt: now,
    revision: current.revision + 1,
    lastAgent: {
      prompt: note.prompt.slice(0, MAX_MESSAGES),
      summary: asText(note.summary, 400) || '已更新图表',
      at: now,
    },
  }
}

export function updateBoardSessionId(board: DrawBoard, sessionId: string): DrawBoard {
  return { ...board, sessionId }
}

/** Bind this draw board to a Magic Hand tree for node RUN tasks. */
export function bindDrawBoardTree(
  board: DrawBoard,
  tree: { id: string; name: string },
): DrawBoard {
  const id = tree.id.trim().slice(0, 80)
  if (!id) return board
  return {
    ...board,
    boundTreeId: id,
    boundTreeName: (tree.name.trim() || '未命名 Tree').slice(0, 120),
    updatedAt: nowIso(),
  }
}

/** Remove the board's tree binding without touching graph or run history. */
export function unbindDrawBoardTree(board: DrawBoard): DrawBoard {
  if (!board.boundTreeId && !board.boundTreeName) return board
  const { boundTreeId: _boundTreeId, boundTreeName: _boundTreeName, ...rest } = board
  return { ...rest, updatedAt: nowIso() }
}

/** Store the latest run record for one node (`${graphId}:${nodeId}`). */
export function setBoardNodeRun(
  board: DrawBoard,
  key: string,
  run: DrawNodeRun,
): DrawBoard {
  return {
    ...board,
    runs: { ...(board.runs ?? {}), [key]: run },
    updatedAt: nowIso(),
  }
}

/* ---------- Agent reply parsing ---------- */

interface FenceBlock {
  info: string
  body: string
}

function readFenceBlocks(source: string): FenceBlock[] {
  const lines = source.split(/\r?\n/)
  const blocks: FenceBlock[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[index] ?? '')
    if (!open) continue
    const marker = open[1] ?? '```'
    const info = (open[2] ?? '').trim()
    const body: string[] = []
    let cursor = index + 1
    let closed = false
    while (cursor < lines.length) {
      const line = lines[cursor] ?? ''
      if (new RegExp(`^ {0,3}${marker[0]}{3,}\\s*$`).test(line)) {
        closed = true
        break
      }
      body.push(line)
      cursor += 1
    }
    if (closed) {
      blocks.push({ info, body: body.join('\n') })
      index = cursor
    }
  }
  return blocks
}

function parseMetaSummary(body: string): string | undefined {
  let intent: string | undefined
  let outcome: string | undefined
  for (const line of body.split(/\r?\n/)) {
    const match = /^(?:[-*]\s*)?(intent|outcome)\s*[:：]\s*(.+)$/i.exec(line.trim())
    if (!match) continue
    const value = asText(match[2], 400)
    if (!value) continue
    if (match[1]?.toLowerCase() === 'intent' && !intent) intent = value
    if (match[1]?.toLowerCase() === 'outcome' && !outcome) outcome = value
  }
  return outcome ?? intent
}

function parseJsonCandidate(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    try {
      return JSON.parse(trimmed.slice(start, end + 1))
    } catch {
      return null
    }
  }
}

/** Parse a graph-edit reply: magic-graph fence first, then JSON fences / raw JSON. */
export function parseGraphAgentReply(raw: string): ParsedGraphReply | null {
  const source = typeof raw === 'string' ? raw : ''
  const blocks = readFenceBlocks(source)
  let summary: string | undefined
  for (const block of blocks) {
    if (/^magic-meta(?:\s|$)/i.test(block.info)) {
      summary = parseMetaSummary(block.body) ?? summary
    }
  }
  const tryBlock = (block: FenceBlock): ParsedGraphReply | null => {
    const parsed = parseJsonCandidate(block.body)
    if (!isRecord(parsed)) return null
    const candidate = isRecord(parsed.graphs)
      ? parsed
      : isRecord(parsed.document)
        ? parsed.document
        : isRecord(parsed.board)
          ? parsed.board
          : null
    if (!candidate || !isRecord(candidate.graphs)) return null
    const blockSummary = parseMetaSummary(block.body) ?? summary
    return { document: candidate, ...(blockSummary ? { summary: blockSummary } : {}) }
  }
  for (const pattern of [/^magic-graph(?:\s|$)/i, /^draw-graph(?:\s|$)/i, /^graph(?:\s|$)/i, /^jsonc?(?:\s|$)/i]) {
    for (const block of blocks) {
      if (!pattern.test(block.info)) continue
      const parsed = tryBlock(block)
      if (parsed) return parsed
    }
  }
  for (const block of blocks) {
    if (block.info) continue
    const parsed = tryBlock(block)
    if (parsed) return parsed
  }
  const direct = parseJsonCandidate(source)
  if (isRecord(direct)) {
    const candidate = isRecord(direct.graphs)
      ? direct
      : isRecord(direct.document)
        ? direct.document
        : isRecord(direct.board)
          ? direct.board
          : null
    if (candidate && isRecord(candidate.graphs)) {
      return { document: candidate, ...(summary ? { summary } : {}) }
    }
  }
  return null
}

function editableDocument(board: DrawBoard): Record<string, unknown> {
  const document: Record<string, unknown> = {
    version: board.version,
    title: board.title,
    subtitle: board.subtitle,
    startGraph: board.startGraph,
    phases: board.phases,
    graphs: board.graphs,
  }
  if (board.description) document.description = board.description
  if (board.sourceDoc) document.sourceDoc = board.sourceDoc
  return document
}

/** A board with no cards yet is a quick-sketch task: send the compact contract. */
export function isSketchBoard(board: DrawBoard): boolean {
  return Object.values(board.graphs).every((graph) => graph.nodes.length === 0)
}

const PROMPT_OUTPUT_RULES = `输出要求：
1. 只输出一个 fenced magic-graph 块（一个合法 JSON 对象，不要注释），之后附上 magic-meta 围栏（intent / outcome，简洁中文），不要输出其他解释文字。
2. 返回完整图表 JSON，顶层包含 version / title / subtitle / startGraph / phases / graphs；graphs 的键是图 id，值是 { title, subtitle?, nodes, edges }，startGraph 必须指向存在的图 id。
3. 节点必填 id、title、summary、col、row；省略的 kicker 默认为 STEP，order 自动补齐，col/row 可省略由前端自动排布。可选 optional、kind（step/note/contract/item）、label、graph；信息卡优先用 points 字符串数组写 2–5 条重要 bullet points（像 mindmap 汇集信息），不要默认套 inputs/outputs/rules/gates/failures。只有在确实描述流程契约、权限边界或质量门禁时才使用 inputs/outputs/reads/writes/apis/forbidden/rules/gates/failures 字符串数组。
4. 节点 phase 必须是 phases 中某个 id；如需新分类，请同时在 phases 里添加 { id, label, title }。
5. 连线形如 { "from": "<节点 id>", "to": "<节点 id>", "kind"?: "optional"|"feedback", "label"?: "..." }，from/to 必须引用同图 nodes 中存在的 id，不能自环；删除节点时一并删除相关连线。
6. workflow 卡片用 node.graph 指向 graphs 中的子图 id；普通卡片不要写 graph。编辑时保留未涉及的字段、节点和坐标。`

/** Build the Magic Hand Agent prompt to create or edit a whole graph board. */
export function buildGraphAgentPrompt(board: DrawBoard, instruction: string): string {
  const trimmed = instruction.trim()
  if (!trimmed) throw new Error('请输入想让 Agent 如何修改图表。')
  const sketch = isSketchBoard(board)
  const payload = sketch ? '' : JSON.stringify(editableDocument(board))
  const prompt = sketch
    ? `创建 Draw 图表「${board.title}」。

\`\`\`text
你是 Magic Hand 的图表编辑 agent。不要调用工具，不要改动任何文件。根据用户指令从空白创建一张图表。

用户指令：
${trimmed}

${PROMPT_OUTPUT_RULES}
\`\`\``
    : `编辑 Draw 图表「${board.title}」。

\`\`\`text
你是 Magic Hand 的图表编辑 agent。不要调用工具，不要改动任何文件，只更新下面的图表 JSON。

当前图表（JSON）：
${payload}

用户指令：
${trimmed}

${PROMPT_OUTPUT_RULES}
\`\`\``
  if (prompt.length > GRAPH_PROMPT_MAX_CHARS) {
    throw new Error(
      `图表或指令内容过长（${prompt.length} 字符），超过发送上限 ${GRAPH_PROMPT_MAX_CHARS}。请精简图表或指令后重试。`,
    )
  }
  return prompt
}
