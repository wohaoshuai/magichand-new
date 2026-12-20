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
import { cardTitle, statusLabel } from '../lib/format'
import { isHoverPointer } from '../lib/pointer'
import { hasUnreadResult } from '../lib/read-state'
import { PlusIcon } from './Icons'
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
  textScale: number
  source: Vec2
  target: Vec2
  rank: number
  hovered: boolean
  anyHover: boolean
  relax: RelaxTarget
  onHover: (id: string) => void
  onLeave: (id: string, related: EventTarget | null) => void
  onOpen: (node: TaskNode, rect: DOMRect) => void
  onAdd: (node: TaskNode) => void
  adding: boolean
  /** Marks the tree's current (latest) node with ◆ inside the card group. */
  current?: boolean
  /** Fold control (if any) rendered inside the card anchor so it zooms with the card. */
  fold?: {
    folded: boolean
    count: number
    onToggle: () => void
  }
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
  textScale,
  source,
  target,
  rank,
  hovered,
  anyHover,
  relax,
  onHover,
  onLeave,
  onOpen,
  onAdd,
  adding,
  current = false,
  fold,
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
  // Bloom and hover zoom share one proportional transform so hovering never
  // changes the card's layout box or reflows its contents. Keeping the anchor
  // off the compositor at rest lets the browser rasterise text at the settled
  // scale instead of stretching a cached texture.
  const scale = (0.38 + 0.62 * p) * grow
  const artIndex = index
  const kind = node.kind ?? 'task'
  const headline = cardTitle(node)
  const unread = hasUnreadResult(node)

  const handleLeave = useCallback(
    (event: PointerEvent<HTMLButtonElement> | FocusEvent<HTMLButtonElement>) => {
      onLeave(node.id, event.relatedTarget)
    },
    [node.id, onLeave],
  )

  const style = {
    left: x,
    top: y,
    width,
    height,
    opacity,
    zIndex: hovered ? 6 : 1,
    transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(${scale})`,
  } as CSSProperties

  return (
    <div
      className={`task-anchor ${adding ? 'is-adding' : ''}`}
      style={style}
      data-task-anchor={node.id}
      data-current-node={current ? 'true' : undefined}
    >
      <button
        type="button"
        className={`task-card node-kind-${kind} ${hovered ? 'is-hot' : ''} status-${node.status} ${
          unread ? 'has-unread-result' : ''
        }`}
        aria-label={`${headline} — ${statusLabel(node.status)}. ${
          kind === 'artifact'
            ? 'Result table'
            : kind === 'thought'
              ? 'Free thought'
              : kind === 'note'
                ? 'Human note'
                : 'Task'
        }${unread ? ', unread result' : ''}, open details.`}
        aria-busy={node.status === 'running'}
        data-task-id={node.id}
        data-node-kind={kind}
        data-unread-result={unread ? 'true' : undefined}
        onPointerEnter={(event) => {
          // Fingers and touching pens pan; hovering mouse/pen input grows.
          if (isHoverPointer(event)) onHover(node.id)
        }}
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
          <TaskSummary
            node={node}
            index={artIndex}
            width={width}
            height={height}
            scale={textScale}
            current={current}
          />
        </span>
        {unread && (
          <span className="unread-badge" title="Result not read yet" aria-hidden="true">
            <span className="unread-badge__dot" />
            New
          </span>
        )}
      </button>
      {fold && (
        <button
          type="button"
          className={`mindmap-fold task-card__fold ${fold.folded ? 'is-folded' : ''}`}
          aria-expanded={!fold.folded}
          aria-label={
            fold.folded
              ? `Unfold ${fold.count === 1 ? '1 descendant' : `${fold.count} descendants`}`
              : `Fold ${fold.count === 1 ? '1 descendant' : `${fold.count} descendants`}`
          }
          title={
            fold.folded
              ? `Show ${fold.count === 1 ? '1 descendant' : `${fold.count} descendants`}`
              : `Fold ${fold.count === 1 ? '1 descendant' : `${fold.count} descendants`}`
          }
          onPointerEnter={(event) => {
            if (isHoverPointer(event)) onHover(node.id)
          }}
          onPointerLeave={handleLeave}
          onFocus={() => onHover(node.id)}
          onBlur={handleLeave}
          onClick={(event) => {
            event.stopPropagation()
            fold.onToggle()
            // A pointer click leaves focus on the control, which would keep the
            // hover-only card buttons visible after the pointer moves away.
            if (event.detail > 0) event.currentTarget.blur()
          }}
        >
          {fold.folded ? `+${fold.count}` : '−'}
        </button>
      )}
      <button
        type="button"
        className="task-add"
        aria-label={`Add child node under ${headline}`}
        title="Add child node"
        onPointerEnter={(event) => {
          if (isHoverPointer(event)) onHover(node.id)
        }}
        onPointerLeave={handleLeave}
        onFocus={() => onHover(node.id)}
        onBlur={handleLeave}
        onClick={(event) => {
          event.stopPropagation()
          onAdd(node)
        }}
      >
        <PlusIcon size={13} />
      </button>
    </div>
  )
}
