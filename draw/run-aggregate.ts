/**
 * Aggregate descendant RUN states onto parent cards in /draw.
 *
 * Draw graphs form a hierarchy through `node.graph`: a workflow card opens a
 * child graph. Run records live per `graphId:nodeId`, so when a leaf inside a
 * hidden child graph creates a task or starts executing, the parent card would
 * otherwise show nothing. This module folds every child / grandchild run into
 * a compact aggregate status on each ancestor card, so the nearest visible
 * parent level always advertises that something was added or changed.
 */

import type { DrawBoard } from './boards'
import type { DrawNodeRun } from './node-runs'

export type RunAggregateStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

export interface RunAggregate {
  /** All descendant runs represented by this aggregate. */
  total: number
  queued: number
  running: number
  done: number
  error: number
  cancelled: number
  /** queued + running */
  active: number
  status: RunAggregateStatus
  /** Compact chip label, e.g. `RUN 1`, `RUN 2/3`, `DONE 2`. */
  label: string
  /** Tooltip / aria summary with per-status counts. */
  summary: string
  todosDone: number
  todosTotal: number
  /** Latest descendant run update timestamp. */
  updatedAt: string
}

export type RunAggregatesByGraph = Record<string, Record<string, RunAggregate>>

export const RUN_AGGREGATE_STATUS_LABELS: Record<RunAggregateStatus, string> = {
  queued: '排队中',
  running: '运行中',
  done: '已完成',
  error: '运行失败',
  cancelled: '已停止',
}

const STATUS_TOKEN: Record<RunAggregateStatus, string> = {
  queued: 'WAIT',
  running: 'RUN',
  done: 'DONE',
  error: 'ERR',
  cancelled: 'STOP',
}

interface RunTotals {
  total: number
  queued: number
  running: number
  done: number
  error: number
  cancelled: number
  todosDone: number
  todosTotal: number
  updatedAt: string
}

function emptyTotals(): RunTotals {
  return {
    total: 0,
    queued: 0,
    running: 0,
    done: 0,
    error: 0,
    cancelled: 0,
    todosDone: 0,
    todosTotal: 0,
    updatedAt: '',
  }
}

function addRun(totals: RunTotals, run: DrawNodeRun): void {
  totals.total += 1
  switch (run.status) {
    case 'queued':
      totals.queued += 1
      break
    case 'running':
      totals.running += 1
      break
    case 'done':
      totals.done += 1
      break
    case 'error':
      totals.error += 1
      break
    case 'cancelled':
      totals.cancelled += 1
      break
    default:
      break
  }
  totals.todosDone += Math.max(0, Number(run.todosDone) || 0)
  totals.todosTotal += Math.max(0, Number(run.todosTotal) || 0)
  if (run.updatedAt && run.updatedAt > totals.updatedAt) totals.updatedAt = run.updatedAt
}

function aggregateStatus(totals: RunTotals): RunAggregateStatus | null {
  if (totals.running > 0) return 'running'
  if (totals.queued > 0) return 'queued'
  if (totals.error > 0) return 'error'
  if (totals.done > 0) return 'done'
  if (totals.cancelled > 0) return 'cancelled'
  return null
}

function buildAggregate(totals: RunTotals): RunAggregate | null {
  const status = aggregateStatus(totals)
  if (!status) return null
  const active = totals.queued + totals.running
  const headline =
    status === 'running' || status === 'queued'
      ? active
      : status === 'error'
        ? totals.error
        : status === 'done'
          ? totals.done
          : totals.cancelled
  const base = `${STATUS_TOKEN[status]} ${headline}`
  const label = totals.total > 1 && headline !== totals.total ? `${base}/${totals.total}` : base
  const parts: string[] = []
  if (totals.running > 0) parts.push(`${RUN_AGGREGATE_STATUS_LABELS.running} ${totals.running}`)
  if (totals.queued > 0) parts.push(`${RUN_AGGREGATE_STATUS_LABELS.queued} ${totals.queued}`)
  if (totals.done > 0) parts.push(`${RUN_AGGREGATE_STATUS_LABELS.done} ${totals.done}`)
  if (totals.error > 0) parts.push(`${RUN_AGGREGATE_STATUS_LABELS.error} ${totals.error}`)
  if (totals.cancelled > 0) parts.push(`${RUN_AGGREGATE_STATUS_LABELS.cancelled} ${totals.cancelled}`)
  return {
    total: totals.total,
    queued: totals.queued,
    running: totals.running,
    done: totals.done,
    error: totals.error,
    cancelled: totals.cancelled,
    active,
    status,
    label,
    summary: `子任务：${parts.join(' · ')}`,
    todosDone: totals.todosDone,
    todosTotal: totals.todosTotal,
    updatedAt: totals.updatedAt,
  }
}

/**
 * Compute aggregate child-run status for every card whose `node.graph` points
 * at a child graph containing runs (recursively). Runs for deleted cards are
 * ignored, and graph-reference cycles are handled safely.
 */
export function aggregateChildRuns(
  board: Pick<DrawBoard, 'graphs'>,
  runsByGraph: Record<string, Record<string, DrawNodeRun>>,
): RunAggregatesByGraph {
  const graphIds = new Set(Object.keys(board.graphs ?? {}))
  const runsByKey = new Map<string, DrawNodeRun>()
  const directKeys = new Map<string, Set<string>>()

  for (const graphId of graphIds) {
    const graph = board.graphs[graphId]
    const nodeIds = new Set(graph.nodes.map((node) => node.id))
    const keys = new Set<string>()
    for (const [nodeId, run] of Object.entries(runsByGraph[graphId] ?? {})) {
      if (!run || !nodeIds.has(nodeId)) continue
      const key = `${graphId}:${nodeId}`
      keys.add(key)
      runsByKey.set(key, run)
    }
    directKeys.set(graphId, keys)
  }

  // Union of all run keys in a graph's subtree (children via node.graph).
  const subtreeMemo = new Map<string, Set<string>>()
  const active = new Set<string>()
  const subtreeKeys = (graphId: string): Set<string> => {
    const cached = subtreeMemo.get(graphId)
    if (cached) return cached
    if (active.has(graphId)) return new Set()
    active.add(graphId)
    const keys = new Set(directKeys.get(graphId) ?? [])
    const graph = board.graphs[graphId]
    if (graph) {
      const seenChildren = new Set<string>()
      for (const node of graph.nodes) {
        const child = node.graph
        if (!child || child === graphId || !graphIds.has(child) || seenChildren.has(child)) continue
        seenChildren.add(child)
        for (const key of subtreeKeys(child)) keys.add(key)
      }
    }
    active.delete(graphId)
    subtreeMemo.set(graphId, keys)
    return keys
  }

  const result: RunAggregatesByGraph = {}
  for (const graphId of graphIds) {
    const graph = board.graphs[graphId]
    for (const node of graph.nodes) {
      const child = node.graph
      if (!child || child === graphId || !graphIds.has(child)) continue
      const keys = subtreeKeys(child)
      if (keys.size === 0) continue
      const totals = emptyTotals()
      for (const key of keys) {
        const run = runsByKey.get(key)
        if (run) addRun(totals, run)
      }
      const aggregate = buildAggregate(totals)
      if (!aggregate) continue
      const graphAggregates = (result[graphId] ??= {})
      graphAggregates[node.id] = aggregate
    }
  }
  return result
}
