/**
 * Fast, agent-friendly CRUD for draw graph files.
 *
 * The CLI reads/writes JSON files only (local/git-ignored paths) and reuses the
 * renderer's own normalization rules so graph content stays valid. It never
 * touches browser localStorage or the repository's default document.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  createEmptyDrawBoard,
  normalizeGraphDocument,
  type DrawBoard,
  type DrawBoardsStore,
} from '../draw/boards'
import { defaultDrawDocument } from '../draw/data/default-document'
import type {
  DrawDocument,
  DrawEdge,
  DrawGraphDef,
  DrawNode,
} from '../draw/types'

export type DrawFileKind = 'store' | 'board' | 'document'

export interface CrudOptions {
  file: string
  board?: string
  graph?: string
  node?: string
  id?: string
  title?: string
  subtitle?: string
  description?: string
  summary?: string
  phase?: string
  kicker?: string
  kind?: string
  label?: string
  order?: string
  col?: string
  row?: string
  from?: string
  to?: string
  query?: string
  json?: string
  points?: string
  optional?: boolean
  force?: boolean
  fix?: boolean
  pretty?: boolean
  activeOnly?: boolean
  set?: string[]
  unset?: string[]
  field?: string[]
  ops?: string
}

interface LoadedFile {
  kind: DrawFileKind
  path: string
  raw: Record<string, unknown>
  /** Batch mode applies operations in memory and writes once at the end. */
  deferWrite?: boolean
}

