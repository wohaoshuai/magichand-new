import type { TaskNode } from '../../shared/types'
import { hasUnreadResult } from './read-state'

export const NODE_FILTER_STORAGE_KEY = 'magichand:node-filter'
export const NODE_FILTERS_BY_PROJECT_STORAGE_KEY = 'magichand:node-filters-by-project'
export const ROOT_FILTER_SCOPE = 'root'
export const LEGACY_FLOW_FILTER_STORAGE_KEY = 'magichand:flow-filter'
export const NODE_FILTER_OFF_VALUE = 'off'
export const NODE_FILTER_LEGACY_ACTIVE_NEW_VALUE = 'active-new'

export type NodeFilterStatus = 'active' | 'new' | 'done' | 'failed' | 'stopped'
export type NodeFilterKind = 'task' | 'note' | 'thought' | 'result'

export interface NodeFilterState {
  statuses: NodeFilterStatus[]
  kinds: NodeFilterKind[]
}

/** Saved filters keyed by project (tree session id), plus the root forest. */
export type NodeFilterByProject = Record<string, NodeFilterState>

export interface NodeFilterOption<T extends string> {
  id: T
  label: string
}

export const NODE_FILTER_STATUS_OPTIONS: Array<NodeFilterOption<NodeFilterStatus>> = [
  { id: 'active', label: 'Active' },
  { id: 'new', label: 'New' },
  { id: 'done', label: 'Done' },
  { id: 'failed', label: 'Failed' },
  { id: 'stopped', label: 'Stopped' },
]

export const NODE_FILTER_KIND_OPTIONS: Array<NodeFilterOption<NodeFilterKind>> = [
  { id: 'task', label: 'Tasks' },
  { id: 'note', label: 'Notes' },
  { id: 'thought', label: 'Thoughts' },
  { id: 'result', label: 'Results' },
]

export const EMPTY_NODE_FILTER: NodeFilterState = { statuses: [], kinds: [] }

/** Preset behind the one-click Active & new quick toggle. */
export const ACTIVE_NEW_QUICK_FILTER: NodeFilterState = {
  statuses: ['active', 'new'],
  kinds: [],
}

export interface NodeFilterCounts {
  statuses: Record<NodeFilterStatus, number>
  kinds: Record<NodeFilterKind, number>
}

export function isNodeFilterActive(filter: NodeFilterState): boolean {
  return filter.statuses.length > 0 || filter.kinds.length > 0
}

/** Number of selected rules, shown in the trigger badge. */
export function activeNodeFilterRuleCount(filter: NodeFilterState): number {
  return filter.statuses.length + filter.kinds.length
}

/**
 * True when the current filter is exactly the Active & new quick preset, so
 * the quick toggle reflects dropdown changes instead of drifting out of sync.
 */
export function isActiveNewQuickFilter(filter: NodeFilterState): boolean {
  return (
    filter.kinds.length === 0 &&
    filter.statuses.length === ACTIVE_NEW_QUICK_FILTER.statuses.length &&
    ACTIVE_NEW_QUICK_FILTER.statuses.every((status) => filter.statuses.includes(status))
  )
}

/** Flip between the Active & new preset and the unfiltered view. */
export function toggleActiveNewQuickFilter(filter: NodeFilterState): NodeFilterState {
  return isActiveNewQuickFilter(filter) ? EMPTY_NODE_FILTER : ACTIVE_NEW_QUICK_FILTER
}

export function nodeFilterKind(node: TaskNode): NodeFilterKind {
  if (node.kind === 'artifact') return 'result'
  if (node.kind === 'note') return 'note'
  if (node.kind === 'thought') return 'thought'
  return 'task'
}

export function nodeMatchesStatus(node: TaskNode, status: NodeFilterStatus): boolean {
  switch (status) {
    case 'active':
      return node.status === 'running' || node.status === 'queued'
    case 'new':
      return hasUnreadResult(node)
    case 'done':
      return node.status === 'done'
    case 'failed':
      return node.status === 'error'
    case 'stopped':
      return node.status === 'cancelled'
  }
}

/**
 * Status rules are OR-ed together, type rules are OR-ed together, and the two
 * groups combine with AND. An empty group means "no restriction".
 */
export function matchesNodeFilter(node: TaskNode, filter: NodeFilterState): boolean {
  if (
    filter.statuses.length > 0 &&
    !filter.statuses.some((status) => nodeMatchesStatus(node, status))
  ) {
    return false
  }
  if (filter.kinds.length > 0 && !filter.kinds.includes(nodeFilterKind(node))) {
    return false
  }
  return true
}

export function filterNodes<T extends TaskNode>(
  nodes: readonly T[],
  filter: NodeFilterState,
): T[] {
  if (!isNodeFilterActive(filter)) return [...nodes]
  return nodes.filter((node) => matchesNodeFilter(node, filter))
}

/**
 * Whether reading this node (clearing its NEW marker) removes it from the
 * current filtered Flow. A node that matches the filter before it is read but
 * not afterwards — for example a task under the New status — should drop out
 * on its own as soon as the read response lands.
 */
export function leavesFilterAfterRead(node: TaskNode, filter: NodeFilterState): boolean {
  if (!isNodeFilterActive(filter) || !matchesNodeFilter(node, filter)) return false
  if (!hasUnreadResult(node)) return false
  return !matchesNodeFilter({ ...node, resultReadAt: new Date().toISOString() }, filter)
}

