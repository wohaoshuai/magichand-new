/**
 * Live CRUD reconciliation for /draw.
 *
 * Draw boards can be changed while the canvas is open — by the graph Agent,
 * by the tree bound to a board, or by another tab/agent writing the shared
 * browser store. This module turns two board documents into an explicit list
 * of node/edge/graph create / update / delete events so the renderer can
 * apply incremental transitions instead of reloading the whole board.
 */

import type { DrawDocument, DrawEdge, DrawGraphDef, DrawNode } from './types'

export type DrawLiveCrudKind = 'create' | 'update' | 'delete'

export type DrawLiveSource = 'agent' | 'tree' | 'external' | 'live'

export interface DrawLiveNodeChange {
  kind: DrawLiveCrudKind
  graphId: string
  nodeId: string
  key: string
  title: string
  /** Next node for create/update, previous snapshot for delete. */
  node: DrawNode
  previous?: DrawNode
  changedFields?: string[]
  /** True when only layout coordinates (col/row) changed (a reorg/move). */
  positionOnly?: boolean
  /** Graph snapshot before the change, used for ghosts and reorg motion. */
  previousGraph?: DrawGraphDef
}

export interface DrawLiveEdgeChange {
  kind: DrawLiveCrudKind
  graphId: string
  edgeKey: string
  key: string
  title: string
  from: string
  to: string
  /** Next edge for create/update, previous snapshot for delete. */
  edge: DrawEdge
  previousEdge?: DrawEdge
  previousGraph?: DrawGraphDef
}

export interface DrawLiveGraphChange {
  kind: DrawLiveCrudKind
  graphId: string
  key: string
  title: string
  changedFields?: string[]
}

export interface DrawLiveCounts {
  create: number
  update: number
  delete: number
}

export interface DrawLiveDiff {
  boardId: string
  source: DrawLiveSource
  nodeChanges: DrawLiveNodeChange[]
  edgeChanges: DrawLiveEdgeChange[]
  graphChanges: DrawLiveGraphChange[]
  documentFields: string[]
  counts: DrawLiveCounts
  total: number
}

export interface DrawLiveNodeMark extends DrawLiveNodeChange {
  /** Monotonic client sequence; also keys the one-shot flash element. */
  at: number
  source: DrawLiveSource
}

export interface DrawLiveEdgeMark extends DrawLiveEdgeChange {
  at: number
  source: DrawLiveSource
}

export interface DrawLiveFeedRow {
  key: string
  kind: DrawLiveCrudKind
  entity: 'node' | 'edge' | 'graph' | 'document' | 'layout'
  title: string
  detail?: string
}

export interface DrawLiveFeedBatch {
  id: number
  at: number
  source: DrawLiveSource
  counts: DrawLiveCounts
  rows: DrawLiveFeedRow[]
  total: number
}

const NODE_FIELDS: Array<keyof DrawNode> = [
  'title',
  'summary',
  'kicker',
  'phase',
  'col',
  'row',
  'optional',
  'kind',
  'label',
  'categoryTitle',
  'categoryShort',
  'graph',
  'points',
  'inputs',
  'outputs',
  'reads',
  'writes',
  'apis',
  'forbidden',
  'rules',
  'gates',
  'failures',
  'order',
]

const GRAPH_FIELDS = ['title', 'subtitle', 'description'] as const

const GRAPH_FIELD_LABELS: Record<string, string> = {
  title: '标题',
  subtitle: '副标题',
  description: '说明',
  summary: '说明',
  kicker: '类型',
  phase: '阶段',
  col: '列',
  row: '行',
  optional: '可选',
  kind: '种类',
  label: '标签',
  categoryTitle: '分类',
  categoryShort: '分类',
  graph: '子图',
  points: '要点',
  inputs: '输入',
  outputs: '输出',
  reads: '读取',
  writes: '写入',
  apis: '接口',
  forbidden: '禁止',
  rules: '规则',
  gates: '门槛',
  failures: '失败处理',
  order: '顺序',
  startGraph: '起始图',
  phases: '阶段',
}

