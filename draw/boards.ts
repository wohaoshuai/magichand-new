/** Prompt-editable /draw graph boards: model, validation and local persistence. */

import type { DrawDocument, DrawEdge, DrawGraphDef, DrawNode, DrawPhase } from './types'
import { articleProductionDocument } from './data/article-production'
import { optimizationPointsDocument } from './data/optimizations'

export interface DrawBoardAgentNote {
  prompt: string
  summary: string
  at: string
}

export interface DrawBoard extends DrawDocument {
  id: string
  builtin?: boolean
  createdAt: string
  updatedAt: string
  revision: number
  /** Magic Hand tree (session) that edits this graph, created lazily. */
  sessionId?: string
  lastAgent?: DrawBoardAgentNote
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
export const BUILTIN_BOARD_ID = 'article-production'
export const OPTIMIZATIONS_BOARD_ID = 'performance-optimizations'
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

function cloneDocument(doc: DrawDocument): DrawDocument {
  return JSON.parse(JSON.stringify(doc)) as DrawDocument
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

export function builtinDrawBoard(): DrawBoard {
  const base = cloneDocument(articleProductionDocument)
  const now = nowIso()
  return {
    ...base,
    id: BUILTIN_BOARD_ID,
    builtin: true,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  }
}

export function optimizationPointsBoard(): DrawBoard {
  const base = cloneDocument(optimizationPointsDocument)
  const now = nowIso()
  return {
    ...base,
    id: OPTIMIZATIONS_BOARD_ID,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  }
}

function seededBoardsStore(): DrawBoardsStore {
  const builtin = builtinDrawBoard()
  const optimizations = optimizationPointsBoard()
  return {
    version: 1,
    boards: [builtin, optimizations],
    activeBoardId: optimizations.id,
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
  const graphId = 'flow'
  return {
    version: articleProductionDocument.version,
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
  return {
    ...document,
    id,
    ...(raw.builtin === true ? { builtin: true } : {}),
    createdAt: asText(raw.createdAt, 40) || now,
    updatedAt: asText(raw.updatedAt, 40) || now,
    revision,
    ...(typeof raw.sessionId === 'string' && raw.sessionId.trim()
      ? { sessionId: raw.sessionId.trim().slice(0, 80) }
      : {}),
    ...(lastAgent ? { lastAgent } : {}),
  }
}

export function readDrawBoardsStore(): DrawBoardsStore {
  if (typeof window === 'undefined') return seededBoardsStore()
  try {
    const raw = window.localStorage.getItem(DRAW_BOARDS_STORAGE_KEY)
    if (!raw) return seededBoardsStore()
    const parsed: unknown = JSON.parse(raw)
    const source = isRecord(parsed) ? parsed : {}
    const boards: DrawBoard[] = []
    const seen = new Set<string>()
    if (Array.isArray(source.boards)) {
      for (const entry of source.boards) {
        if (!isRecord(entry)) continue
        const board = sanitizeBoardMetadata(entry, articleProductionDocument)
        if (!board || seen.has(board.id)) continue
        if (board.builtin && board.id !== BUILTIN_BOARD_ID) continue
        seen.add(board.id)
        boards.push(board)
      }
    }
    const builtinIndex = boards.findIndex((board) => board.id === BUILTIN_BOARD_ID)
    if (builtinIndex < 0) {
      boards.unshift(builtinDrawBoard())
    } else {
      boards.unshift(boards.splice(builtinIndex, 1)[0])
    }
    // Seed the optimization board for existing browsers and refresh the
    // unedited seed when it predates the latest graph (multi-level drill or
    // main-process breakdown).
    // Once the board has been edited (revision > 1 / lastAgent / sessionId),
    // user edits are preserved like any other board.
    const existingIndex = boards.findIndex((board) => board.id === OPTIMIZATIONS_BOARD_ID)
    const legacySeed =
      existingIndex >= 0 &&
      boards[existingIndex].revision === 1 &&
      !boards[existingIndex].lastAgent &&
      !boards[existingIndex].sessionId &&
      (!boards[existingIndex].graphs.overview ||
        !boards[existingIndex].graphs.process ||
        !boards[existingIndex].graphs.motion?.nodes.some((node) => node.id === 'motion-hover') ||
        !boards[existingIndex].graphs.input?.nodes.some((node) => node.id === 'input-card-drag') ||
        !boards[existingIndex].graphs.state?.nodes.some((node) => node.id === 'state-draw') ||
        !boards[existingIndex].graphs.state?.nodes.some((node) => node.id === 'state-initial') ||
        !boards[existingIndex].graphs.submit?.nodes.every(
          (node) => !node.inputs && Boolean(node.points?.length),
        ))
    const insertedOptimizations = existingIndex < 0
    if (insertedOptimizations) {
      boards.splice(1, 0, optimizationPointsBoard())
    } else if (legacySeed) {
      boards[existingIndex] = optimizationPointsBoard()
    }
    const activeRequested = typeof source.activeBoardId === 'string' ? source.activeBoardId : ''
    const seededActive = insertedOptimizations || legacySeed
    const activeBoardId = seededActive
      ? OPTIMIZATIONS_BOARD_ID
      : boards.some((board) => board.id === activeRequested)
        ? activeRequested
        : BUILTIN_BOARD_ID
    return { version: 1, boards, activeBoardId }
  } catch {
    return seededBoardsStore()
  }
}

export function persistDrawBoardsStore(store: DrawBoardsStore): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(DRAW_BOARDS_STORAGE_KEY, JSON.stringify(store))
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

export function resetBuiltinBoard(current: DrawBoard): DrawBoard {
  const base = cloneDocument(articleProductionDocument)
  return {
    ...base,
    id: BUILTIN_BOARD_ID,
    builtin: true,
    createdAt: current.createdAt,
    updatedAt: nowIso(),
    revision: 1,
    ...(current.sessionId ? { sessionId: current.sessionId } : {}),
  }
}

export function updateBoardSessionId(board: DrawBoard, sessionId: string): DrawBoard {
  return { ...board, sessionId }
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

/** Build the Magic Hand Agent prompt to create or edit a whole graph board. */
export function buildGraphAgentPrompt(board: DrawBoard, instruction: string): string {
  const trimmed = instruction.trim()
  if (!trimmed) throw new Error('请输入想让 Agent 如何修改图表。')
  const payload = JSON.stringify(editableDocument(board))
  const prompt = `编辑 Draw 图表「${board.title}」：${trimmed}

\`\`\`text
你是 Magic Hand 的图表编辑 agent。不要调用工具，不要改动任何文件，只更新下面的图表 JSON。

当前图表（JSON）：
${payload}

用户指令：
${trimmed}

输出要求：
1. 只基于上面这份当前图表 JSON 和本次用户指令，不要沿用之前对话里的旧图表。
2. 返回完整更新后的图表 JSON，顶层包含 version / title / subtitle / startGraph / phases / graphs。
3. graphs 是对象：键是图 id，值是 { title, subtitle?, nodes, edges }。startGraph 必须指向 graphs 中存在的 id。
4. 每个节点包含 id、order、kicker、phase、title、summary、col、row，可选 optional、kind（step/note/contract/item）、label、graph；信息卡优先用 points 字符串数组写 2–5 条重要 bullet points（像 mindmap 汇集信息），不要默认套 inputs/outputs/rules/gates/failures。只有在确实描述流程契约、权限边界或质量门禁时才使用 inputs/outputs/reads/writes/apis/forbidden/rules/gates/failures 字符串数组。col/row 是 0 起始整数，新卡片请分配到不冲突的格子。
5. 节点 phase 必须是 phases 中某个 id；如需新分类，请同时在 phases 里添加 { id, label, title }。
6. 连线形如 { "from": "<节点 id>", "to": "<节点 id>", "kind"?: "optional"|"feedback", "label"?: "..." }，from/to 必须引用本图 nodes 中存在的 id，不能自环。删除节点时一并删除相关连线。
7. workflow 卡片用 node.graph 指向 graphs 中的子图 id；普通卡片不要写 graph。保留未涉及字段、未涉及节点和坐标。
8. 只输出一个 fenced magic-graph 块（一个合法 JSON 对象，不要注释），之后附上 magic-meta 围栏（intent / outcome，简洁中文），不要输出其他解释文字。
\`\`\``
  if (prompt.length > GRAPH_PROMPT_MAX_CHARS) {
    throw new Error(
      `图表或指令内容过长（${prompt.length} 字符），超过发送上限 ${GRAPH_PROMPT_MAX_CHARS}。请精简图表或指令后重试。`,
    )
  }
  return prompt
}