export function countNodeFilters(nodes: readonly TaskNode[]): NodeFilterCounts {
  const statuses: Record<NodeFilterStatus, number> = {
    active: 0,
    new: 0,
    done: 0,
    failed: 0,
    stopped: 0,
  }
  const kinds: Record<NodeFilterKind, number> = {
    task: 0,
    note: 0,
    thought: 0,
    result: 0,
  }
  for (const node of nodes) {
    for (const option of NODE_FILTER_STATUS_OPTIONS) {
      if (nodeMatchesStatus(node, option.id)) statuses[option.id] += 1
    }
    kinds[nodeFilterKind(node)] += 1
  }
  return { statuses, kinds }
}

function orderedSelection<T extends string>(
  selected: ReadonlySet<string>,
  options: Array<NodeFilterOption<T>>,
): T[] {
  return options.map((option) => option.id).filter((id) => selected.has(id))
}

function toggleSelection<T extends string>(
  current: readonly T[],
  id: T,
  options: Array<NodeFilterOption<T>>,
): T[] {
  const next = new Set<string>(current)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return orderedSelection(next, options)
}

export function toggleNodeFilterStatus(
  filter: NodeFilterState,
  status: NodeFilterStatus,
): NodeFilterState {
  return {
    ...filter,
    statuses: toggleSelection(filter.statuses, status, NODE_FILTER_STATUS_OPTIONS),
  }
}

export function toggleNodeFilterKind(
  filter: NodeFilterState,
  kind: NodeFilterKind,
): NodeFilterState {
  return {
    ...filter,
    kinds: toggleSelection(filter.kinds, kind, NODE_FILTER_KIND_OPTIONS),
  }
}

function parseSelection<T extends string>(
  value: unknown,
  options: Array<NodeFilterOption<T>>,
): T[] {
  if (!Array.isArray(value)) return []
  const selected = new Set(
    value.filter((entry): entry is string => typeof entry === 'string'),
  )
  return orderedSelection(selected, options)
}

/**
 * Reads both the current JSON filter value and the legacy `active-new` / `off`
 * toggle value, so an existing saved Flow filter carries over on first load.
 */
export function parseNodeFilter(value: string | null): NodeFilterState {
  if (!value) return EMPTY_NODE_FILTER
  if (value === NODE_FILTER_OFF_VALUE) return EMPTY_NODE_FILTER
  if (value === NODE_FILTER_LEGACY_ACTIVE_NEW_VALUE) {
    return { statuses: ['active', 'new'], kinds: [] }
  }
  try {
    const parsed = JSON.parse(value) as unknown
    if (!parsed || typeof parsed !== 'object') return EMPTY_NODE_FILTER
    const record = parsed as Record<string, unknown>
    return {
      statuses: parseSelection(record.statuses, NODE_FILTER_STATUS_OPTIONS),
      kinds: parseSelection(record.kinds, NODE_FILTER_KIND_OPTIONS),
    }
  } catch {
    return EMPTY_NODE_FILTER
  }
}

export function serializeNodeFilter(filter: NodeFilterState): string {
  if (!isNodeFilterActive(filter)) return NODE_FILTER_OFF_VALUE
  return JSON.stringify({ statuses: filter.statuses, kinds: filter.kinds })
}

/** Prefer the new key, falling back to the legacy Flow filter value. */
export function readStoredNodeFilter(
  read: (key: string) => string | null,
): NodeFilterState {
  const current = read(NODE_FILTER_STORAGE_KEY)
  if (current !== null) return parseNodeFilter(current)
  return parseNodeFilter(read(LEGACY_FLOW_FILTER_STORAGE_KEY))
}

/** A project is a tree session; the forest index has its own root scope. */
export function nodeFilterScope(sessionId: string | null | undefined): string {
  return sessionId ? sessionId : ROOT_FILTER_SCOPE
}

export function nodeFilterForProject(
  filters: NodeFilterByProject,
  sessionId: string | null | undefined,
): NodeFilterState {
  return filters[nodeFilterScope(sessionId)] ?? EMPTY_NODE_FILTER
}

/** Return a new map with only the given project's filter changed. */
export function setNodeFilterForProject(
  filters: NodeFilterByProject,
  sessionId: string | null | undefined,
  filter: NodeFilterState,
): NodeFilterByProject {
  const scope = nodeFilterScope(sessionId)
  const next = { ...filters }
  if (isNodeFilterActive(filter)) {
    next[scope] = { statuses: [...filter.statuses], kinds: [...filter.kinds] }
  } else {
    delete next[scope]
  }
  return next
}

export function serializeNodeFiltersByProject(filters: NodeFilterByProject): string {
  const stored: Record<string, string> = {}
  for (const [scope, filter] of Object.entries(filters)) {
    if (!scope || !isNodeFilterActive(filter)) continue
    stored[scope] = serializeNodeFilter(filter)
  }
  return JSON.stringify(stored)
}

export function parseNodeFiltersByProject(value: string | null): NodeFilterByProject {
  if (!value) return {}
  try {
    const parsed = JSON.parse(value) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: NodeFilterByProject = {}
    for (const [scope, raw] of Object.entries(parsed as Record<string, unknown>)) {
      if (!scope || typeof raw !== 'string') continue
      const filter = parseNodeFilter(raw)
      if (isNodeFilterActive(filter)) result[scope] = filter
    }
    return result
  } catch {
    return {}
  }
}

/**
 * Reads the per-project filter map. On first load, an older single global
 * filter is moved onto the project that was last open instead of leaking onto
 * every project.
 */
export function readStoredNodeFiltersByProject(
  read: (key: string) => string | null,
  legacySessionId: string | null | undefined = null,
): NodeFilterByProject {
  const current = read(NODE_FILTERS_BY_PROJECT_STORAGE_KEY)
  if (current !== null) return parseNodeFiltersByProject(current)
  const legacy = readStoredNodeFilter(read)
  if (!isNodeFilterActive(legacy)) return {}
  return { [nodeFilterScope(legacySessionId)]: legacy }
}
