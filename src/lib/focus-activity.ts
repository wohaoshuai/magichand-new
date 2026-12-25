import type { TaskActivity } from '../../shared/types'
import { activityLabel, describeActivity } from './activity'

export interface FocusActivityItem {
  id: string
  at: string
  action: string
  target?: string
  /** Why the agent took this step, from its reasoning or active plan item. */
  reason?: string
  /** Short preview of the tool result or error text. */
  output?: string
  /** True when the tool call reported an error. */
  failed?: boolean
  /** Human-readable label shown in Focus, e.g. "Running tests". */
  label: string
  /** How many consecutive identical steps this entry represents. */
  count: number
}

/**
 * Newest-first readable activity log for the Focus detail view. Raw tool
 * commands are translated into plain-language actions, and consecutive
 * identical steps collapse into one row with a repeat count.
 */
export function focusActivityLog(activity: TaskActivity[], limit = 8): FocusActivityItem[] {
  if (limit <= 0 || activity.length === 0) return []
  const items: FocusActivityItem[] = []
  let index = activity.length - 1
  let previousKey = ''
  let previousReason = ''
  while (index >= 0 && items.length < limit) {
    const entry = activity[index]
    const summary = describeActivity(entry)
    const key =
      summary.action === 'Thinking'
        ? `${summary.action}|${entry.reason ?? ''}`
        : `${summary.action}|${summary.target ?? ''}`
    const stepKey = (item: TaskActivity) => {
      const itemSummary = describeActivity(item)
      return itemSummary.action === 'Thinking'
        ? `${itemSummary.action}|${item.reason ?? ''}`
        : `${itemSummary.action}|${itemSummary.target ?? ''}`
    }
    let count = 1
    while (index - 1 >= 0) {
      const previous = activity[index - 1]
      if (stepKey(previous) !== key) break
      count += 1
      index -= 1
    }
    if (key !== previousKey) {
      // A reasoning excerpt is often shared by several tool calls in the same
      // step; show it once on the newest row instead of repeating a wall of text.
      const reason =
        entry.reason && entry.reason !== previousReason ? entry.reason : undefined
      items.push({
        id: entry.id,
        at: entry.at,
        action: summary.action,
        target: summary.target,
        ...(reason ? { reason } : {}),
        ...(entry.output ? { output: entry.output } : {}),
        ...(entry.failed ? { failed: true } : {}),
        label: activityLabel(summary),
        count,
      })
    }
    previousReason = entry.reason ?? ''
    previousKey = key
    index -= 1
  }
  return items
}
