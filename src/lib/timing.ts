import type { TaskNode } from '../../shared/types'

function toMs(iso: string | null | undefined): number | null {
  if (!iso) return null
  const value = Date.parse(iso)
  return Number.isNaN(value) ? null : value
}

/** Start of the active run, or null when the node is not working right now. */
export function workingStartedAt(node: TaskNode): number | null {
  if (node.status !== 'running') return null
  return toMs(node.startedAt) ?? toMs(node.createdAt)
}

/** Elapsed working time for a running node; null for nodes that are not running. */
export function workingElapsedMs(node: TaskNode, now = Date.now()): number | null {
  const started = workingStartedAt(node)
  if (started === null) return null
  return Math.max(0, now - started)
}

/**
 * Timestamp of the latest sign of life from the agent while a node works:
 * explicit response markers first, then the newest activity entry, then the
 * run start / store update as a fallback for state persisted before the field.
 */
export function latestResponseMs(node: TaskNode): number | null {
  const explicit = toMs(node.lastResponseAt)
  if (explicit !== null) return explicit
  for (let index = node.activity.length - 1; index >= 0; index -= 1) {
    const at = toMs(node.activity[index].at)
    if (at !== null) return at
  }
  return toMs(node.startedAt) ?? toMs(node.updatedAt) ?? toMs(node.createdAt)
}

/** How long since the agent last responded/acted; null when no timestamp exists. */
export function latestResponseAgeMs(node: TaskNode, now = Date.now()): number | null {
  const at = latestResponseMs(node)
  if (at === null) return null
  return Math.max(0, now - at)
}

/** Compact stopwatch text: `7s`, `2m 14s`, `1h 02m`. */
export function formatWorkingTime(milliseconds: number | null): string {
  if (milliseconds === null) return '—'
  const total = Math.max(0, Math.floor(milliseconds / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`
  return `${seconds}s`
}

/** Relative age of the latest response: `just now`, `8s ago`, `3m ago`, `2h ago`. */
export function formatResponseAge(milliseconds: number | null): string {
  if (milliseconds === null) return '—'
  const total = Math.max(0, Math.floor(milliseconds / 1000))
  if (total < 3) return 'just now'
  if (total < 60) return `${total}s ago`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

/** Local wall-clock time for tooltips, e.g. `14:32:05`. */
export function formatClockTime(milliseconds: number | null): string {
  if (milliseconds === null) return '—'
  const date = new Date(milliseconds)
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

/** When a finished node completed, falling back to its last update for old state. */
export function completionMs(node: TaskNode): number | null {
  return toMs(node.completedAt) ?? toMs(node.updatedAt)
}

/** How long since a node completed; null when no completion timestamp exists. */
export function completionAgeMs(node: TaskNode, now = Date.now()): number | null {
  const completed = completionMs(node)
  if (completed === null) return null
  return Math.max(0, now - completed)
}

/**
 * Duration of a finished run: the stored duration when present, otherwise the
 * span from the run start (or creation) to completion.
 */
export function completedDurationMs(node: TaskNode): number | null {
  if (node.durationMs !== null && Number.isFinite(node.durationMs)) {
    return Math.max(0, node.durationMs)
  }
  const end = completionMs(node)
  const start = toMs(node.startedAt) ?? toMs(node.createdAt)
  if (end === null || start === null) return null
  return Math.max(0, end - start)
}

function formatDateTime(milliseconds: number): string {
  const date = new Date(milliseconds)
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => (index === 0 ? String(part) : String(part).padStart(2, '0')))
    .join('-')
  return `${day} ${formatClockTime(milliseconds)}`
}

/** Tooltip / accessible summary combining completion time and duration. */
export function completionTitle(node: TaskNode, now = Date.now()): string {
  const completed = completionMs(node)
  const parts: string[] = []
  if (completed !== null) {
    parts.push(
      `Completed ${formatDateTime(completed)} (${formatResponseAge(completionAgeMs(node, now))})`,
    )
  }
  const duration = completedDurationMs(node)
  if (duration !== null) parts.push(`Duration ${formatWorkingTime(duration)}`)
  return parts.join(' · ')
}

/** Tooltip / accessible summary combining working start and latest response. */
export function timingTitle(node: TaskNode, now = Date.now()): string {
  const started = workingStartedAt(node) ?? toMs(node.startedAt)
  const response = latestResponseMs(node)
  const parts: string[] = []
  if (started !== null) parts.push(`Working since ${formatClockTime(started)}`)
  if (response !== null) {
    parts.push(
      `Last response ${formatClockTime(response)} (${formatResponseAge(latestResponseAgeMs(node, now))})`,
    )
  }
  return parts.join(' · ')
}
