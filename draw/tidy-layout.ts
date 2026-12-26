/**
 * Dynamic board tidy / reorg layout for /draw.
 *
 * Pure helper: computes clean grid rows for edge-less graphs and left-to-right
 * layered columns for graphs with edges, preserving every node field except
 * `col`/`row`. Returns the same object references when a board is already tidy
 * so callers can cheaply skip updates.
 */

import type { DrawBoard } from './boards'
import type { DrawDocument, DrawGraphDef, DrawNode } from './types'

export interface TidyNodeMove {
  graphId: string
  nodeId: string
  fromCol: number
  fromRow: number
  col: number
  row: number
}

export interface TidyBoardResult {
  board: DrawBoard
  changed: boolean
  /** Number of cards whose col/row changed. */
  moved: number
  /** Graphs that received any position change. */
  graphIds: string[]
  moves: TidyNodeMove[]
}

const MAX_GRID_COLUMNS = 5
const MAX_ISOLATED_COLUMNS = 4

function nodeCompare(left: DrawNode, right: DrawNode): number {
  const leftOrder = Number.isFinite(left.order) ? left.order : Number.MAX_SAFE_INTEGER
  const rightOrder = Number.isFinite(right.order) ? right.order : Number.MAX_SAFE_INTEGER
  if (leftOrder !== rightOrder) return leftOrder - rightOrder
  if (left.row !== right.row) return left.row - right.row
  if (left.col !== right.col) return left.col - right.col
  return left.id.localeCompare(right.id)
}

function graphCols(graph: DrawGraphDef): number {
  return Math.max(1, ...graph.nodes.map((node) => Math.max(0, Math.floor(node.col)) + 1))
}

function gridColumns(graph: DrawGraphDef): number {
  const count = graph.nodes.length
  if (count <= 1) return 1
  const oldCols = graphCols(graph)
  // Preserve the designer's column count when it is already reasonable;
  // clamp sparse/very wide grids and avoid empty trailing columns.
  return Math.max(1, Math.min(oldCols, count, MAX_GRID_COLUMNS))
}

interface Point {
  col: number
  row: number
}

function gridPack(nodes: DrawNode[], columns: number): Map<string, Point> {
  const result = new Map<string, Point>()
  const cols = Math.max(1, columns)
  nodes.forEach((node, index) => {
    result.set(node.id, {
      col: index % cols,
      row: Math.floor(index / cols),
    })
  })
  return result
}

function layeredLayout(graph: DrawGraphDef): Map<string, Point> | null {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]))
  const edgeSet = new Set<string>()
  const outgoing = new Map<string, string[]>()
  const incoming = new Map<string, string[]>()
  let validEdges = 0

  for (const edge of graph.edges ?? []) {
    if (!edge || !nodeById.has(edge.from) || !nodeById.has(edge.to)) continue
    if (edge.from === edge.to) continue
    const key = `${edge.from}\u0000${edge.to}`
    if (edgeSet.has(key)) continue
    edgeSet.add(key)
    validEdges += 1
    const out = outgoing.get(edge.from) ?? []
    out.push(edge.to)
    outgoing.set(edge.from, out)
    const inc = incoming.get(edge.to) ?? []
    inc.push(edge.from)
    incoming.set(edge.to, inc)
  }
  if (validEdges === 0) return null

  const connected = new Set<string>()
  for (const key of edgeSet) {
    const [from, to] = key.split('\u0000')
    connected.add(from)
    connected.add(to)
  }
  if (connected.size === 0) return null

  const connectedNodes = graph.nodes.filter((node) => connected.has(node.id)).sort(nodeCompare)
  const isolatedNodes = graph.nodes.filter((node) => !connected.has(node.id)).sort(nodeCompare)

  const ranks = new Map<string, number>()
  const remaining = new Set(connectedNodes.map((node) => node.id))
  const indegree = new Map<string, number>()
  for (const node of connectedNodes) {
    const preds = (incoming.get(node.id) ?? []).filter((id) => remaining.has(id))
    indegree.set(node.id, preds.length)
  }

  const rankFor = (nodeId: string): number => {
    let rank = 0
    let hasPred = false
    for (const pred of incoming.get(nodeId) ?? []) {
      if (remaining.has(pred)) continue
      const predRank = ranks.get(pred)
      if (predRank === undefined) continue
      hasPred = true
      rank = Math.max(rank, predRank + 1)
    }
    return hasPred ? rank : 0
  }

  while (remaining.size > 0) {
    let ready = connectedNodes.filter(
      (node) => remaining.has(node.id) && (indegree.get(node.id) ?? 0) === 0,
    )
    if (ready.length === 0) {
      // Cycle: break it deterministically by order, ignoring back edges.
      const breaker = connectedNodes.find((node) => remaining.has(node.id))
      if (!breaker) break
      indegree.set(breaker.id, 0)
      ready = [breaker]
    }
    ready.sort(nodeCompare)
    for (const node of ready) {
      if (!remaining.has(node.id)) continue
      ranks.set(node.id, rankFor(node.id))
      remaining.delete(node.id)
      for (const child of outgoing.get(node.id) ?? []) {
        if (!remaining.has(child)) continue
        indegree.set(child, Math.max(0, (indegree.get(child) ?? 1) - 1))
      }
    }
  }

  const layers = new Map<number, DrawNode[]>()
  let maxRank = 0
  for (const node of connectedNodes) {
    const rank = ranks.get(node.id) ?? 0
    maxRank = Math.max(maxRank, rank)
    const layer = layers.get(rank) ?? []
    layer.push(node)
    layers.set(rank, layer)
  }

  const result = new Map<string, Point>()
  let maxRows = 0
  for (let rank = 0; rank <= maxRank; rank += 1) {
    const layer = (layers.get(rank) ?? []).sort(nodeCompare)
    maxRows = Math.max(maxRows, layer.length)
    layer.forEach((node, row) => {
      result.set(node.id, { col: rank, row })
    })
  }

  if (isolatedNodes.length > 0) {
    const columns = Math.max(1, Math.min(MAX_ISOLATED_COLUMNS, Math.ceil(Math.sqrt(isolatedNodes.length))))
    isolatedNodes.forEach((node, index) => {
      result.set(node.id, {
        col: index % columns,
        row: maxRows + Math.floor(index / columns),
      })
    })
  }
  return result
}