export function drawFieldLabel(field: string): string {
  return GRAPH_FIELD_LABELS[field] ?? field
}

export function drawChangedFieldsLabel(fields: string[] | undefined): string {
  if (!fields || fields.length === 0) return ''
  return fields.slice(0, 3).map(drawFieldLabel).join(' · ') + (fields.length > 3 ? '…' : '')
}

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (left === undefined || right === undefined) return false
  return JSON.stringify(left) === JSON.stringify(right)
}

function changedNodeFields(previous: DrawNode, next: DrawNode): string[] {
  const fields: string[] = []
  const seen = new Set<string>()
  const check = (field: keyof DrawNode) => {
    seen.add(field)
    if (!sameValue(previous[field], next[field])) fields.push(field)
  }
  for (const field of NODE_FIELDS) check(field)
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (seen.has(key)) continue
    const field = key as keyof DrawNode
    if (!sameValue(previous[field], next[field])) fields.push(key)
  }
  return fields
}

function changedGraphFields(previous: DrawGraphDef, next: DrawGraphDef): string[] {
  const fields: string[] = []
  for (const field of GRAPH_FIELDS) {
    if (!sameValue(previous[field], next[field])) fields.push(field)
  }
  return fields
}

function sameEdge(left: DrawEdge, right: DrawEdge): boolean {
  return (
    left.from === right.from &&
    left.to === right.to &&
    (left.kind ?? 'main') === (right.kind ?? 'main') &&
    (left.label ?? '') === (right.label ?? '')
  )
}

/** Stable edge identity within one graph (duplicate endpoints get #0/#1…). */
export function drawEdgeKeys(
  edges: ReadonlyArray<Pick<DrawEdge, 'from' | 'to'>>,
): string[] {
  const seen = new Map<string, number>()
  return edges.map((edge) => {
    const base = `${edge.from}->${edge.to}`
    const index = seen.get(base) ?? 0
    seen.set(base, index + 1)
    return `${base}#${index}`
  })
}

function emptyDiff(boardId: string, source: DrawLiveSource): DrawLiveDiff {
  return {
    boardId,
    source,
    nodeChanges: [],
    edgeChanges: [],
    graphChanges: [],
    documentFields: [],
    counts: { create: 0, update: 0, delete: 0 },
    total: 0,
  }
}

function edgeTitle(
  edge: DrawEdge,
  nodes: Map<string, DrawNode>,
): string {
  const from = nodes.get(edge.from)?.title ?? edge.from
  const to = nodes.get(edge.to)?.title ?? edge.to
  return `${from} → ${to}`
}

/**
 * Compare two documents of the same board and emit per-entity CRUD events.
 * Metadata such as `runs`, `revision`, `updatedAt` or `lastAgent` never
 * belongs to the document and therefore never produces CRUD noise.
 */
