import type { TaskNode } from '../../shared/types'

/**
 * A node has an unread result only after the server explicitly marked a fresh
 * result as unread (`resultReadAt: null`). Older state has no `resultReadAt`
 * field at all, so previously seen history is not flooded with markers when
 * this feature is introduced.
 */
export function hasUnreadResult(node: TaskNode): boolean {
  if (node.resultReadAt !== null) return false
  const kind = node.kind ?? 'task'
  if (kind === 'thought') return false
  if (kind === 'artifact') return Boolean(node.artifact)
  if (node.status !== 'done') return false
  return Boolean(node.result.trim() || node.outcome?.trim())
}

export function countUnreadResults(nodes: TaskNode[]): number {
  let count = 0
  for (const node of nodes) {
    if (hasUnreadResult(node)) count += 1
  }
  return count
}

export interface UnreadScopeCounts {
  /** Unread results in the selected tree, or every node when no tree is selected. */
  scope: number
  /** Unread results in other trees outside the current scope. */
  other: number
  total: number
}

/**
 * Splits unread results by the same tree scope the Flow filter uses, so the
 * Activity summary can agree with the Filter's New count while still telling
 * the user when other trees hold additional new results.
 */
export function countUnreadByScope(
  nodes: readonly TaskNode[],
  selectedSessionId: string | null,
): UnreadScopeCounts {
  let scope = 0
  let other = 0
  for (const node of nodes) {
    if (!hasUnreadResult(node)) continue
    if (selectedSessionId === null || node.sessionId === selectedSessionId) scope += 1
    else other += 1
  }
  return { scope, other, total: scope + other }
}
