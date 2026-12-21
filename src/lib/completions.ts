import type { ForestState, SessionRecord, TaskNode, TaskStatus } from '../../shared/types'
import { stripMarkdown } from '../../shared/title'
import { statusLabel, taskPreview } from './format'

export const COMPLETIONS_STORAGE_KEY = 'magichand:seen-completions'
/**
 * Completions whose transient banner has already been shown. Kept separate
 * from the acknowledged “seen” list so reloading the page does not replay a
 * banner while the result remains unread in the Done inbox.
 */
export const COMPLETIONS_ALERTED_STORAGE_KEY = 'magichand:alerted-completions'
export const MAX_SEEN_COMPLETIONS = 500

export type CompletionStatus = Extract<TaskStatus, 'done' | 'error' | 'cancelled'>

export interface CompletionItem {
  /** Unique per run: a retried node gets a new completion timestamp and key. */
  key: string
  node: TaskNode
  sessionId: string
  sessionTitle: string
  status: CompletionStatus
  statusLabel: string
  finishedAt: number
  iso: string
  title: string
  detail: string
}

export interface CompletionAlert {
  id: string
  sessionId: string
  sessionTitle: string
  items: CompletionItem[]
}

const FINISHED_STATUSES: readonly TaskStatus[] = ['done', 'error', 'cancelled']

export function isFinishedStatus(status: TaskStatus): status is CompletionStatus {
  return FINISHED_STATUSES.includes(status)
}

/**
 * Free thoughts are local map notes, not agent work, so they never raise
 * completion notices. Everything else that reaches a terminal state counts,
 * including failures and interrupted runs.
 */
export function isCompletionNode(node: TaskNode): boolean {
  if (!isFinishedStatus(node.status)) return false
  return (node.kind ?? 'task') !== 'thought'
}

export function completionKey(node: TaskNode): string {
  return `${node.id}::${node.completedAt ?? node.updatedAt}`
}

const completionTitleCache = new WeakMap<TaskNode, string>()

export function completionTitle(node: TaskNode): string {
  const cached = completionTitleCache.get(node)
  if (cached !== undefined) return cached
  const title =
    stripMarkdown(node.artifact?.title || node.title || node.prompt || '') || 'Untitled node'
  completionTitleCache.set(node, title)
  return title
}

export function completionStatusLabel(node: TaskNode): string {
  if (node.status === 'cancelled' && node.finishReason === 'interrupted') return 'Interrupted'
  return statusLabel(node.status)
}

/**
 * Terminal nodes from every active (non-archived) tree, newest first.
 * Archived trees stay out of the completion inbox just like they stay out of
 * the forest, activity feed, and mindmap.
 */
export function listCompletions(state: ForestState): CompletionItem[] {
  const sessions = new Map<string, SessionRecord>()
  for (const session of state.sessions) {
    if (!session.archivedAt) sessions.set(session.id, session)
  }

  const items: CompletionItem[] = []
  for (const node of state.nodes) {
    if (!isFinishedStatus(node.status) || (node.kind ?? 'task') === 'thought') continue
    const session = sessions.get(node.sessionId)
    if (!session) continue
    const iso = node.completedAt ?? node.updatedAt
    const timestamp = Date.parse(iso)
    items.push({
      key: completionKey(node),
      node,
      sessionId: session.id,
      sessionTitle: session.title,
      status: node.status,
      statusLabel: completionStatusLabel(node),
      finishedAt: Number.isNaN(timestamp) ? 0 : timestamp,
      iso,
      title: completionTitle(node),
      detail: taskPreview(node).text,
    })
  }

  return items.sort(
    (left, right) => right.finishedAt - left.finishedAt || left.key.localeCompare(right.key),
  )
}

export function unseenCompletionItems(
  items: readonly CompletionItem[],
  seenKeys: ReadonlySet<string> | readonly string[],
): CompletionItem[] {
  const seen = seenKeys instanceof Set ? seenKeys : new Set(seenKeys)
  return items.filter((item) => !seen.has(item.key))
}

/**
 * Items that deserve a fresh banner: still unacknowledged, and never alerted
 * before. This lets a reload stay quiet for results the person already saw as
 * a banner, while a result that finished while the page was closed can still
 * announce itself once.
 */
export function completionAlertCandidates(
  items: readonly CompletionItem[],
  seenKeys: ReadonlySet<string> | readonly string[],
  alertedKeys: ReadonlySet<string> | readonly string[],
): CompletionItem[] {
  const seen = seenKeys instanceof Set ? seenKeys : new Set(seenKeys)
  const alerted = alertedKeys instanceof Set ? alertedKeys : new Set(alertedKeys)
  return items.filter((item) => !seen.has(item.key) && !alerted.has(item.key))
}

export function countUnseenCompletions(
  items: readonly CompletionItem[],
  seenKeys: ReadonlySet<string> | readonly string[],
): number {
  return unseenCompletionItems(items, seenKeys).length
}

/** Returns null when nothing usable was stored, so callers can seed a baseline. */
export function parseSeenCompletionKeys(raw: string | null): string[] | null {
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const result: string[] = []
    const seen = new Set<string>()
    for (const value of parsed) {
      if (typeof value !== 'string' || value.length === 0 || seen.has(value)) continue
      seen.add(value)
      result.push(value)
    }
    return result
  } catch {
    return null
  }
}

export function addSeenCompletionKeys(
  existing: Iterable<string>,
  added: Iterable<string>,
  limit = MAX_SEEN_COMPLETIONS,
): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const key of [...existing, ...added]) {
    if (typeof key !== 'string' || key.length === 0 || seen.has(key)) continue
    seen.add(key)
    result.push(key)
  }
  return result.length > limit ? result.slice(result.length - limit) : result
}

export function serializeSeenCompletionKeys(
  keys: Iterable<string>,
  limit = MAX_SEEN_COMPLETIONS,
): string {
  return JSON.stringify(addSeenCompletionKeys([], keys, limit))
}

export function completionCounts(items: readonly CompletionItem[]): Record<CompletionStatus, number> {
  const counts: Record<CompletionStatus, number> = { done: 0, error: 0, cancelled: 0 }
  for (const item of items) counts[item.status] += 1
  return counts
}

/**
 * Batch completions by tree so a task and the table it produced do not pop up
 * as two separate notices. Newest trees come first and the list is capped.
 */
export function buildCompletionAlerts(
  items: readonly CompletionItem[],
  idPrefix: string,
  limit = 3,
): CompletionAlert[] {
  const groups = new Map<string, CompletionItem[]>()
  for (const item of items) {
    const group = groups.get(item.sessionId)
    if (group) group.push(item)
    else groups.set(item.sessionId, [item])
  }
  const alerts: CompletionAlert[] = []
  for (const [sessionId, group] of groups) {
    const sorted = [...group].sort(
      (left, right) => right.finishedAt - left.finishedAt || left.key.localeCompare(right.key),
    )
    alerts.push({
      id: `${idPrefix}:${sessionId}`,
      sessionId,
      sessionTitle: sorted[0].sessionTitle,
      items: sorted,
    })
  }
  alerts.sort((left, right) => {
    const leftLatest = left.items[0]?.finishedAt ?? 0
    const rightLatest = right.items[0]?.finishedAt ?? 0
    return rightLatest - leftLatest || left.sessionId.localeCompare(right.sessionId)
  })
  return alerts.slice(0, Math.max(1, limit))
}