export function tidyDrawGraph(graph: DrawGraphDef): {
  graph: DrawGraphDef
  moves: Array<{ nodeId: string; fromCol: number; fromRow: number; col: number; row: number }>
} {
  if (!Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    return { graph, moves: [] }
  }
  const plan =
    layeredLayout(graph) ??
    gridPack([...graph.nodes].sort(nodeCompare), gridColumns(graph))
  const moves: Array<{
    nodeId: string
    fromCol: number
    fromRow: number
    col: number
    row: number
  }> = []
  let changed = false
  const nextNodes = graph.nodes.map((node) => {
    const point = plan.get(node.id)
    if (!point || (point.col === node.col && point.row === node.row)) return node
    changed = true
    moves.push({
      nodeId: node.id,
      fromCol: node.col,
      fromRow: node.row,
      col: point.col,
      row: point.row,
    })
    return { ...node, col: point.col, row: point.row }
  })
  if (!changed) return { graph, moves: [] }
  return { graph: { ...graph, nodes: nextNodes }, moves }
}

export function tidyDrawDocument(document: DrawDocument): {
  document: DrawDocument
  moves: TidyNodeMove[]
  graphIds: string[]
} {
  const moves: TidyNodeMove[] = []
  const graphIds: string[] = []
  let changed = false
  const nextGraphs: Record<string, DrawGraphDef> = {}
  for (const [graphId, graph] of Object.entries(document.graphs ?? {})) {
    const result = tidyDrawGraph(graph)
    nextGraphs[graphId] = result.graph
    if (result.graph === graph) continue
    changed = true
    graphIds.push(graphId)
    for (const move of result.moves) {
      moves.push({ graphId, ...move })
    }
  }
  if (!changed) return { document, moves: [], graphIds: [] }
  return {
    document: { ...document, graphs: nextGraphs },
    moves,
    graphIds,
  }
}

/** Tidy every graph in a draw board; bumps revision only when positions move. */
export function tidyBoardLayout(board: DrawBoard): TidyBoardResult {
  const result = tidyDrawDocument(board)
  if (result.moves.length === 0) {
    return { board, changed: false, moved: 0, graphIds: [], moves: [] }
  }
  return {
    board: {
      ...board,
      ...result.document,
      id: board.id,
      createdAt: board.createdAt,
      updatedAt: new Date().toISOString(),
      revision: (Number.isFinite(board.revision) ? board.revision : 0) + 1,
    },
    changed: true,
    moved: result.moves.length,
    graphIds: result.graphIds,
    moves: result.moves,
  }
}