export function diffDrawDocuments(
  previous: DrawDocument,
  next: DrawDocument,
  options: { boardId?: string; source?: DrawLiveSource } = {},
): DrawLiveDiff {
  const source = options.source ?? 'live'
  const boardId = options.boardId ?? ''
  const diff = emptyDiff(boardId, source)
  if (previous === next) return diff

  const documentFields: string[] = []
  for (const field of ['title', 'subtitle', 'description', 'startGraph', 'phases'] as const) {
    if (!sameValue(previous[field], next[field])) documentFields.push(field)
  }

  const previousGraphs = previous.graphs ?? {}
  const nextGraphs = next.graphs ?? {}
  const graphIds = [
    ...Object.keys(nextGraphs),
    ...Object.keys(previousGraphs).filter((id) => !(id in nextGraphs)),
  ]

  for (const graphId of graphIds) {
    const prevGraph = previousGraphs[graphId]
    const nextGraph = nextGraphs[graphId]
    if (prevGraph && !nextGraph) {
      diff.graphChanges.push({
        kind: 'delete',
        graphId,
        key: `graph:${graphId}`,
        title: prevGraph.title || graphId,
      })
      for (const node of prevGraph.nodes) {
        diff.nodeChanges.push({
          kind: 'delete',
          graphId,
          nodeId: node.id,
          key: `node:${graphId}:${node.id}`,
          title: node.title,
          node,
          previous: node,
          previousGraph: prevGraph,
        })
      }
      const prevNodes = new Map(prevGraph.nodes.map((node) => [node.id, node]))
      prevGraph.edges.forEach((edge, index) => {
        const edgeKey = drawEdgeKeys(prevGraph.edges)[index]
        diff.edgeChanges.push({
          kind: 'delete',
          graphId,
          edgeKey,
          key: `edge:${graphId}:${edgeKey}`,
          title: edgeTitle(edge, prevNodes),
          from: edge.from,
          to: edge.to,
          edge,
          previousEdge: edge,
          previousGraph: prevGraph,
        })
      })
      continue
    }
    if (!prevGraph && nextGraph) {
      diff.graphChanges.push({
        kind: 'create',
        graphId,
        key: `graph:${graphId}`,
        title: nextGraph.title || graphId,
      })
      for (const node of nextGraph.nodes) {
        diff.nodeChanges.push({
          kind: 'create',
          graphId,
          nodeId: node.id,
          key: `node:${graphId}:${node.id}`,
          title: node.title,
          node,
        })
      }
      const nextNodes = new Map(nextGraph.nodes.map((node) => [node.id, node]))
      nextGraph.edges.forEach((edge, index) => {
        const edgeKey = drawEdgeKeys(nextGraph.edges)[index]
        diff.edgeChanges.push({
          kind: 'create',
          graphId,
          edgeKey,
          key: `edge:${graphId}:${edgeKey}`,
          title: edgeTitle(edge, nextNodes),
          from: edge.from,
          to: edge.to,
          edge,
        })
      })
      continue
    }
    if (!prevGraph || !nextGraph) continue

    const graphFields = changedGraphFields(prevGraph, nextGraph)
    if (graphFields.length > 0) {
      diff.graphChanges.push({
        kind: 'update',
        graphId,
        key: `graph:${graphId}`,
        title: nextGraph.title || graphId,
        changedFields: graphFields,
      })
    }

    const prevNodes = new Map(prevGraph.nodes.map((node) => [node.id, node]))
    const nextNodes = new Map(nextGraph.nodes.map((node) => [node.id, node]))
    for (const node of nextGraph.nodes) {
      const prevNode = prevNodes.get(node.id)
      if (!prevNode) {
        diff.nodeChanges.push({
          kind: 'create',
          graphId,
          nodeId: node.id,
          key: `node:${graphId}:${node.id}`,
          title: node.title,
          node,
        })
        continue
      }
      const fields = changedNodeFields(prevNode, node)
      if (fields.length > 0) {
        const positionOnly = fields.every((field) => field === 'col' || field === 'row')
        diff.nodeChanges.push({
          kind: 'update',
          graphId,
          nodeId: node.id,
          key: `node:${graphId}:${node.id}`,
          title: node.title,
          node,
          previous: prevNode,
          changedFields: fields,
          ...(positionOnly ? { positionOnly: true } : {}),
          previousGraph: prevGraph,
        })
      }
    }
    for (const node of prevGraph.nodes) {
      if (nextNodes.has(node.id)) continue
      diff.nodeChanges.push({
        kind: 'delete',
        graphId,
        nodeId: node.id,
        key: `node:${graphId}:${node.id}`,
        title: node.title,
        node,
        previous: node,
        previousGraph: prevGraph,
      })
    }

    const prevEdgeKeys = drawEdgeKeys(prevGraph.edges)
    const nextEdgeKeys = drawEdgeKeys(nextGraph.edges)
    const prevEdges = new Map(prevEdgeKeys.map((key, index) => [key, prevGraph.edges[index]]))
    const nextEdges = new Map(nextEdgeKeys.map((key, index) => [key, nextGraph.edges[index]]))
    nextEdgeKeys.forEach((edgeKey, index) => {
      const edge = nextGraph.edges[index]
      const prevEdge = prevEdges.get(edgeKey)
      if (!prevEdge) {
        diff.edgeChanges.push({
          kind: 'create',
          graphId,
          edgeKey,
          key: `edge:${graphId}:${edgeKey}`,
          title: edgeTitle(edge, nextNodes),
          from: edge.from,
          to: edge.to,
          edge,
        })
        return
      }
      if (!sameEdge(prevEdge, edge)) {
        diff.edgeChanges.push({
          kind: 'update',
          graphId,
          edgeKey,
          key: `edge:${graphId}:${edgeKey}`,
          title: edgeTitle(edge, nextNodes),
          from: edge.from,
          to: edge.to,
          edge,
          previousEdge: prevEdge,
          previousGraph: prevGraph,
        })
      }
    })
    prevEdgeKeys.forEach((edgeKey, index) => {
      if (nextEdges.has(edgeKey)) return
      const edge = prevGraph.edges[index]
      diff.edgeChanges.push({
        kind: 'delete',
        graphId,
        edgeKey,
        key: `edge:${graphId}:${edgeKey}`,
        title: edgeTitle(edge, prevNodes),
        from: edge.from,
        to: edge.to,
        edge,
        previousEdge: edge,
        previousGraph: prevGraph,
      })
    })
  }

  diff.documentFields = documentFields
  for (const change of diff.nodeChanges) diff.counts[change.kind] += 1
  for (const change of diff.edgeChanges) diff.counts[change.kind] += 1
  for (const change of diff.graphChanges) diff.counts[change.kind] += 1
  diff.total = diff.nodeChanges.length + diff.edgeChanges.length + diff.graphChanges.length
  return diff
}

