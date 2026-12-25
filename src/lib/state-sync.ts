import type {
  ForestState,
  ForestStateDelta,
  RuntimeInfo,
  SessionRecord,
  TaskNode,
} from '../../shared/types'

/**
 * Structural equality for JSON-shaped state snapshots. SSE and POST responses
 * parse a fresh copy of the whole forest on every update; comparing values lets
 * us keep the previous object references for everything that did not change.
 */
export function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (
    typeof left !== 'object' ||
    left === null ||
    typeof right !== 'object' ||
    right === null
  ) {
    return false
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false
    if (left.length !== right.length) return false
    for (let index = 0; index < left.length; index += 1) {
      if (!deepEqual(left[index], right[index])) return false
    }
    return true
  }
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  const leftKeys = Object.keys(leftRecord)
  const rightKeys = Object.keys(rightRecord)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(rightRecord, key)) return false
    if (!deepEqual(leftRecord[key], rightRecord[key])) return false
  }
  return true
}

function reconcileList<T extends { id: string }>(
  previous: readonly T[],
  next: readonly T[],
): T[] {
  if (previous === next) return previous as T[]
  const previousById = new Map(previous.map((item) => [item.id, item]))
  let identical = previous.length === next.length
  const result = next.map((item, index) => {
    const old = previousById.get(item.id)
    if (old && deepEqual(old, item)) {
      if (identical && previous[index] !== old) identical = false
      return old
    }
    identical = false
    return item
  })
  return identical ? (previous as T[]) : result
}

/**
 * Reconcile a full ForestState snapshot with the previous state.
 *
 * Unchanged session/node objects and their containing arrays keep their
 * identity, so memoized cards, layout calculations and tree grouping skip work
 * for the rest of a large forest when only one node changes.
 */
export function reconcileForestState(
  previous: ForestState | null,
  next: ForestState,
): ForestState {
  if (!previous) return next
  const sessions = reconcileList<SessionRecord>(previous.sessions, next.sessions)
  const nodes = reconcileList<TaskNode>(previous.nodes, next.nodes)
  const runtime: RuntimeInfo = deepEqual(previous.runtime, next.runtime)
    ? previous.runtime
    : next.runtime
  if (
    sessions === previous.sessions &&
    nodes === previous.nodes &&
    runtime === previous.runtime &&
    next.revision === previous.revision
  ) {
    return previous
  }
  return {
    sessions,
    nodes,
    runtime,
    revision: next.revision,
  }
}

/**
 * Apply an incremental SSE update without parsing or deep-comparing the whole
 * forest. Changed nodes replace their previous version; untouched nodes and
 * their array order keep their identity. Client-only optimistic nodes that the
 * server has not confirmed yet are preserved at the end.
 */
export function applyForestDelta(previous: ForestState, delta: ForestStateDelta): ForestState {
  const sessions = delta.sessions
    ? reconcileList<SessionRecord>(previous.sessions, delta.sessions)
    : previous.sessions
  const changedById = new Map((delta.nodes ?? []).map((node) => [node.id, node]))
  const removed = new Set(delta.removedNodeIds ?? [])
  const previousById = new Map(previous.nodes.map((node) => [node.id, node]))
  const order = delta.nodeOrder ?? previous.nodes.map((node) => node.id)
  const nodes: TaskNode[] = []
  const included = new Set<string>()
  for (const id of order) {
    if (removed.has(id)) continue
    const node = changedById.get(id) ?? previousById.get(id)
    if (!node) continue
    nodes.push(node)
    included.add(id)
  }
  for (const node of changedById.values()) {
    if (removed.has(node.id) || included.has(node.id)) continue
    nodes.push(node)
    included.add(node.id)
  }
  for (const node of previous.nodes) {
    if (!node.optimistic || removed.has(node.id) || included.has(node.id)) continue
    nodes.push(node)
    included.add(node.id)
  }
  const nodesChanged =
    nodes.length !== previous.nodes.length ||
    nodes.some((node, index) => node !== previous.nodes[index])
  const runtime: RuntimeInfo = deepEqual(previous.runtime, delta.runtime)
    ? previous.runtime
    : delta.runtime
  const revision = Math.max(previous.revision, delta.revision)
  if (
    !nodesChanged &&
    sessions === previous.sessions &&
    runtime === previous.runtime &&
    revision === previous.revision
  ) {
    return previous
  }
  return {
    sessions,
    nodes: nodesChanged ? nodes : previous.nodes,
    runtime,
    revision,
  }
}
