import type {
  CardDisplayMode, DrawDocument, DrawEdge, DrawGraphDef, DrawNode, DrawPhase, EdgeModel, GraphModel, Rect,
} from './types'
import { defaultDrawDocument } from './data/default-document'
import { clampCardDensity } from './density'

export let doc: DrawDocument = defaultDrawDocument

export const CARD_W = 228
export const CARD_H = 92
/** Ultra-compact title labels: width adapts to the title, height is one or two lines. */
export const ULTRA_CARD_MIN_W = 36
export const ULTRA_CARD_W = 228
export const ULTRA_CARD_H_SINGLE = 24
export const ULTRA_CARD_H = 36
const ULTRA_FONT_PX = 11
const ULTRA_PAD_X = 8
const ULTRA_TEXT_BUFFER = 10
export const GAP_X = 100
export const GAP_Y = 34
export const PAD = 56
export const MIN_SCALE = 0.2
export const MAX_SCALE = 2.4

export interface CardMetrics {
  width: number
  height: number
}

/** Deterministic width estimate for the 11px Instrument Sans card title. */
function titleTextWidth(text: string): number {
  let width = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (/\s/.test(char)) width += 3
    else if (code >= 0x2e80) width += ULTRA_FONT_PX
    else if (/[ilI.,:;|'!]/.test(char)) width += 3.2
    else if (/[mwMW@#%&]/.test(char)) width += 9
    else if (/[A-Z]/.test(char)) width += 7.2
    else width += 6.1
  }
  return width
}

/**
 * Ultra-compact title label: wide enough for the title on one line when it
 * fits (with a small safety buffer), otherwise clamp to the max width and
 * wrap to two lines. Short titles therefore shrink their whole column instead
 * of leaving the fixed 228px plate mostly empty.
 */
export function ultraCardMetrics(node: Pick<DrawNode, 'title'>): CardMetrics {
  const fullWidth = Math.ceil(titleTextWidth(node.title)) + ULTRA_PAD_X + ULTRA_TEXT_BUFFER
  if (fullWidth <= ULTRA_CARD_W) {
    return { width: Math.max(ULTRA_CARD_MIN_W, fullWidth), height: ULTRA_CARD_H_SINGLE }
  }
  return { width: ULTRA_CARD_W, height: ULTRA_CARD_H }
}

export function cardMetricsFor(
  mode: CardDisplayMode = 'standard',
  node?: Pick<DrawNode, 'title'>,
): CardMetrics {
  if (mode === 'ultra' && node) return ultraCardMetrics(node)
  return mode === 'ultra'
    ? { width: ULTRA_CARD_W, height: ULTRA_CARD_H }
    : { width: CARD_W, height: CARD_H }
}

export interface CardRect {
  left: number
  top: number
  width: number
  height: number
}

export interface GraphGeometry {
  width: number
  height: number
  cols: number
  rows: number
  pad: number
  gapX: number
  gapY: number
  colWidths: number[]
  rowHeights: number[]
  colLefts: number[]
  rowTops: number[]
  cardMode: CardDisplayMode
}

/**
 * Per-graph grid geometry. Standard plates keep the fixed 228x92 grid; ultra
 * mode sizes every column to its widest title and every row to its tallest
 * label (24px single-line or 36px two-line), so dense title-only maps do not
 * keep large empty gaps around short titles.
 */
export function graphGeometry(
  model: Pick<GraphModel, 'nodes' | 'cols' | 'rows'>,
  density = 1,
  cardMode: CardDisplayMode = 'standard',
): GraphGeometry {
  const pad = layoutPad(density)
  const gapX = layoutGapX(density)
  const gapY = layoutGapY(density)
  const cols = Math.max(1, model.cols)
  const rows = Math.max(1, model.rows)
  const colWidths = Array.from({ length: cols }, (_, col) => {
    if (cardMode !== 'ultra') return CARD_W
    let width = ULTRA_CARD_MIN_W
    for (const node of model.nodes) {
      if (node.col === col) width = Math.max(width, ultraCardMetrics(node).width)
    }
    return width
  })
  const rowHeights = Array.from({ length: rows }, (_, row) => {
    if (cardMode !== 'ultra') return CARD_H
    let height = ULTRA_CARD_H_SINGLE
    for (const node of model.nodes) {
      if (node.row === row) height = Math.max(height, ultraCardMetrics(node).height)
    }
    return height
  })
  const colLefts: number[] = []
  let x = pad
  for (const width of colWidths) {
    colLefts.push(x)
    x += width + gapX
  }
  const rowTops: number[] = []
  let y = pad
  for (const height of rowHeights) {
    rowTops.push(y)
    y += height + gapY
  }
  return {
    width: pad * 2 + colWidths.reduce((sum, width) => sum + width, 0) + (cols - 1) * gapX,
    height: pad * 2 + rowHeights.reduce((sum, height) => sum + height, 0) + (rows - 1) * gapY,
    cols,
    rows,
    pad,
    gapX,
    gapY,
    colWidths,
    rowHeights,
    colLefts,
    rowTops,
    cardMode,
  }
}

export function nodeRect(
  node: Pick<DrawNode, 'col' | 'row' | 'title'>,
  geometry: GraphGeometry,
): CardRect {
  const metrics =
    geometry.cardMode === 'ultra'
      ? ultraCardMetrics(node)
      : { width: CARD_W, height: CARD_H }
  return {
    left: geometry.colLefts[node.col] ?? geometry.pad,
    top: geometry.rowTops[node.row] ?? geometry.pad,
    width: metrics.width,
    height: metrics.height,
  }
}

export const phaseById = new Map(doc.phases.map((phase) => [phase.id, phase]))

/** Gaps and edge padding scale inversely with card density; 100% keeps the default grid. */
export function layoutPad(density = 1): number {
  return Math.max(24, Math.round(PAD / clampCardDensity(density)))
}

export function layoutGapX(density = 1): number {
  return Math.max(18, Math.round(GAP_X / clampCardDensity(density)))
}

export function layoutGapY(density = 1): number {
  return Math.max(10, Math.round(GAP_Y / clampCardDensity(density)))
}

export function nodeX(
  node: DrawNode,
  density = 1,
  cardMode: CardDisplayMode = 'standard',
): number {
  if (cardMode === 'ultra') {
    const geometry = graphGeometry(
      { nodes: [node], cols: node.col + 1, rows: node.row + 1 },
      density,
      cardMode,
    )
    return nodeRect(node, geometry).left
  }
  return layoutPad(density) + node.col * (CARD_W + layoutGapX(density))
}

export function nodeY(
  node: DrawNode,
  density = 1,
  cardMode: CardDisplayMode = 'standard',
): number {
  if (cardMode === 'ultra') {
    const geometry = graphGeometry(
      { nodes: [node], cols: node.col + 1, rows: node.row + 1 },
      density,
      cardMode,
    )
    return nodeRect(node, geometry).top
  }
  return layoutPad(density) + node.row * (CARD_H + layoutGapY(density))
}

export function edgePathBetween(
  from: DrawNode,
  to: DrawNode,
  density = 1,
  cardMode: CardDisplayMode = 'standard',
  geometry?: GraphGeometry,
): string {
  const geo =
    geometry ??
    graphGeometry(
      {
        nodes: [from, to],
        cols: Math.max(from.col, to.col) + 1,
        rows: Math.max(from.row, to.row) + 1,
      },
      density,
      cardMode,
    )
  const a = nodeRect(from, geo)
  const b = nodeRect(to, geo)
  return edgePathFromRects(a, b, from.col === to.col)
}

/**
 * Edge path between two explicit card rectangles. Used by reorg animations to
 * interpolate edges frame by frame while cards glide to their new grid cells.
 */
export function edgePathFromRects(a: Rect, b: Rect, vertical: boolean): string {
  if (vertical) {
    const sx = a.left + a.width / 2
    const sy = a.top + a.height
    const tx = b.left + b.width / 2
    const ty = b.top
    const k = Math.max(18, Math.abs(ty - sy) * 0.5)
    return `M ${sx} ${sy} C ${sx} ${sy + k}, ${tx} ${ty - k}, ${tx} ${ty}`
  }

  const sx = a.left + a.width
  const sy = a.top + a.height / 2
  const tx = b.left
  const ty = b.top + b.height / 2

  // Straight horizontal S-curve (same y on both ends for same-row edges).
  // Edges that skip columns pass behind intermediate labels; ultra-compact
  // labels carry an opaque paper background so the line is masked by text.
  const dx = (tx - sx) * 0.52
  return `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`
}

export function edgePath(from: DrawNode, to: DrawNode): string {
  return edgePathBetween(from, to, 1)
}

export function modelWorldSize(
  model: Pick<GraphModel, 'cols' | 'rows'> & Partial<Pick<GraphModel, 'nodes'>>,
  density = 1,
  cardMode: CardDisplayMode = 'standard',
): { width: number; height: number } {
  if (cardMode === 'ultra' && model.nodes) {
    const geometry = graphGeometry(
      { nodes: model.nodes, cols: model.cols, rows: model.rows },
      density,
      cardMode,
    )
    return { width: geometry.width, height: geometry.height }
  }
  const pad = layoutPad(density)
  const metrics = cardMetricsFor(cardMode)
  return {
    width: pad * 2 + model.cols * metrics.width + (model.cols - 1) * layoutGapX(density),
    height: pad * 2 + model.rows * metrics.height + (model.rows - 1) * layoutGapY(density),
  }
}

export function buildModel(id: string, def: DrawGraphDef): GraphModel {
  const cols = Math.max(1, ...def.nodes.map((node) => node.col + 1))
  const rows = Math.max(1, ...def.nodes.map((node) => node.row + 1))
  const worldW = PAD * 2 + cols * CARD_W + (cols - 1) * GAP_X
  const worldH = PAD * 2 + rows * CARD_H + (rows - 1) * GAP_Y
  const nodeById = new Map(def.nodes.map((node) => [node.id, node]))
  const edges = def.edges
    .map((edge, index) => {
      const from = nodeById.get(edge.from)
      const to = nodeById.get(edge.to)
      if (!from || !to) return null
      const model: EdgeModel = {
        from: edge.from,
        to: edge.to,
        kind: edge.kind,
        index,
        d: edgePath(from, to),
      }
      return model
    })
    .filter((edge): edge is EdgeModel => edge !== null)
  const sequence = def.nodes
    .filter((node) => node.order > 0)
    .sort((a, b) => a.order - b.order)
  return {
    id,
    title: def.title,
    subtitle: def.subtitle ?? '',
    nodes: def.nodes,
    nodeById,
    edges,
    sequence,
    cols,
    rows,
    worldW,
    worldH,
  }
}

export const graphModels: Record<string, GraphModel> = {}
export const graphStepCounts: Record<string, number> = {}
for (const [id, def] of Object.entries(doc.graphs)) {
  graphModels[id] = buildModel(id, def)
  graphStepCounts[id] = def.nodes.filter((node) => node.order > 0).length
}
export const startGraphId = graphModels[doc.startGraph]
  ? doc.startGraph
  : Object.keys(graphModels)[0]
export const startModel = graphModels[startGraphId]

const detailModels = new Map<string, GraphModel>()

/**
 * Switch the active graph document (board switch, prompt edit or reset).
 * Mutates the exported model/map containers in place so components that hold
 * `phaseById`, `graphModels`, `graphStepCounts` or the `startModel` identity
 * automatically render the new document after a React re-render.
 */
export function loadDocument(nextDoc: DrawDocument): void {
  const normalized = JSON.parse(JSON.stringify(nextDoc)) as DrawDocument
  doc = normalized
  phaseById.clear()
  for (const phase of normalized.phases) phaseById.set(phase.id, phase)

  const entries = Object.entries(normalized.graphs)
  const resolvedStart = normalized.graphs[normalized.startGraph]
    ? normalized.startGraph
    : entries[0]?.[0] ?? 'main'
  if (!normalized.graphs[resolvedStart]) {
    normalized.graphs[resolvedStart] = { title: normalized.title, nodes: [], edges: [] }
  }

  const models: Record<string, GraphModel> = {}
  for (const [id, def] of Object.entries(normalized.graphs)) {
    models[id] = buildModel(id, def)
  }
  for (const key of Object.keys(graphModels)) {
    if (!(key in models)) delete graphModels[key]
  }
  for (const key of Object.keys(graphStepCounts)) {
    if (!(key in models)) delete graphStepCounts[key]
  }
  for (const [id, def] of Object.entries(normalized.graphs)) {
    graphStepCounts[id] = def.nodes.filter((node) => node.order > 0).length
  }
  const nextStart = models[resolvedStart]
  for (const [id, model] of Object.entries(models)) {
    if (id !== resolvedStart) graphModels[id] = model
  }
  if (nextStart) {
    Object.assign(startModel, nextStart)
    graphModels[resolvedStart] = startModel
  }
  detailModels.clear()
}

function summarizeItems(items: string[] | undefined, fallback = '无'): string {
  if (!items || items.length === 0) return fallback
  const text = items.join(' · ')
  return text.length > 160 ? `${text.slice(0, 157)}…` : text
}

/**
 * Leaf cards keep their full contract in the JSON, but their detail view is
 * rendered as another card graph: inputs/permissions -> rules -> gates ->
 * outputs, with an optional failure branch. Clicking those contract cards
 * opens the final text detail dialog.
 */
export function ensureDetailModel(parentGraphId: string, source: DrawNode): GraphModel {
  const id = `detail:${parentGraphId}:${source.id}`
  const cached = detailModels.get(id)
  if (cached) return cached

  const nodes: DrawNode[] = []
  const edges: DrawEdge[] = []
  const add = (
    nodeId: string,
    label: string,
    title: string,
    summary: string,
    col: number,
    row: number,
    extra: Partial<DrawNode>,
  ) => {
    nodes.push({
      id: nodeId,
      order: 0,
      label,
      kicker: 'CONTRACT',
      phase: source.phase,
      title,
      summary,
      kind: 'contract',
      col,
      row,
      ...extra,
    })
  }
  const has = (nodeId: string) => nodes.some((node) => node.id === nodeId)

  const hasPermissions = Boolean(
    source.reads?.length || source.writes?.length || source.apis?.length || source.forbidden?.length,
  )

  if (source.inputs?.length) {
    add('inputs', 'IN', '输入', summarizeItems(source.inputs), 0, 0, {
      inputs: source.inputs,
    })
  }
  if (hasPermissions) {
    add(
      'permissions',
      'PERM',
      '数据权限',
      `读取 ${source.reads?.length ?? 0} · 写入 ${source.writes?.length ?? 0} · 接口 ${source.apis?.length ?? 0} · 禁止 ${source.forbidden?.length ?? 0}`,
      0,
      source.inputs?.length ? 1 : 0,
      {
        reads: source.reads,
        writes: source.writes,
        apis: source.apis,
        forbidden: source.forbidden,
      },
    )
  }
  if (source.rules?.length) {
    add('rules', 'RULE', '规则 / 处理', summarizeItems(source.rules), 1, 0, {
      rules: source.rules,
    })
  }
  if (source.gates?.length) {
    add('gates', 'GATE', '质量门禁', summarizeItems(source.gates), 2, 0, {
      gates: source.gates,
    })
  }
  if (source.failures?.length) {
    add('failures', 'FAIL', '失败与降级', summarizeItems(source.failures), 2, source.gates?.length ? 1 : 0, {
      failures: source.failures,
    })
  }
  if (source.outputs?.length) {
    add('outputs', 'OUT', '输出', summarizeItems(source.outputs), 3, 0, {
      outputs: source.outputs,
    })
  }
  if (nodes.length === 0) {
    add('summary', 'NOTE', '摘要', source.summary, 0, 0, {})
  }

  if (has('inputs') && has('rules')) edges.push({ from: 'inputs', to: 'rules' })
  if (has('permissions') && has('rules')) edges.push({ from: 'permissions', to: 'rules' })
  if (has('rules') && has('gates')) edges.push({ from: 'rules', to: 'gates' })
  if (has('gates') && has('outputs')) edges.push({ from: 'gates', to: 'outputs' })
  if (has('gates') && has('failures')) edges.push({ from: 'gates', to: 'failures', kind: 'optional' })
  if (has('rules') && has('outputs') && !has('gates')) edges.push({ from: 'rules', to: 'outputs' })
  if (has('inputs') && has('gates') && !has('rules')) edges.push({ from: 'inputs', to: 'gates' })

  const model = buildModel(id, {
    title: source.title,
    subtitle: source.summary,
    nodes,
    edges,
  })
  detailModels.set(id, model)
  return model
}

/**
 * Surface an info card's bullet points as a child layer of cards in the graph
 * (a mindmap-like branch) instead of hiding them behind the Focus dialog.
 * Each bullet card is a final item and opens Focus on click.
 */
export function ensurePointsModel(parentGraphId: string, source: DrawNode): GraphModel {
  const id = `points:${parentGraphId}:${source.id}`
  const cached = detailModels.get(id)
  if (cached) return cached
  const list = source.points ?? []
  const nodes: DrawNode[] = list.map((text, index) => ({
    id: `point-${index + 1}`,
    order: index + 1,
    label: String(index + 1).padStart(2, '0'),
    kicker: 'POINT',
    phase: source.phase,
    title: text,
    summary: `来自：${source.title}`,
    kind: 'item',
    col: 0,
    row: index,
  }))
  const model = buildModel(id, {
    title: source.title,
    subtitle: `${list.length} 个要点`,
    nodes,
    edges: [],
  })
  detailModels.set(id, model)
  return model
}

export function resolveModel(graphId: string): GraphModel | undefined {
  return graphModels[graphId] ?? detailModels.get(graphId)
}

interface ItemEntry {
  text: string
  group: string
  short: string
}

interface PermissionGroupDef {
  key: 'reads' | 'writes' | 'apis' | 'forbidden'
  title: string
  short: string
  items: string[]
}

function isPermissionsNode(node: DrawNode): boolean {
  return Boolean(node.reads?.length || node.writes?.length || node.apis?.length || node.forbidden?.length)
}

function permissionGroups(node: DrawNode): PermissionGroupDef[] {
  const groups: PermissionGroupDef[] = []
  if (node.reads?.length) groups.push({ key: 'reads', title: '允许读取', short: 'READ', items: node.reads })
  if (node.writes?.length) groups.push({ key: 'writes', title: '允许写入', short: 'WRITE', items: node.writes })
  if (node.apis?.length) groups.push({ key: 'apis', title: '接口 / 数据源', short: 'API', items: node.apis })
  if (node.forbidden?.length) groups.push({ key: 'forbidden', title: '禁止', short: 'DENY', items: node.forbidden })
  return groups
}

function collectItemEntries(node: DrawNode): { title: string; short: string; items: ItemEntry[] } | null {
  if (node.categoryTitle) {
    const entries: ItemEntry[] = []
    for (const group of permissionGroups(node)) {
      for (const text of group.items) {
        entries.push({
          text,
          group: node.categoryTitle,
          short: node.categoryShort ?? group.short,
        })
      }
    }
    if (entries.length) {
      return {
        title: node.categoryTitle,
        short: node.categoryShort ?? 'ITEM',
        items: entries,
      }
    }
  }
  const asEntries = (items: string[], group: string, short: string): ItemEntry[] =>
    items.map((text) => ({ text, group, short }))
  if (node.inputs?.length) {
    return { title: '输入', short: 'IN', items: asEntries(node.inputs, '输入', 'INPUT') }
  }
  if (node.rules?.length) {
    return { title: '规则 / 处理', short: 'RULE', items: asEntries(node.rules, '规则 / 处理', 'RULE') }
  }
  if (node.gates?.length) {
    return { title: '质量门禁', short: 'GATE', items: asEntries(node.gates, '质量门禁', 'GATE') }
  }
  if (node.outputs?.length) {
    return { title: '输出', short: 'OUT', items: asEntries(node.outputs, '输出', 'OUT') }
  }
  if (node.failures?.length) {
    return { title: '失败与降级', short: 'FAIL', items: asEntries(node.failures, '失败与降级', 'FAIL') }
  }
  return null
}

function copyContractFields(node: DrawNode): Partial<DrawNode> {
  return {
    inputs: node.inputs,
    outputs: node.outputs,
    reads: node.reads,
    writes: node.writes,
    apis: node.apis,
    forbidden: node.forbidden,
    rules: node.rules,
    gates: node.gates,
    failures: node.failures,
  }
}

/**
 * The next drill level after a contract card: permissions first split into
 * READ / WRITE / API / DENY group cards, then every group opens its item cards
 * (one card per bullet). Other contract categories open their item cards
 * directly. Item cards are atomic and open the final Focus text dialog.
 */
export function ensureItemModel(parentGraphId: string, source: DrawNode): GraphModel {
  const id = `items:${parentGraphId}:${source.id}`
  const cached = detailModels.get(id)
  if (cached) return cached

  // Permissions contract card -> group graph (READ / WRITE / API / DENY).
  if (isPermissionsNode(source) && !source.categoryTitle) {
    const groups = permissionGroups(source)
    const totalItems = groups.reduce((count, group) => count + group.items.length, 0)
    const nodes: DrawNode[] = []
    const edges: DrawEdge[] = []
    nodes.push({
      id: 'root',
      order: 0,
      label: 'ALL',
      kicker: 'GROUP',
      phase: source.phase,
      title: source.title,
      summary: `${groups.length} groups · ${totalItems} items · 点击查看全部`,
      kind: 'item',
      col: 0,
      row: (groups.length - 1) / 2,
      ...copyContractFields(source),
    })
    groups.forEach((group, index) => {
      const nodeId = `group-${group.key}`
      const groupNode: DrawNode = {
        id: nodeId,
        order: index + 1,
        label: group.short,
        kicker: group.short,
        phase: source.phase,
        title: group.title,
        summary: `${group.items.length} items · ${summarizeItems(group.items)}`,
        kind: 'contract',
        categoryTitle: group.title,
        categoryShort: group.short,
        col: 1,
        row: index,
        [group.key]: group.items,
      } as DrawNode
      nodes.push(groupNode)
      edges.push({ from: 'root', to: nodeId })
    })
    const model = buildModel(id, {
      title: source.title,
      subtitle: `${totalItems} items across ${groups.length} groups · 点击分组继续下钻`,
      nodes,
      edges,
    })
    detailModels.set(id, model)
    return model
  }

  const category = collectItemEntries(source) ?? {
    title: source.title,
    short: source.kicker || 'ITEM',
    items: [{ text: source.summary, group: source.title, short: source.kicker || 'ITEM' }],
  }
  const total = category.items.length
  const nodes: DrawNode[] = []
  const edges: DrawEdge[] = []
  nodes.push({
    id: 'root',
    order: 0,
    label: 'ALL',
    kicker: category.short,
    phase: source.phase,
    title: category.title,
    summary: `${total} items · 点击查看全部`,
    kind: 'item',
    col: 0,
    row: (total - 1) / 2,
    ...copyContractFields(source),
  })
  category.items.forEach((entry, index) => {
    const nodeId = `item-${index + 1}`
    const itemNode: DrawNode = {
      id: nodeId,
      order: index + 1,
      label: String(index + 1).padStart(2, '0'),
      kicker: entry.short,
      phase: source.phase,
      title: entry.text,
      summary: `${entry.group} · ${index + 1}/${total}`,
      kind: 'item',
      col: 1,
      row: index,
    }
    nodes.push(itemNode)
    edges.push({ from: 'root', to: nodeId })
  })
  const model = buildModel(id, {
    title: category.title,
    subtitle: `${total} items · 点击条目查看完整内容，←/→ 切换条目`,
    nodes,
    edges,
  })
  detailModels.set(id, model)
  return model
}

export function shortPhaseLabel(phase: DrawPhase | undefined, fallback: string): string {
  if (!phase) return fallback.toUpperCase()
  const tail = phase.label.split('·').pop()?.trim()
  return (tail || phase.id).toUpperCase()
}
