import type { TaskNode } from '../../shared/types'
import { statusLabel, taskPreview, todoSummary } from '../lib/format'

interface TaskSummaryProps {
  node: TaskNode
  index: number
  className?: string
}

/**
 * The info layer shown on every visible task plate. It is intentionally
 * descendent of the task button: these spans are the same interaction target,
 * never separate controls inside the card.
 */
export function TaskSummary({ node, index, className }: TaskSummaryProps) {
  const preview = taskPreview(node)
  const ordinal = String(index + 1).padStart(2, '0')

  return (
    <span className={`task-summary${className ? ` ${className}` : ''}`}>
      <span className="task-summary__head">
        <span className="task-summary__ordinal">{ordinal}</span>
        <span className={`task-summary__status task-summary__status--${node.status}`}>
          <span className="task-summary__status-dot" aria-hidden="true" />
          <span>{statusLabel(node.status)}</span>
          {node.status === 'running' && node.todos.length > 0 && (
            <span className="task-summary__status-progress">{todoSummary(node)}</span>
          )}
        </span>
      </span>
      <span className="task-summary__prompt">{node.prompt || node.title}</span>
      <span className={`task-summary__foot task-summary__foot--${preview.tone}`}>
        <span className="task-summary__foot-label">{preview.label}</span>
        <span className="task-summary__foot-text">{preview.text}</span>
      </span>
    </span>
  )
}
