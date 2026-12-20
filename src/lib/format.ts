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

export function todoSummary(node: TaskNode): string {
  if (!node.todos.length) return ''
  const complete = node.todos.filter((todo) => todo.status === 'completed').length
  return `${complete}/${node.todos.length}`
}

export function taskCaption(node: TaskNode): string {
  if (node.status === 'running') {
    const summary = todoSummary(node)
    return summary ? `Working · ${summary}` : 'Working'
  }
  if (node.status === 'error') return `Failed · ${node.title}`
  if (node.status === 'queued') return `Queued · ${node.title}`
  return node.title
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
