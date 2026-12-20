import type { TaskNode } from '../../shared/types'
import { statusLabel, taskPreview, todoSummary } from '../lib/format'
import { stripMarkdown } from '../../shared/title'
import { ArtifactTable } from './ArtifactTable'

interface TaskSummaryProps {
  node: TaskNode
  index: number
  className?: string
}

/**
 * The info layer shown on every visible map node. It is intentionally
 * descendant of the task button: these spans are the same interaction target,
 * never separate controls inside the card.
 */
export function TaskSummary({ node, index, className }: TaskSummaryProps) {
  const kind = node.kind ?? 'task'
  const ordinal = String(index + 1).padStart(2, '0')
  const composed = `task-summary task-summary--${kind}${className ? ` ${className}` : ''}`
  const artifact = kind === 'artifact' ? node.artifact : undefined

  if (artifact) {
    return (
      <span className={composed}>
        <span className="task-summary__head">
          <span className="task-summary__ordinal">{ordinal}</span>
          <span className="task-summary__status task-summary__status--artifact">
            <span className="task-summary__status-dot" aria-hidden="true" />
            <span>Table</span>
          </span>
        </span>
        <span className="task-summary__artifact-title">{stripMarkdown(artifact.title)}</span>
        <ArtifactTable artifact={artifact} compact />
      </span>
    )
  }

  const preview = taskPreview(node)
  const badge =
    kind === 'note' && node.status === 'done' ? 'Note' : statusLabel(node.status)

  return (
    <span className={composed}>
      <span className="task-summary__head">
        <span className="task-summary__ordinal">
          {kind === 'note' && <span aria-hidden="true">✎ </span>}
          {ordinal}
        </span>
        <span className={`task-summary__status task-summary__status--${node.status}`}>
          <span className="task-summary__status-dot" aria-hidden="true" />
          <span>{badge}</span>
          {node.status === 'running' && node.todos.length > 0 && (
            <span className="task-summary__status-progress">{todoSummary(node)}</span>
          )}
        </span>
      </span>
      <span className="task-summary__prompt">{stripMarkdown(node.summary || node.title)}</span>
      <span className={`task-summary__foot task-summary__foot--${preview.tone}`}>
        <span className="task-summary__foot-label">{preview.label}</span>
        <span className="task-summary__foot-text">{preview.text}</span>
      </span>
    </span>
  )
}