const NODE_FIELDS = new Set([
  'id', 'order', 'kicker', 'phase', 'title', 'summary', 'col', 'row', 'optional', 'kind', 'label',
  'categoryTitle', 'categoryShort', 'graph', 'points', 'inputs', 'outputs', 'reads', 'writes',
  'apis', 'forbidden', 'rules', 'gates', 'failures',
])
const NODE_LIST_FIELDS = new Set([
  'points', 'inputs', 'outputs', 'reads', 'writes', 'apis', 'forbidden', 'rules', 'gates', 'failures',
])
const NODE_NUMBER_FIELDS = new Set(['order', 'col', 'row'])
const NODE_KINDS = new Set(['step', 'note', 'contract', 'item'])
const EDGE_KINDS = new Set(['main', 'optional', 'feedback'])
const DOC_FIELDS = new Set(['version', 'title', 'subtitle', 'description', 'sourceDoc', 'startGraph'])
const GRAPH_FIELDS = new Set(['title', 'subtitle', 'description'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function sanitizeId(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 48)
}

function nowIso(): string {
  return new Date().toISOString()
}

function fail(message: string): never {
  throw new Error(message)
}

/* ------------------------------------------------------------------ file IO */

function detectKind(raw: Record<string, unknown>): DrawFileKind {
  if (Array.isArray(raw.boards)) return 'store'
  if (typeof raw.id === 'string' && isRecord(raw.graphs)) return 'board'
  if (isRecord(raw.graphs)) return 'document'
  fail('unsupported draw file: expected a draw store ({ boards }), board or document ({ graphs })')
}

export function readDrawFile(file: string): LoadedFile {
  const resolved = path.resolve(file)
  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') fail(`file not found: ${file}`)
    fail(`invalid JSON in ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!isRecord(parsed)) fail(`draw file must be a JSON object: ${file}`)
  const kind = detectKind(parsed)
  if (kind === 'store' && !Array.isArray(parsed.boards)) fail('store file must contain boards[]')
  return { kind, path: resolved, raw: parsed }
}

function writeDrawFile(state: LoadedFile): void {
  if (state.deferWrite) return
  // Callers create new paths explicitly; existing CRUD edits skip a redundant
  // recursive mkdir/has-exists syscall on every write.
  fs.writeFileSync(state.path, `${JSON.stringify(state.raw, null, 2)}\n`, 'utf8')
}

function storeOf(state: LoadedFile): DrawBoardsStore {
  if (state.kind !== 'store') fail('this command requires a store file ({ boards, activeBoardId })')
  return state.raw as unknown as DrawBoardsStore
}

interface BoardHandle {
  board: DrawBoard
  replace: (next: DrawBoard) => void
  store?: DrawBoardsStore
}

function boardHandle(state: LoadedFile, boardId?: string): BoardHandle {
  if (state.kind === 'store') {
    const store = storeOf(state)
    if (!Array.isArray(store.boards) || store.boards.length === 0) fail('store has no boards')
    const target = boardId ?? store.activeBoardId
    const index = store.boards.findIndex((board) => board && board.id === target)
    if (index < 0) fail(`board not found: ${target ?? '(active)'}`)
    return {
      board: store.boards[index],
      store,
      replace: (next) => {
        store.boards[index] = next
        state.raw.boards = store.boards
      },
    }
  }
  if (state.kind === 'board') {
    const board = state.raw as unknown as DrawBoard
    if (boardId && board.id !== boardId) fail(`board id mismatch: file is ${board.id}`)
    return {
      board,
      replace: (next) => {
        state.raw = next as unknown as Record<string, unknown>
      },
    }
  }
  fail('this command requires a draw board or store file')
}

/* --------------------------------------------------------------- summaries */

function boardSummary(board: DrawBoard) {
  const graphs = Object.values(board.graphs ?? {})
  return {
    id: board.id,
    title: board.title,
    revision: board.revision,
    archived: Boolean(board.archivedAt),
    ...(board.archivedAt ? { archivedAt: board.archivedAt } : {}),
    startGraph: board.startGraph,
    graphs: graphs.length,
    nodes: graphs.reduce((count, graph) => count + (graph.nodes?.length ?? 0), 0),
    updatedAt: board.updatedAt,
  }
}

function graphSummary(id: string, graph: DrawGraphDef) {
  return {
    id,
    title: graph.title,
    ...(graph.subtitle ? { subtitle: graph.subtitle } : {}),
    nodes: graph.nodes?.length ?? 0,
    edges: graph.edges?.length ?? 0,
  }
}

function nodeSummary(node: DrawNode) {
  return {
    id: node.id,
    title: node.title,
    order: node.order,
    phase: node.phase,
    ...(node.kind ? { kind: node.kind } : {}),
    ...(node.graph ? { graph: node.graph } : {}),
    col: node.col,
    row: node.row,
    ...(node.optional ? { optional: true } : {}),
  }
}

/* --------------------------------------------------------------- validation */

function normalizeOrFail(candidate: DrawDocument, fallback: DrawDocument, context: string): DrawDocument {
  const normalized = normalizeGraphDocument(candidate, fallback)
  if (!normalized) fail(`invalid draw document (${context}): missing graphs or invalid structure`)
  return normalized
}

function touchBoard(board: DrawBoard): void {
  board.updatedAt = nowIso()
  board.revision = Math.max(1, Number(board.revision) || 1) + 1
}

/** Mutate a document/board in place without re-normalizing untouched graphs. */
function mutateTarget(
  state: LoadedFile,
  opts: CrudOptions,
  mutate: (document: DrawDocument) => void,
  bumpRevision = true,
): { document: DrawDocument; board?: DrawBoard } {
  if (state.kind === 'document') {
    const document = state.raw as unknown as DrawDocument
    mutate(document)
    writeDrawFile(state)
    return { document }
  }
  const handle = boardHandle(state, opts.board)
  const board = handle.board
  mutate(board)
  if (bumpRevision) touchBoard(board)
  writeDrawFile(state)
  return { document: board, board }
}

function firstPhaseId(doc: DrawDocument): string {
  return doc.phases?.[0]?.id ?? 'flow'
}

function ensurePhase(doc: DrawDocument, rawPhase: string | undefined): string {
  const phaseId = (rawPhase ?? '').trim()
  if (!phaseId) return firstPhaseId(doc)
  if (!/^[a-zA-Z0-9_-]+$/.test(phaseId)) fail(`invalid phase id: ${phaseId} (use letters, digits, _ or -)`)
  if (!Array.isArray(doc.phases)) doc.phases = []
  if (!doc.phases.some((phase) => phase.id === phaseId)) {
    const nextIndex = doc.phases.length + 1
    doc.phases.push({
      id: phaseId,
      label: `${String(nextIndex).padStart(2, '0')} · ${phaseId.toUpperCase()}`,
      title: phaseId,
    })
  }
  return phaseId
}

function textValue(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function placeNewNode(graph: DrawGraphDef, node: DrawNode): void {
  const coords = new Set(graph.nodes.map((item) => `${item.col},${item.row}`))
  const total = graph.nodes.length + 1
  const columns = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(Math.max(1, total)))))
  let cursor = graph.nodes.length
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const col = cursor % columns
    const row = Math.floor(cursor / columns)
    cursor += 1
    if (!coords.has(`${col},${row}`)) {
      node.col = col
      node.row = row
      return
    }
  }
  node.col = 0
  node.row = 0
}

/* ----------------------------------------------------------------- parsing */

function parseInteger(value: string | number, key: string, min = 0): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number) || Math.floor(number) !== number || number < min) {
    fail(`${key} must be an integer >= ${min}`)
  }
  return number
}

function parseBoolean(value: boolean | string, key: string): boolean {
  if (typeof value === 'boolean') return value
  const normalized = value.trim().toLowerCase()
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true
  if (['false', '0', 'no', 'off'].includes(normalized)) return false
  fail(`${key} must be true or false`)
}

function parseList(value: unknown, key: string): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean)
  }
  if (typeof value !== 'string') fail(`${key} must be a string[] or "a|b|c"`)
  const trimmed = value.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('[')) {
    try {
      return parseList(JSON.parse(trimmed), key)
    } catch {
      fail(`${key} is not valid JSON array`)
    }
  }
  return trimmed.split('|').map((item) => item.trim()).filter(Boolean)
}

function parseFieldValue(key: string, value: unknown): unknown {
  if (NODE_LIST_FIELDS.has(key)) return parseList(value, key)
  if (NODE_NUMBER_FIELDS.has(key)) {
    if (value === null || value === '') return value
    return parseInteger(value as string | number, key)
  }
  if (key === 'optional') return parseBoolean(value as boolean | string, key)
  return value
}

function parseJsonObject(value: string | undefined, label: string): Record<string, unknown> {
  if (value === undefined) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    fail(`${label} must be a valid JSON object`)
  }
  if (!isRecord(parsed)) fail(`${label} must be a JSON object`)
  return parsed
}

function buildNodePatch(opts: CrudOptions, allowId: boolean): Record<string, unknown> {
  const patch: Record<string, unknown> = { ...parseJsonObject(opts.json, '--json') }
  // `--graph` is always the target graph container; use `--field graph=childGraphId`
  // (or `--json`) to set a node's `node.graph` drill-down pointer.
  const direct: Array<[string, string | undefined]> = [
    ['title', opts.title], ['summary', opts.summary], ['phase', opts.phase], ['kicker', opts.kicker],
    ['kind', opts.kind], ['label', opts.label], ['points', opts.points],
    ['order', opts.order], ['col', opts.col], ['row', opts.row],
  ]
  for (const [key, value] of direct) {
    if (value !== undefined) patch[key] = value
  }
  if (opts.optional !== undefined) patch.optional = opts.optional
  for (const entry of [...(opts.set ?? []), ...(opts.field ?? [])]) {
    const index = entry.indexOf('=')
    if (index <= 0) fail(`expects key=value, got: ${entry}`)
    patch[entry.slice(0, index).trim()] = entry.slice(index + 1)
  }
  for (const [key, value] of Object.entries(patch)) {
    if (!NODE_FIELDS.has(key)) fail(`unknown node field: ${key}`)
    if (!allowId && key === 'id') fail('node id cannot be changed; delete and add a new node instead')
    patch[key] = parseFieldValue(key, value)
  }
  return patch
}

function checkNodeReferences(doc: DrawDocument, graphId: string, node: Record<string, unknown>): void {
  const phase = typeof node.phase === 'string' ? node.phase.trim() : ''
  if (phase && !/^[a-zA-Z0-9_-]+$/.test(phase)) {
    fail(`invalid phase id: ${phase} (use letters, digits, _ or -)`)
  }
  if (typeof node.kind === 'string' && node.kind && !NODE_KINDS.has(node.kind)) {
    fail(`invalid node kind: ${node.kind} (step|note|contract|item)`)
  }
  if (typeof node.graph === 'string' && node.graph) {
    if (node.graph === graphId) fail('a node cannot point to the graph it lives in')
    if (!doc.graphs[node.graph]) fail(`graph not found for node.graph: ${node.graph}`)
  }
}

/* ----------------------------------------------------------------- commands */

export function runCrudCommand(command: string, opts: CrudOptions): Record<string, unknown> {
  if (command === 'create') return createFile(opts)
  if (command === 'validate') return validateFile(opts)
  if (command === 'batch') return runBatch(opts)
  const state = readDrawFile(opts.file)
  return executeOnState(command, opts, state)
}

function executeOnState(command: string, opts: CrudOptions, state: LoadedFile): Record<string, unknown> {
  switch (command) {
    case 'list': return listFile(state, opts)
    case 'get': return getFile(state, opts)
    case 'find': return findNodes(state, opts)
    case 'add-board': return addBoard(state, opts)
    case 'add-graph': return addGraph(state, opts)
    case 'add-node': return addNode(state, opts)
    case 'add-edge': return addEdge(state, opts)
    case 'update-node': return updateNode(state, opts)
    case 'update-graph': return updateGraph(state, opts)
    case 'update-document': return updateDocument(state, opts)
    case 'delete-node': return deleteNode(state, opts)
    case 'delete-edge': return deleteEdge(state, opts)
    case 'delete-graph': return deleteGraph(state, opts)
    case 'delete-board': return deleteBoard(state, opts)
    case 'archive-board': return setArchived(state, opts, true)
    case 'restore-board': return setArchived(state, opts, false)
    default:
      fail(`unknown command: ${command}`)
  }
}

function runBatch(opts: CrudOptions): Record<string, unknown> {
  if (!opts.ops?.trim()) fail('batch requires --ops <JSON array of {command, ...options}>')
  let parsed: unknown
  try {
    parsed = JSON.parse(opts.ops)
  } catch {
    fail('--ops must be a valid JSON array')
  }
  if (!Array.isArray(parsed) || parsed.length === 0) fail('--ops must be a non-empty JSON array')
  if (parsed.length > 200) fail('batch supports at most 200 operations')
  const state = readDrawFile(opts.file)
  const results: Record<string, unknown>[] = []
  state.deferWrite = true
  try {
    for (let index = 0; index < parsed.length; index += 1) {
      const raw = parsed[index]
      if (!isRecord(raw) || typeof raw.command !== 'string' || !raw.command) {
        fail(`ops[${index}] must be an object with a command`)
      }
      const command = raw.command
      if (command === 'batch' || command === 'create' || command === 'validate') {
        fail(`ops[${index}] cannot use ${command} inside batch (run it as a separate command)`)
      }
      const opOptions = {
        ...opts,
        ...(raw as unknown as Partial<CrudOptions>),
        file: opts.file,
        ops: undefined,
      } as CrudOptions
      results.push(executeOnState(command, opOptions, state))
    }
    state.deferWrite = false
    writeDrawFile(state)
    return { ok: true, command: 'batch', count: results.length, results }
  } finally {
    state.deferWrite = false
  }
}

function emptyDocument(opts: CrudOptions): { document: DrawDocument; graphId: string; title: string } {
  const title = opts.title?.trim() || '新图表'
  const requestedGraph = opts.graph ?? 'flow'
  const graphId = sanitizeId(requestedGraph)
  if (!graphId || graphId !== requestedGraph) fail(`invalid graph id: ${requestedGraph}`)
  const document: DrawDocument = {
    version: defaultDrawDocument.version,
    title,
    subtitle: opts.subtitle ?? '',
    ...(opts.description !== undefined ? { description: opts.description } : {}),
    startGraph: graphId,
    phases: [{ id: 'flow', label: '01 · FLOW', title: 'Flow' }],
    graphs: {
      [graphId]: {
        title,
        subtitle: '',
        nodes: [],
        edges: [],
      },
    },
  }
  return { document: normalizeOrFail(document, defaultDrawDocument, 'create'), graphId, title }
}

function newBoard(boards: DrawBoard[], opts: CrudOptions): { board: DrawBoard; title: string; graphId: string } {
  const { document, graphId, title } = emptyDocument(opts)
  const empty = createEmptyDrawBoard(boards)
  const now = nowIso()
  return {
    title,
    graphId,
    board: {
      ...empty,
      ...document,
      id: empty.id,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    },
  }
}

function createFile(opts: CrudOptions): Record<string, unknown> {
  const resolved = path.resolve(opts.file)
  if (fs.existsSync(resolved) && !opts.force) fail(`file already exists: ${opts.file} (use --force to overwrite)`)
  const kind = (opts.kind ?? 'store') as DrawFileKind
  if (!['store', 'board', 'document'].includes(kind)) fail('--kind must be store, board or document')
  let raw: Record<string, unknown>
  let title: string
  let graphId: string
  if (kind === 'document') {
    const made = emptyDocument(opts)
    title = made.title
    graphId = made.graphId
    raw = made.document as unknown as Record<string, unknown>
  } else {
    const made = newBoard([], opts)
    title = made.title
    graphId = made.graphId
    if (opts.id !== undefined) {
      const boardId = sanitizeId(opts.id)
      if (!boardId || boardId !== opts.id.trim()) fail(`invalid board id: ${opts.id} (use letters, digits, _ or -)`)
      made.board.id = boardId
    }
    raw = kind === 'board'
      ? (made.board as unknown as Record<string, unknown>)
      : ({ version: 1, boards: [made.board], activeBoardId: made.board.id } as unknown as Record<string, unknown>)
  }
  fs.mkdirSync(path.dirname(resolved), { recursive: true })
  fs.writeFileSync(resolved, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
  return { ok: true, command: 'create', file: opts.file, kind, title, graph: graphId }
}

function listFile(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  if (state.kind === 'document') {
    const doc = state.raw as unknown as DrawDocument
    const graphs = Object.entries(doc.graphs ?? {}).map(([id, graph]) => graphSummary(id, graph))
    if (opts.graph) {
      const graph = doc.graphs?.[opts.graph]
      if (!graph) fail(`graph not found: ${opts.graph}`)
      return { ok: true, kind: 'document', graph: opts.graph, ...listGraphContents(graph) }
    }
    return { ok: true, kind: 'document', title: doc.title, startGraph: doc.startGraph, graphs }
  }
  if (state.kind === 'store' && !opts.board && !opts.graph) {
    const store = storeOf(state)
    return {
      ok: true,
      kind: 'store',
      activeBoardId: store.activeBoardId,
      boards: store.boards.map(boardSummary),
    }
  }
  const handle = boardHandle(state, opts.board)
  const board = handle.board
  if (opts.graph) {
    const graph = board.graphs?.[opts.graph]
    if (!graph) fail(`graph not found: ${opts.graph}`)
    return { ok: true, kind: state.kind, board: board.id, graph: opts.graph, ...listGraphContents(graph) }
  }
  return {
    ok: true,
    kind: state.kind,
    board: boardSummary(board),
    graphs: Object.entries(board.graphs ?? {}).map(([id, graph]) => graphSummary(id, graph)),
  }
}

function listGraphContents(graph: DrawGraphDef) {
  return {
    title: graph.title,
    ...(graph.subtitle ? { subtitle: graph.subtitle } : {}),
    nodes: (graph.nodes ?? []).map(nodeSummary),
    edges: graph.edges ?? [],
  }
}

function getFile(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  if (state.kind === 'document') {
    const doc = state.raw as unknown as DrawDocument
    if (opts.graph) {
      const graph = doc.graphs?.[opts.graph]
      if (!graph) fail(`graph not found: ${opts.graph}`)
      if (opts.node) {
        const node = graph.nodes.find((item) => item.id === opts.node)
        if (!node) fail(`node not found in ${opts.graph}: ${opts.node}`)
        return { ok: true, graph: opts.graph, node }
      }
      return { ok: true, graph: opts.graph, ...graph }
    }
    if (opts.node) return findSingleNode(doc, opts.node)
    return { ok: true, kind: 'document', document: doc }
  }
  const handle = boardHandle(state, opts.board)
  const board = handle.board
  if (opts.graph) {
    const graph = board.graphs?.[opts.graph]
    if (!graph) fail(`graph not found: ${opts.graph}`)
    if (opts.node) {
      const node = graph.nodes.find((item) => item.id === opts.node)
      if (!node) fail(`node not found in ${opts.graph}: ${opts.node}`)
      return { ok: true, board: board.id, graph: opts.graph, node }
    }
    return { ok: true, board: board.id, graph: opts.graph, ...graph }
  }
  if (opts.node) return findSingleNode(board, opts.node, board.id)
  return { ok: true, kind: state.kind, board }
}

function findSingleNode(doc: DrawDocument, nodeId: string, boardId?: string): Record<string, unknown> {
  const matches: Array<{ graph: string; node: DrawNode }> = []
  for (const [graphId, graph] of Object.entries(doc.graphs ?? {})) {
    for (const node of graph.nodes ?? []) {
      if (node.id === nodeId) matches.push({ graph: graphId, node })
    }
  }
  if (matches.length === 0) fail(`node not found: ${nodeId}`)
  if (matches.length > 1) fail(`node id ${nodeId} exists in multiple graphs; pass --graph`)
  return {
    ok: true,
    ...(boardId ? { board: boardId } : {}),
    graph: matches[0].graph,
    node: matches[0].node,
  }
}

function findNodes(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const query = opts.query?.trim().toLowerCase()
  if (!query) fail('find requires --query <text>')
  const matches: Array<Record<string, unknown>> = []
  const searchDocument = (doc: DrawDocument, board?: DrawBoard) => {
    if (opts.graph && !doc.graphs?.[opts.graph]) return
    for (const [graphId, graph] of Object.entries(doc.graphs ?? {})) {
      if (opts.graph && graphId !== opts.graph) continue
      for (const node of graph.nodes ?? []) {
        if (opts.phase && node.phase !== opts.phase) continue
        if (opts.kind && node.kind !== opts.kind) continue
        const haystack = JSON.stringify(node).toLowerCase()
        if (!haystack.includes(query)) continue
        matches.push({
          ...(board ? { board: board.id, archived: Boolean(board.archivedAt) } : {}),
          graph: graphId,
          node: nodeSummary(node),
        })
      }
    }
  }
  if (state.kind === 'document') {
    searchDocument(state.raw as unknown as DrawDocument)
  } else if (state.kind === 'store' && !opts.board) {
    const store = storeOf(state)
    for (const board of store.boards) {
      if (opts.activeOnly && board.archivedAt) continue
      searchDocument(board, board)
    }
  } else {
    const handle = boardHandle(state, opts.board)
    searchDocument(handle.board, handle.board)
  }
  return { ok: true, query, count: matches.length, matches }
}

function addBoard(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  if (state.kind !== 'store') fail('add-board requires a store file')
  const store = storeOf(state)
  const { board, title, graphId } = newBoard(store.boards, opts)
  if (opts.id !== undefined) {
    const boardId = sanitizeId(opts.id)
    if (!boardId || boardId !== opts.id.trim()) fail(`invalid board id: ${opts.id} (use letters, digits, _ or -)`)
    if (store.boards.some((item) => item.id === boardId)) fail(`board already exists: ${boardId}`)
    board.id = boardId
  }
  store.boards.push(board)
  store.activeBoardId = board.id
  state.raw.boards = store.boards
  state.raw.activeBoardId = board.id
  writeDrawFile(state)
  return {
    ok: true,
    command: 'add-board',
    activeBoardId: board.id,
    board: boardSummary(board),
    graph: graphId,
    title,
  }
}

function addGraph(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const id = sanitizeId(opts.id ?? '')
  if (!id || id !== (opts.id ?? '')) fail('add-graph requires --id using letters, digits, _ or -')
  const title = opts.title?.trim() || id
  const result = mutateTarget(state, opts, (doc) => {
    if (!doc.graphs || typeof doc.graphs !== 'object') doc.graphs = {}
    if (doc.graphs[id]) fail(`graph already exists: ${id}`)
    if (Object.keys(doc.graphs).length >= 30) fail('too many graphs (max 30)')
    doc.graphs[id] = {
      title: title.slice(0, 120),
      ...(opts.subtitle !== undefined ? { subtitle: opts.subtitle.slice(0, 160) } : {}),
      ...(opts.description !== undefined ? { description: opts.description.slice(0, 2000) } : {}),
      nodes: [],
      edges: [],
    }
  })
  return { ok: true, command: 'add-graph', ...(result.board ? { board: result.board.id } : {}), graph: id, title }
}

function addNode(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const graphId = opts.graph?.trim()
  if (!graphId) fail('add-node requires --graph <graphId>')
  const patch = buildNodePatch(opts, true)
  const id = typeof patch.id === 'string' ? patch.id.trim() : opts.id?.trim()
  if (!id) fail('add-node requires --id <nodeId>')
  const title = typeof patch.title === 'string' ? patch.title.trim() : ''
  if (!title) fail('add-node requires --title <text>')
  let created: DrawNode | undefined
  let graphTitle = ''
  const result = mutateTarget(state, opts, (doc) => {
    const graph = doc.graphs?.[graphId]
    if (!graph) fail(`graph not found: ${graphId}`)
    if (graph.nodes.some((node) => node.id === id)) fail(`node already exists in ${graphId}: ${id}`)
    if (graph.nodes.length >= 80) fail(`too many nodes in ${graphId} (max 80)`)
    checkNodeReferences(doc, graphId, patch)
    const kindRaw = typeof patch.kind === 'string' ? patch.kind.trim() : ''
    const kind = kindRaw ? (kindRaw as DrawNode['kind']) : undefined
    if (kind && !NODE_KINDS.has(kind)) fail(`invalid node kind: ${kind} (step|note|contract|item)`)
    const label = typeof patch.label === 'string' ? patch.label.trim().slice(0, 24) : ''
    const orderRaw = patch.order
    const order = typeof orderRaw === 'number' && orderRaw >= 0
      ? orderRaw
      : kind === 'note' && !label
        ? 0
        : graph.nodes.length + 1
    const phase = ensurePhase(doc, typeof patch.phase === 'string' ? patch.phase : undefined)
    const node: DrawNode = {
      id: id.slice(0, 60),
      order,
      kicker: textValue(patch.kicker, 40) || 'STEP',
      phase,
      title: title.slice(0, 200),
      summary: typeof patch.summary === 'string' ? patch.summary.trim().slice(0, 4000) : '',
      col: 0,
      row: 0,
    }
    if (patch.optional === true) node.optional = true
    if (kind) node.kind = kind
    if (label) node.label = label
    if (typeof patch.categoryTitle === 'string' && patch.categoryTitle.trim()) node.categoryTitle = patch.categoryTitle.trim().slice(0, 120)
    if (typeof patch.categoryShort === 'string' && patch.categoryShort.trim()) node.categoryShort = patch.categoryShort.trim().slice(0, 24)
    if (typeof patch.graph === 'string' && patch.graph.trim()) node.graph = patch.graph.trim().slice(0, 60)
    for (const field of NODE_LIST_FIELDS) {
      const value = patch[field]
      if (Array.isArray(value) && value.length > 0) {
        ;(node as unknown as Record<string, unknown>)[field] = value
      }
    }
    const colRaw = patch.col
    const rowRaw = patch.row
    if (typeof colRaw === 'number' && typeof rowRaw === 'number') {
      node.col = colRaw
      node.row = rowRaw
    } else {
      placeNewNode(graph, node)
    }
    graph.nodes.push(node)
    created = node
    graphTitle = graph.title
  })
  return {
    ok: true,
    command: 'add-node',
    ...(result.board ? { board: result.board.id } : {}),
    graph: graphId,
    graphTitle,
    node: created,
  }
}

function addEdge(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const graphId = opts.graph?.trim()
  if (!graphId) fail('add-edge requires --graph <graphId>')
  if (!opts.from || !opts.to) fail('add-edge requires --from and --to')
  const from = opts.from.trim()
  const to = opts.to.trim()
  const kind = opts.kind?.trim()
  if (kind && !EDGE_KINDS.has(kind)) fail('--kind must be main, optional or feedback')
  let created: DrawEdge | undefined
  const result = mutateTarget(state, opts, (doc) => {
    const graph = doc.graphs?.[graphId]
    if (!graph) fail(`graph not found: ${graphId}`)
    const ids = new Set(graph.nodes.map((node) => node.id))
    if (!ids.has(from)) fail(`from node not found in ${graphId}: ${from}`)
    if (!ids.has(to)) fail(`to node not found in ${graphId}: ${to}`)
    if (from === to) fail('self-loop edges are not allowed')
    const duplicate = graph.edges.some(
      (edge) => edge.from === from && edge.to === to && (edge.kind ?? 'main') === (kind ?? 'main'),
    )
    if (duplicate) fail(`edge already exists: ${from} -> ${to}${kind ? ` (${kind})` : ''}`)
    if (graph.edges.length >= 200) fail(`too many edges in ${graphId} (max 200)`)
    const edge: DrawEdge = {
      from: from.slice(0, 60),
      to: to.slice(0, 60),
      ...(kind ? { kind: kind as DrawEdge['kind'] } : {}),
      ...(opts.label ? { label: opts.label.trim().slice(0, 80) } : {}),
    }
    graph.edges.push(edge)
    created = edge
  })
  return {
    ok: true,
    command: 'add-edge',
    ...(result.board ? { board: result.board.id } : {}),
    graph: graphId,
    edge: created,
  }
}

function applyPatch(target: Record<string, unknown>, patch: Record<string, unknown>, unset?: string[]): Record<string, unknown> {
  const next: Record<string, unknown> = { ...target }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key]
    else next[key] = value
  }
  for (const key of unset ?? []) {
    const name = key.trim()
    if (!name) continue
    delete next[name]
  }
  return next
}

function updateNode(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const graphId = opts.graph?.trim()
  const nodeId = opts.id?.trim()
  if (!graphId || !nodeId) fail('update-node requires --graph and --id')
  const patch = buildNodePatch(opts, false)
  for (const key of opts.unset ?? []) {
    const name = key.trim()
    if (!NODE_FIELDS.has(name)) fail(`unknown node field to unset: ${key}`)
    if (name === 'id') fail('node id cannot be changed; delete and add a new node instead')
  }
  if (Object.keys(patch).length === 0 && !(opts.unset?.length)) fail('update-node requires fields to update')
  let updated: DrawNode | undefined
  const result = mutateTarget(state, opts, (doc) => {
    const graph = doc.graphs?.[graphId]
    if (!graph) fail(`graph not found: ${graphId}`)
    const index = graph.nodes.findIndex((node) => node.id === nodeId)
    if (index < 0) fail(`node not found in ${graphId}: ${nodeId}`)
    const raw = applyPatch(graph.nodes[index] as unknown as Record<string, unknown>, patch, opts.unset)
    raw.id = nodeId
    checkNodeReferences(doc, graphId, raw)
    if (raw.kind !== undefined) {
      const kind = typeof raw.kind === 'string' ? raw.kind.trim() : ''
      if (kind && !NODE_KINDS.has(kind)) fail(`invalid node kind: ${kind} (step|note|contract|item)`)
      if (kind) raw.kind = kind
      else delete raw.kind
    }
    if (raw.optional === false || raw.optional === null) delete raw.optional
    if (typeof raw.title === 'string') raw.title = raw.title.trim().slice(0, 200) || '未命名卡片'
    else if (raw.title === undefined) raw.title = '未命名卡片'
    if (typeof raw.summary === 'string') raw.summary = raw.summary.trim().slice(0, 4000)
    else if (raw.summary === undefined) raw.summary = ''
    if (typeof raw.kicker === 'string') raw.kicker = raw.kicker.trim().slice(0, 40) || 'STEP'
    else if (raw.kicker === undefined) raw.kicker = 'STEP'
    const phase = ensurePhase(doc, typeof raw.phase === 'string' ? raw.phase : undefined)
    raw.phase = phase
    if (typeof raw.order !== 'number' || !Number.isFinite(raw.order) || raw.order < 0) {
      raw.order = graph.nodes[index].order ?? index + 1
    }
    if (typeof raw.col !== 'number' || !Number.isFinite(raw.col) || raw.col < 0) raw.col = graph.nodes[index].col ?? 0
    if (typeof raw.row !== 'number' || !Number.isFinite(raw.row) || raw.row < 0) raw.row = graph.nodes[index].row ?? 0
    if (typeof raw.graph === 'string' && !raw.graph.trim()) delete raw.graph
    for (const field of NODE_LIST_FIELDS) {
      const value = raw[field]
      if (Array.isArray(value)) {
        if (value.length === 0) delete raw[field]
      } else if (value !== undefined) {
        delete raw[field]
      }
    }
    if (typeof raw.label === 'string') raw.label = raw.label.trim().slice(0, 24) || undefined
    if (raw.label === undefined) delete raw.label
    if (typeof raw.categoryTitle === 'string') raw.categoryTitle = raw.categoryTitle.trim().slice(0, 120) || undefined
    if (raw.categoryTitle === undefined) delete raw.categoryTitle
    if (typeof raw.categoryShort === 'string') raw.categoryShort = raw.categoryShort.trim().slice(0, 24) || undefined
    if (raw.categoryShort === undefined) delete raw.categoryShort
    if (raw.graph === undefined) delete raw.graph
    graph.nodes[index] = raw as unknown as DrawNode
    updated = graph.nodes[index]
  })
  return {
    ok: true,
    command: 'update-node',
    ...(result.board ? { board: result.board.id } : {}),
    graph: graphId,
    node: updated,
  }
}

function updateGraph(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const graphId = opts.graph?.trim()
  if (!graphId) fail('update-graph requires --graph <graphId>')
  const patch: Record<string, unknown> = { ...parseJsonObject(opts.json, '--json') }
  if (opts.title !== undefined) patch.title = opts.title
  if (opts.subtitle !== undefined) patch.subtitle = opts.subtitle
  if (opts.description !== undefined) patch.description = opts.description
  for (const entry of [...(opts.set ?? []), ...(opts.field ?? [])]) {
    const index = entry.indexOf('=')
    if (index <= 0) fail(`expects key=value, got: ${entry}`)
    patch[entry.slice(0, index).trim()] = entry.slice(index + 1)
  }
  for (const key of Object.keys(patch)) {
    if (!GRAPH_FIELDS.has(key)) fail(`unknown graph field: ${key} (title|subtitle|description)`)
  }
  let updated: DrawGraphDef | undefined
  const result = mutateTarget(state, opts, (doc) => {
    const graph = doc.graphs?.[graphId]
    if (!graph) fail(`graph not found: ${graphId}`)
    const raw = applyPatch(graph as unknown as Record<string, unknown>, patch, opts.unset)
    graph.title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 120) : (graph.title || graphId)
    if (raw.subtitle !== undefined && raw.subtitle !== null) graph.subtitle = String(raw.subtitle).trim().slice(0, 160)
    else delete graph.subtitle
    if (raw.description !== undefined && raw.description !== null) graph.description = String(raw.description).trim().slice(0, 2000)
    else delete graph.description
    updated = graph
  })
  return {
    ok: true,
    command: 'update-graph',
    ...(result.board ? { board: result.board.id } : {}),
    graph: graphId,
    title: updated?.title,
  }
}

function updateDocument(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const patch: Record<string, unknown> = { ...parseJsonObject(opts.json, '--json') }
  for (const key of ['title', 'subtitle', 'description'] as const) {
    if (opts[key] !== undefined) patch[key] = opts[key]
  }
  for (const entry of [...(opts.set ?? []), ...(opts.field ?? [])]) {
    const index = entry.indexOf('=')
    if (index <= 0) fail(`expects key=value, got: ${entry}`)
    patch[entry.slice(0, index).trim()] = entry.slice(index + 1)
  }
  for (const key of Object.keys(patch)) {
    if (!DOC_FIELDS.has(key)) fail(`unknown document field: ${key} (${[...DOC_FIELDS].join('|')})`)
  }
  const result = mutateTarget(state, opts, (doc) => {
    if (typeof patch.startGraph === 'string' && !doc.graphs?.[patch.startGraph]) {
      fail(`startGraph not found: ${patch.startGraph}`)
    }
    const raw = applyPatch(doc as unknown as Record<string, unknown>, patch, opts.unset)
    doc.title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 120) : doc.title
    doc.subtitle = typeof raw.subtitle === 'string' ? raw.subtitle.trim().slice(0, 160) : ''
    if (typeof raw.description === 'string') doc.description = raw.description.trim().slice(0, 2000)
    else delete doc.description
    if (typeof raw.sourceDoc === 'string') doc.sourceDoc = raw.sourceDoc.trim().slice(0, 200)
    else delete doc.sourceDoc
    if (typeof raw.version === 'string' && raw.version.trim()) doc.version = raw.version.trim().slice(0, 20)
    if (typeof raw.startGraph === 'string') doc.startGraph = raw.startGraph
  })
  return {
    ok: true,
    command: 'update-document',
    ...(result.board ? { board: result.board.id } : {}),
    document: {
      title: result.document.title,
      subtitle: result.document.subtitle,
      startGraph: result.document.startGraph,
      graphs: Object.keys(result.document.graphs ?? {}).length,
    },
  }
}

function deleteNode(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const graphId = opts.graph?.trim()
  const nodeId = opts.id?.trim()
  if (!graphId || !nodeId) fail('delete-node requires --graph and --id')
  let removedEdges = 0
  const result = mutateTarget(state, opts, (doc) => {
    const graph = doc.graphs?.[graphId]
    if (!graph) fail(`graph not found: ${graphId}`)
    if (!graph.nodes.some((node) => node.id === nodeId)) fail(`node not found in ${graphId}: ${nodeId}`)
    const nextEdges = graph.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId)
    removedEdges = graph.edges.length - nextEdges.length
    graph.nodes = graph.nodes.filter((node) => node.id !== nodeId)
    graph.edges = nextEdges
  })
  return {
    ok: true,
    command: 'delete-node',
    ...(result.board ? { board: result.board.id } : {}),
    graph: graphId,
    id: nodeId,
    removedEdges,
  }
}

function deleteEdge(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const graphId = opts.graph?.trim()
  if (!graphId || !opts.from || !opts.to) fail('delete-edge requires --graph, --from and --to')
  const kind = opts.kind?.trim()
  if (kind && !EDGE_KINDS.has(kind)) fail('--kind must be main, optional or feedback')
  let removed = 0
  const result = mutateTarget(state, opts, (doc) => {
    const graph = doc.graphs?.[graphId]
    if (!graph) fail(`graph not found: ${graphId}`)
    const nextEdges = graph.edges.filter((edge) => {
      const matchEndpoints = edge.from === opts.from && edge.to === opts.to
      const matchKind = !kind || (edge.kind ?? 'main') === (kind ?? 'main')
      return !(matchEndpoints && matchKind)
    })
    removed = graph.edges.length - nextEdges.length
    if (removed === 0) fail(`edge not found: ${opts.from} -> ${opts.to}`)
    graph.edges = nextEdges
  })
  return {
    ok: true,
    command: 'delete-edge',
    ...(result.board ? { board: result.board.id } : {}),
    graph: graphId,
    from: opts.from,
    to: opts.to,
    removed,
  }
}

function deleteGraph(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  const graphId = opts.id?.trim()
  if (!graphId) fail('delete-graph requires --id <graphId>')
  let clearedRefs = 0
  const result = mutateTarget(state, opts, (doc) => {
    if (!doc.graphs?.[graphId]) fail(`graph not found: ${graphId}`)
    if (Object.keys(doc.graphs).length <= 1) fail('cannot delete the last graph in a document')
    delete doc.graphs[graphId]
    for (const graph of Object.values(doc.graphs)) {
      for (const node of graph.nodes) {
        if (node.graph === graphId) {
          clearedRefs += 1
          delete node.graph
        }
      }
    }
    if (doc.startGraph === graphId) doc.startGraph = Object.keys(doc.graphs)[0]
  })
  return {
    ok: true,
    command: 'delete-graph',
    ...(result.board ? { board: result.board.id } : {}),
    id: graphId,
    clearedRefs,
  }
}

function deleteBoard(state: LoadedFile, opts: CrudOptions): Record<string, unknown> {
  if (state.kind !== 'store') fail('delete-board requires a store file')
  const store = storeOf(state)
  const boardId = opts.board?.trim() ?? opts.id?.trim()
  if (!boardId) fail('delete-board requires --board <id>')
  if (store.boards.length <= 1) fail('cannot delete the last board in a store')
  const index = store.boards.findIndex((board) => board.id === boardId)
  if (index < 0) fail(`board not found: ${boardId}`)
  const removed = store.boards[index]
  const boards = store.boards.filter((board) => board.id !== boardId)
  const activeBoards = boards.filter((board) => !board.archivedAt)
  const activeBoardId = activeBoards.find((board) => board.id === store.activeBoardId)?.id
    ?? activeBoards[0]?.id
    ?? boards[0].id
  state.raw.boards = boards
  state.raw.activeBoardId = activeBoardId
  writeDrawFile(state)
  return { ok: true, command: 'delete-board', removed: boardSummary(removed), activeBoardId }
}

function setArchived(state: LoadedFile, opts: CrudOptions, archived: boolean): Record<string, unknown> {
  if (state.kind === 'document') fail(`${archived ? 'archive' : 'restore'}-board requires a board or store file`)
  if (state.kind === 'store' && archived) {
    const store = storeOf(state)
    const boardId = opts.board?.trim() ?? opts.id?.trim()
    if (!boardId) fail('archive-board requires --board <id>')
    const target = store.boards.find((board) => board.id === boardId)
    if (!target) fail(`board not found: ${boardId}`)
    const activeAfter = store.boards.filter((board) => board.id !== boardId && !board.archivedAt)
    if (!target.archivedAt && activeAfter.length === 0) {
      fail('cannot archive the last active board; archive or create another board first')
    }
  }
  const handle = boardHandle(state, opts.board ?? opts.id)
  const board = handle.board
  const next = archived
    ? (board.archivedAt ? board : { ...board, archivedAt: nowIso() })
    : (() => {
        if (!board.archivedAt) return board
        const { archivedAt: _removed, ...rest } = board
        return rest as DrawBoard
      })()
  handle.replace(next)
  if (handle.store && archived && handle.store.activeBoardId === next.id) {
    const active = handle.store.boards.find((item) => !item.archivedAt)
    if (active) handle.store.activeBoardId = active.id
  }
  if (handle.store && !archived && !handle.store.boards.some(
    (item) => item.id === handle.store?.activeBoardId && !item.archivedAt,
  )) {
    handle.store.activeBoardId = next.id
  }
  writeDrawFile(state)
  return {
    ok: true,
    command: archived ? 'archive-board' : 'restore-board',
    board: boardSummary(next),
    ...(handle.store ? { activeBoardId: handle.store.activeBoardId } : {}),
  }
}

function validateFile(opts: CrudOptions): Record<string, unknown> {
  const state = readDrawFile(opts.file)
  const issues: string[] = []
  let fixed = 0
  if (state.kind === 'document') {
    const doc = state.raw as unknown as DrawDocument
    const normalized = normalizeGraphDocument(doc, defaultDrawDocument)
    if (!normalized) issues.push('document does not normalize to a valid graph document')
    else if (opts.fix) {
      state.raw = normalized as unknown as Record<string, unknown>
      writeDrawFile(state)
      fixed += 1
    }
  } else if (state.kind === 'board') {
    const board = state.raw as unknown as DrawBoard
    const normalized = normalizeGraphDocument(board, defaultDrawDocument)
    if (!normalized) issues.push('board does not normalize to a valid graph document')
    else if (opts.fix) {
      const metadata: Record<string, unknown> = { ...board }
      for (const key of ['version', 'title', 'subtitle', 'description', 'sourceDoc', 'startGraph', 'phases', 'graphs']) {
        delete metadata[key]
      }
      state.raw = { ...metadata, ...normalized } as unknown as Record<string, unknown>
      writeDrawFile(state)
      fixed += 1
    }
  } else {
    const store = storeOf(state)
    if (!Array.isArray(store.boards) || store.boards.length === 0) issues.push('store has no boards')
    else {
      if (!store.boards.some((board) => board.id === store.activeBoardId)) {
        issues.push(`activeBoardId not found: ${store.activeBoardId}`)
      }
      store.boards.forEach((board, index) => {
        const normalized = normalizeGraphDocument(board, defaultDrawDocument)
        if (!normalized) {
          issues.push(`boards[${index}] (${board.id ?? 'unknown'}) does not normalize`)
          return
        }
        if (opts.fix) {
          const metadata: Record<string, unknown> = { ...board }
          for (const key of ['version', 'title', 'subtitle', 'description', 'sourceDoc', 'startGraph', 'phases', 'graphs']) {
            delete metadata[key]
          }
          store.boards[index] = { ...metadata, ...normalized } as DrawBoard
          fixed += 1
        }
      })
      if (opts.fix) {
        const active = store.boards.find((board) => !board.archivedAt) ?? store.boards[0]
        if (active && !store.boards.some((board) => board.id === store.activeBoardId && !board.archivedAt)) {
          store.activeBoardId = active.id
        }
        state.raw.boards = store.boards
        state.raw.activeBoardId = store.activeBoardId
        writeDrawFile(state)
      }
    }
  }
  return { ok: true, command: 'validate', valid: issues.length === 0, fixed, issues, kind: state.kind }
}

/* --------------------------------------------------------------------- CLI */

const VALUE_FLAGS = new Set([
  'file', 'board', 'graph', 'node', 'id', 'title', 'subtitle', 'description', 'summary', 'phase',
  'kicker', 'kind', 'label', 'order', 'col', 'row', 'from', 'to', 'query', 'json', 'points',
  'ops',
])
const MULTI_FLAGS = new Set(['set', 'unset', 'field'])
const BOOL_FLAGS = new Set(['optional', 'force', 'fix', 'pretty', 'active-only', 'help'])

function parseArgv(argv: string[]): { command: string; options: CrudOptions; pretty: boolean } {
  let command = ''
  const raw: Record<string, string | boolean | string[]> = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] ?? ''
    if (!token.startsWith('--')) {
      if (command) fail(`unexpected positional argument: ${token}`)
      command = token
      continue
    }
    const eq = token.indexOf('=')
    const name = (eq > 0 ? token.slice(2, eq) : token.slice(2)).trim()
    if (!name) fail('empty flag')
    if (BOOL_FLAGS.has(name)) {
      if (eq > 0) raw[name] = parseBoolean(token.slice(eq + 1), `--${name}`)
      else raw[name] = true
      continue
    }
    if (!VALUE_FLAGS.has(name) && !MULTI_FLAGS.has(name)) fail(`unknown flag: --${name}`)
    const value = eq > 0 ? token.slice(eq + 1) : argv[++index]
    if (value === undefined || value.startsWith('--')) fail(`flag --${name} requires a value`)
    if (MULTI_FLAGS.has(name)) {
      const existing = raw[name]
      const list = Array.isArray(existing) ? existing : []
      list.push(value)
      raw[name] = list
    } else {
      raw[name] = value
    }
  }
  if (raw.help === true) {
    printUsage()
    process.exit(0)
  }
  if (!command) fail('missing command; run with --help for usage')
  const file = typeof raw.file === 'string' ? raw.file : ''
  if (!file) fail('missing required --file <path>')
  const options: CrudOptions = {
    file,
    board: typeof raw.board === 'string' ? raw.board : undefined,
    graph: typeof raw.graph === 'string' ? raw.graph : undefined,
    node: typeof raw.node === 'string' ? raw.node : undefined,
    id: typeof raw.id === 'string' ? raw.id : undefined,
    title: typeof raw.title === 'string' ? raw.title : undefined,
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : undefined,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    summary: typeof raw.summary === 'string' ? raw.summary : undefined,
    phase: typeof raw.phase === 'string' ? raw.phase : undefined,
    kicker: typeof raw.kicker === 'string' ? raw.kicker : undefined,
    kind: typeof raw.kind === 'string' ? raw.kind : undefined,
    label: typeof raw.label === 'string' ? raw.label : undefined,
    order: typeof raw.order === 'string' ? raw.order : undefined,
    col: typeof raw.col === 'string' ? raw.col : undefined,
    row: typeof raw.row === 'string' ? raw.row : undefined,
    from: typeof raw.from === 'string' ? raw.from : undefined,
    to: typeof raw.to === 'string' ? raw.to : undefined,
    query: typeof raw.query === 'string' ? raw.query : undefined,
    json: typeof raw.json === 'string' ? raw.json : undefined,
    points: typeof raw.points === 'string' ? raw.points : undefined,
    optional: typeof raw.optional === 'boolean' ? raw.optional : undefined,
    force: raw.force === true,
    fix: raw.fix === true,
    pretty: raw.pretty === true,
    activeOnly: raw['active-only'] === true,
    set: Array.isArray(raw.set) ? raw.set : undefined,
    unset: Array.isArray(raw.unset) ? raw.unset : undefined,
    field: Array.isArray(raw.field) ? raw.field : undefined,
    ops: typeof raw.ops === 'string' ? raw.ops : undefined,
  }
  return { command, options, pretty: options.pretty === true }
}

export function usageText(): string {
  return `draw-crud — fast agent CRUD for local draw JSON files

Usage: npm run draw:crud -- <command> --file <path> [flags]

Commands:
  create            --file <path> [--kind store|board|document] [--title T] [--graph id] [--id boardId] [--force]
  list              --file <path> [--board id] [--graph id]
  get               --file <path> [--board id] [--graph id] [--node id]
  find              --file <path> --query <text> [--board id] [--graph id] [--phase id] [--kind k] [--active-only]
  add-board         --file <path> [--title T] [--graph id] [--id boardId]  (store files; makes it active)
  add-graph         --file <path> --id <graphId> [--title T] [--subtitle S] [--description D] [--board id]
  add-node          --file <path> --graph <gid> --id <nid> --title T [--summary S] [--col n --row n]
                    [--phase id] [--order n] [--kicker K] [--kind step|note|contract|item] [--label L]
                    [--graph childGid] [--points "a|b"] [--optional] [--json {...}] [--field key=value]
  add-edge          --file <path> --graph <gid> --from <id> --to <id> [--kind main|optional|feedback] [--label L]
  update-node       --file <path> --graph <gid> --id <nid> (--set key=value | --json {...} | flags) [--unset key]
  update-graph      --file <path> --graph <gid> --set key=value [--unset key]
  update-document   --file <path> --set key=value [--unset key]
  delete-node       --file <path> --graph <gid> --id <nid>
  delete-edge       --file <path> --graph <gid> --from <id> --to <id> [--kind ...]
  delete-graph      --file <path> --id <gid>
  delete-board      --file <path> --board <id>
  archive-board     --file <path> --board <id>
  restore-board     --file <path> --board <id>
  batch             --file <path> --ops '<json array of {command,...}>'  (read+write once)
  validate          --file <path> [--fix]

All commands print compact JSON to stdout; errors print {"ok":false,"error"} to stderr and exit 1.
Pass --pretty for human-readable output. Files are local only; never commit user graph data.`
}

function printUsage(): void {
  process.stdout.write(`${usageText()}\n`)
}

async function cli(): Promise<void> {
  try {
    const { command, options, pretty } = parseArgv(process.argv.slice(2))
    const result = await runCrudCommand(command, options)
    process.stdout.write(`${JSON.stringify(result, null, pretty ? 2 : 0)}\n`)
    if (command === 'validate' && result.valid === false) process.exitCode = 1
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`${JSON.stringify({ ok: false, error: message })}\n`)
    process.exitCode = 1
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : ''
if (import.meta.url === invokedPath) {
  void cli()
}
