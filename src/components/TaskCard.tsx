import { useCallback, type CSSProperties, type PointerEvent, type FocusEvent } from 'react'
import type { TaskNode } from '../../shared/types'
import { useSpringValue } from '../hooks/useSpringValue'
import {
  SPRING_BLOOM,
  SPRING_GROW,
  SPRING_GROW_DOWN,
  SPRING_PUSH,
  SPRING_RETURN,
  bloomDelay,
  cardMass,
  type Vec2,
} from '../lib/motion'
import { statusLabel } from '../lib/format'
import { stripMarkdown } from '../../shared/title'
import { TaskArt } from './TaskArt'
import { TaskSummary } from './TaskSummary'

export interface RelaxTarget {
  dx: number
  dy: number
  grow: number
}

interface TaskCardProps {
  node: TaskNode
  index: number
  width: number
  height: number
  source: Vec2
  target: Vec2
  rank: number
  hovered: boolean
  anyHover: boolean
  relax: RelaxTarget
  onHover: (id: string) => void
  onLeave: (id: string, related: EventTarget | null) => void
  onOpen: (node: TaskNode, rect: DOMRect) => void
}

/**
 * One task plate. Bloom progress, hover growth and neighboring displacement
 * are three independent springs layered into one transform, exactly matching
 * the reference's separation of concerns.
 */
export function TaskCard({
  node,
  index,
  width,
  height,
  source,
  target,
  rank,
  hovered,
  anyHover,
  relax,
  onHover,
  onLeave,
  onOpen,
}: TaskCardProps) {
  const p = useSpringValue(1, SPRING_BLOOM, { from: 0, delay: bloomDelay(rank) })
  const grow = useSpringValue(relax.grow, hovered ? SPRING_GROW : SPRING_GROW_DOWN, { from: 1 })
  const mass = cardMass(width, height)
  const displacement = anyHover ? SPRING_PUSH : SPRING_RETURN
  const dx = useSpringValue(relax.dx, { ...displacement, mass }, { from: 0 })
  const dy = useSpringValue(relax.dy, { ...displacement, mass }, { from: 0 })

  const x = source.x + (target.x - source.x) * p
  const y = source.y + (target.y - source.y) * p
  const opacity = Math.min(1, 1.6 * p)
  const scale = (0.38 + 0.62 * p) * grow
  const artIndex = index
  const kind = node.kind ?? 'task'
  const headline = stripMarkdown(kind === 'artifact' ? node.artifact?.title || node.title : node.summary || node.title)
  const caption =
    kind === 'artifact' && node.artifact
      ? `${stripMarkdown(node.artifact.title)} · ${node.artifact.rows.length} rows × ${node.artifact.columns.length} columns`
      : stripMarkdown(node.prompt || node.title)

  const handleLeave = useCallback(
    (event: PointerEvent<HTMLButtonElement> | FocusEvent<HTMLButtonElement>) => {
      onLeave(node.id, event.relatedTarget)
    },
    [node.id, onLeave],
  )

  const style: CSSProperties = {
    left: x,
    top: y,
    width,
    height,
    opacity,
    zIndex: hovered ? 6 : 1,
    transform: `translate(-50%, -50%) translate3d(${dx}px, ${dy}px, 0) scale(${scale})`,
  }

  return (
    <div className="task-anchor" style={style} data-task-anchor={node.id}>
      <button
        type="button"
        className={`task-card node-kind-${kind} ${hovered ? 'is-hot' : ''} status-${node.status}`}
        aria-label={`${headline} — ${statusLabel(node.status)}. ${
          kind === 'artifact' ? 'Result table' : kind === 'note' ? 'Human note' : 'Task'
        }, open details.`}
        aria-busy={node.status === 'running'}
        data-task-id={node.id}
        data-node-kind={kind}
        onPointerEnter={() => onHover(node.id)}
        onPointerLeave={handleLeave}
        onFocus={() => onHover(node.id)}
        onBlur={handleLeave}
        onClick={(event) => {
          const plate = event.currentTarget.querySelector('.task-card__plate')
          if (plate) onOpen(node, plate.getBoundingClientRect())
        }}
      >
        <span className="task-card__plate">
          <TaskArt node={node} index={artIndex} variant="card" />
          <TaskSummary node={node} index={artIndex} />
        </span>
        <span className="task-caption">{caption}</span>
      </button>
    </div>
  )
}
