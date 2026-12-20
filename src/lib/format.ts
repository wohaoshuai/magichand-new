import type { TaskNode, TaskStatus } from '../../shared/types'

export const STATUS_LABEL: Record<TaskStatus, string> = {
  queued: 'Queued',
  running: 'Working',
  done: 'Done',
  error: 'Failed',
  cancelled: 'Stopped',
}

export function statusLabel(status: TaskStatus): string {
  return STATUS_LABEL[status] ?? status
}

export function statusDotClass(status: TaskStatus): string {
  if (status === 'running') return 'is-live'
  if (status === 'queued') return 'is-warn'
  if (status === 'error') return 'is-error'
  if (status === 'done') return 'is-done'
  return ''
}

export function todoSummary(node: TaskNode): string {
  if (!node.todos.length) return ''
  const complete = node.todos.filter((todo) => todo.status === 'completed').length
  return `${complete}/${node.todos.length}`
}

export interface TaskCounts {
  total: number
  running: number
  queued: number
  done: number
  error: number
  cancelled: number
}

export function countTasks(nodes: TaskNode[]): TaskCounts {
  const counts: TaskCounts = {
    total: nodes.length,
    running: 0,
    queued: 0,
    done: 0,
    error: 0,
    cancelled: 0,
  }
  for (const node of nodes) counts[node.status] += 1
  return counts
}

export type TaskPreviewTone = 'live' | 'queued' | 'result' | 'error' | 'stopped'

export interface TaskPreview {
  label: string
  text: string
  tone: TaskPreviewTone
}

/**
 * What the node is doing right now, or what it finished with. The forest map
 * uses this in both task cards and tree capsules, so a card never has to be
 * opened just to learn whether it is live and what came back.
 */
export function taskPreview(node: TaskNode): TaskPreview {
  if (node.status === 'running') {
    const last = node.activity.at(-1)
    const activity = last ? [last.name, last.detail].filter(Boolean).join(' · ') : ''
    return {
      label: 'LIVE',
      text: activity || 'DSH is working…',
      tone: 'live',
    }
  }
  if (node.status === 'queued') {
    return { label: 'QUEUE', text: 'Waiting for the next DSH turn', tone: 'queued' }
  }
  if (node.status === 'error') {
    return { label: 'ERROR', text: node.error || 'Task failed.', tone: 'error' }
  }
  if (node.status === 'cancelled') {
    return {
      label: 'STOPPED',
      text: node.result.trim() || 'Stopped before completion.',
      tone: 'stopped',
    }
  }
  return {
    label: 'RESULT',
    text: node.result.trim() || 'Done with no text result.',
    tone: 'result',
  }
}

export function latestTask(nodes: TaskNode[]): TaskNode | undefined {
  let latest: TaskNode | undefined
  for (const node of nodes) {
    if (!latest || Date.parse(node.createdAt) >= Date.parse(latest.createdAt)) latest = node
  }
  return latest
}

export function formatDuration(milliseconds: number | null): string {
  if (milliseconds === null) return '—'
  if (milliseconds < 1000) return `${Math.max(0, Math.round(milliseconds))}ms`
  if (milliseconds < 60_000) return `${(milliseconds / 1000).toFixed(1)}s`
  const minutes = Math.floor(milliseconds / 60_000)
  const seconds = Math.round((milliseconds % 60_000) / 1000)
  return `${minutes}m ${seconds}s`
}

export function formatRelative(iso: string): string {
  const timestamp = Date.parse(iso)
  if (Number.isNaN(timestamp)) return '—'
  const delta = Date.now() - timestamp
  if (delta < 45_000) return 'just now'
  if (delta < 3_600_000) return `${Math.round(delta / 60_000)}m ago`
  if (delta < 86_400_000) return `${Math.round(delta / 3_600_000)}h ago`
  return `${Math.round(delta / 86_400_000)}d ago`
}

export function shortId(value: string, head = 8, tail = 4): string {
  if (value.length <= head + tail + 1) return value
  return `${value.slice(0, head)}…${value.slice(-tail)}`
}

export function isActiveStatus(status: TaskStatus): boolean {
  return status === 'queued' || status === 'running'
}