/** True when a diff is purely a layout tidy/reorg (only node coordinates moved). */
export function isPositionOnlyReorg(diff: DrawLiveDiff): boolean {
  return (
    diff.nodeChanges.length > 0 &&
    diff.edgeChanges.length === 0 &&
    diff.graphChanges.length === 0 &&
    diff.documentFields.length === 0 &&
    diff.nodeChanges.every(
      (change) => change.kind === 'update' && change.positionOnly === true,
    )
  )
}

export function liveFeedRowsFromDiff(diff: DrawLiveDiff): DrawLiveFeedRow[] {
  if (isPositionOnlyReorg(diff)) {
    return [
      {
        key: 'layout:reorg',
        kind: 'update',
        entity: 'layout',
        title: '整理布局',
        detail: `${diff.nodeChanges.length} 张卡片`,
      },
    ]
  }
  const rows: DrawLiveFeedRow[] = []
  for (const change of diff.nodeChanges) {
    rows.push({
      key: change.key,
      kind: change.kind,
      entity: 'node',
      title: change.title,
      detail: change.kind === 'update' ? drawChangedFieldsLabel(change.changedFields) : undefined,
    })
  }
  for (const change of diff.graphChanges) {
    rows.push({
      key: change.key,
      kind: change.kind,
      entity: 'graph',
      title: change.title,
      detail:
        change.kind === 'update' ? drawChangedFieldsLabel(change.changedFields) : undefined,
    })
  }
  for (const change of diff.edgeChanges) {
    rows.push({
      key: change.key,
      kind: change.kind,
      entity: 'edge',
      title: change.title,
    })
  }
  if (diff.documentFields.length > 0) {
    rows.push({
      key: 'document',
      kind: 'update',
      entity: 'document',
      title: '图表信息',
      detail: drawChangedFieldsLabel(diff.documentFields),
    })
  }
  return rows
}
