import type { ForestState, RuntimeInfo, SessionRecord, TaskNode } from '../../shared/types'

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
