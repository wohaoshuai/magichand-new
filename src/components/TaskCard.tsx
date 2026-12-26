import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type PointerEvent,
} from 'react'
import type { TaskNode } from '../../shared/types'
import { useBloomEntrance } from '../hooks/useBloomEntrance'
import { useNearViewport } from '../hooks/useNearViewport'
import {
  SPRING_GROW,
  SPRING_GROW_DOWN,
  prefersReducedMotion,
  springAt,
  springSettled,
  type Vec2,
} from '../lib/motion'
import { cardTitle, statusLabel } from '../lib/format'
import { linkArtifactOf } from '../lib/artifacts'
import { isHoverPointer } from '../lib/pointer'
import { isPerformanceMode } from '../lib/performance-mode'
import { hasUnreadResult } from '../lib/read-state'
import { PlusIcon, SubtreeIcon } from './Icons'
import { TaskArt } from './TaskArt'
import { TaskSummary } from './TaskSummary'
import { taskCostText } from './TaskCost'
import '../task-card-bloom.css'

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
  onInspect?: (node: TaskNode, rect: DOMRect) => void
  onFocusSubtree?: (node: TaskNode) => void
  onAdd: (node: TaskNode) => void
  /** True when this card is the root of the active subtree focus view. */
  subtreeRoot?: boolean
  adding: boolean
  /** Marks the tree's current (latest) node with ◆ inside the card group. */
  current?: boolean
  /** True for nodes added after the initial tree: paint settled so they never flash blank. */
  quickEnter?: boolean
  /** True when a direct locate opens the tree: show the card at rest, never blank. */
  skipEntrance?: boolean
  deferSummary?: boolean
  /** Re-observes viewport visibility when filter/focus layout compaction moves cards. */
  summaryRefreshKey?: string | number
  /** Center the anchor on its target point (Perspective layer); Bloom nodes
   *  pass false because the wrapper box already places the card. */
  centered?: boolean
  /** Fold control (if any) rendered inside the card anchor so it zooms with the card. */
  fold?: {
    folded: boolean
    count: number
    /** Printed-note groups keep their collapse toggle visible while expanded. */
    pinned?: boolean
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
  onInspect,
  onFocusSubtree,
  onAdd,
  subtreeRoot = false,
  adding,
  current = false,
  quickEnter = false,
  skipEntrance = false,
  centered = true,
  deferSummary = false,
  summaryRefreshKey,
  fold,
}: TaskCardProps) {
  const anchorRef = useRef<HTMLDivElement>(null)
  const near = useNearViewport(anchorRef, deferSummary, summaryRefreshKey)
  const bloomRef = useRef<HTMLDivElement>(null)
  // Bloom progress is written straight to the inner wrapper by the hook; React
  // only re-renders this card for hover growth, not on every entrance frame.
  useBloomEntrance(bloomRef, source, target, rank, { quickEnter, skipEntrance })
  // Hover growth is a transform-only spring written directly to the anchor.
  // Keeping it out of React state avoids re-rendering the whole card subtree
  // on every animation frame when a large tree is hovered.
  // Only working cards keep a live overlay; stop its animation when the card
  // is outside the viewport (for example in a long 300+ node tree).
  useEffect(() => {
    const element = anchorRef.current
    if (!element) return
    if (node.status !== 'running') {
      delete element.dataset.liveVisible
      return
    }
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          element.dataset.liveVisible = entry.isIntersecting ? '1' : '0'
        }
      },
      { rootMargin: '120px' },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      delete element.dataset.liveVisible
    }
  }, [node.status])

  const growState = useRef({ value: 1, velocity: 0, initialised: false })
  useLayoutEffect(() => {
    const element = anchorRef.current
    if (!element) return
    const to = relax.grow
    const live = growState.current
    const setGrow = (value: number) => {
      element.style.transform = centered
        ? `translate(-50%, -50%) scale(${value})`
        : `scale(${value})`
    }
    const isPanning = () => element.closest('.node-archive.is-panning') !== null
    if (!live.initialised) {
      live.initialised = true
      if (!hovered && Math.abs(to - 1) < 0.0001) {
        live.value = 1
        live.velocity = 0
        return
      }
    }
    if (prefersReducedMotion() || isPanning()) {
      live.value = to
      live.velocity = 0
      setGrow(to)
      return
    }
    const from = live.value
    const velocity = live.velocity
    if (Math.abs(from - to) < 0.0001 && Math.abs(velocity) < 0.001) {
      live.value = to
      live.velocity = 0
      setGrow(to)
      return
    }
    const config = hovered ? SPRING_GROW : SPRING_GROW_DOWN
    const startedAt = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      // A drag/wheel pan must freeze hover motion immediately instead of
      // continuing an invisible rAF spring beneath the moving state.
      if (isPerformanceMode()) {
        live.value = 1
        live.velocity = 0
        setGrow(1)
        return
      }
      if (isPanning()) {
        live.value = to
        live.velocity = 0
        setGrow(to)
        return
      }
      const seconds = (now - startedAt) / 1000
      const sample = springAt(config, from, to, velocity, seconds)
      live.value = sample.value
      live.velocity = sample.velocity
      setGrow(sample.value)
      if (springSettled(config, from, to, velocity, seconds)) {
        live.value = to
        live.velocity = 0
        setGrow(to)
        return
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [centered, hovered, relax.grow])
  const artIndex = index
  const kind = node.kind ?? 'task'
  const headline = cardTitle(node)
  const cost = taskCostText(node, true)
  const unread = hasUnreadResult(node)
  const linkArtifact = linkArtifactOf(node)

  const handleLeave = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      // Keep the hover only while the pointer stays on this control. Moving to
      // another card (including when a camera pan slides a new card under a
      // stationary cursor) must clear the old hover so no stale magnify/push
      // state survives after a keyboard focus transition.
      const related = event.relatedTarget
      const stillInControl =
        related instanceof Node && event.currentTarget.contains(related)
      onLeave(node.id, stillInControl ? related : null)
    },
    [node.id, onLeave],
  )

  const handleHoverMove = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      // Drive hover from pointer movement rather than pointerenter: keyboard
      // navigation pans the canvas under a stationary cursor, which fires
      // synthetic over/out events on every card that slides past. Those must
      // not start hover zoom / neighbor springs during the selection
      // transition. Real mouse/pen hover always emits pointermove first.
      if (!isPerformanceMode() && isHoverPointer(event)) onHover(node.id)
    },
    [node.id, onHover],
  )

  // Neighbor displacement uses the independent CSS `translate` property so
  // dozens of cards can glide away/together on the compositor without each
  // running a React spring state update on every frame.
  const style = {
    left: target.x,
    top: target.y,
    width,
    height,
    zIndex: hovered ? 6 : 1,
    translate: `${relax.dx}px ${relax.dy}px`,
    transition: `translate ${anyHover ? 460 : 560}ms cubic-bezier(0.22, 1, 0.36, 1)`,
  } as CSSProperties

  return (
    <div
      ref={anchorRef}
      className={`task-anchor${centered ? '' : ' is-uncentered'} ${adding ? 'is-adding' : ''}`}
      style={style}
      data-task-anchor={node.id}
      data-current-node={current ? 'true' : undefined}
    >
      <div ref={bloomRef} className="task-bloom">
      <button
        type="button"
        className={`task-card node-kind-${kind} node-author-${node.author ?? 'human'} ${
          hovered ? 'is-hot' : ''
        } status-${node.status} ${unread ? 'has-unread-result' : ''}`}
        aria-label={`${headline} — ${statusLabel(node.status)}. ${
          kind === 'artifact'
            ? linkArtifact
              ? 'Result link, opens directly'
              : 'Result table'
            : kind === 'thought'
              ? node.author === 'agent'
                ? 'Bot-generated thought'
                : 'Free thought'
              : kind === 'note'
                ? node.author === 'agent'
                  ? 'Bot-printed note'
                  : 'Human note'
                : 'Task'
        }${node.execBadge ? `, ${node.execBadge.label} model` : ''}${cost ? `, estimated cost ${cost}` : ''}${unread ? ', unread result' : ''}, ${
          linkArtifact ? 'open link' : 'open details'
        }.`}
        aria-busy={node.status === 'running'}
        data-task-id={node.id}
        data-node-kind={kind}
        data-node-author={node.author ?? 'human'}
        data-artifact-kind={linkArtifact ? 'link' : undefined}
        data-unread-result={unread ? 'true' : undefined}
        onPointerMove={handleHoverMove}
        onPointerLeave={handleLeave}
        // Keyboard selection focus must not drive the pointer-hover springs:
        // moving focus between cards would otherwise re-render working cards
        // and start zoom/push animations. Focus chrome is handled in CSS.
        onClick={(event) => {
          const plate = event.currentTarget.querySelector('.task-card__plate')
          if (plate) onOpen(node, plate.getBoundingClientRect())
        }}
      >
        <span className="task-card__plate">
          <TaskArt node={node} index={artIndex} variant="card" />
          {(near || hovered || adding) && (
            <TaskSummary
              node={node}
              index={artIndex}
              width={width}
              height={height}
              scale={textScale}
              current={current}
            />
          )}
        </span>
        {node.status === 'running' && (
          <span className="task-live" aria-hidden="true">
            <span className="task-live__scan" />
            <span className="task-live__progress" />
          </span>
        )}
        {unread && (
          <span className="unread-badge" title="Result not read yet" aria-hidden="true">
            <span className="unread-badge__dot" />
            New
          </span>
        )}
      </button>
      {linkArtifact && onInspect && (
        <button
          type="button"
          className="task-inspect"
          aria-label={`Open details for link node ${headline}`}
          title="Node details"
          onPointerMove={handleHoverMove}
          onPointerLeave={handleLeave}
          onClick={(event) => {
            event.stopPropagation()
            const plate = event.currentTarget
              .closest('.task-anchor')
              ?.querySelector<HTMLElement>('.task-card__plate')
            onInspect(node, plate?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect())
          }}
        >
          ⋯
        </button>
      )}
      {onFocusSubtree && (
        <button
          type="button"
          className={`task-focus${subtreeRoot ? ' is-active' : ''}`}
          aria-label={
            subtreeRoot
              ? `Exit subtree focus for ${headline}`
              : `Focus subtree rooted at ${headline}`
          }
          aria-pressed={subtreeRoot}
          title={subtreeRoot ? 'Exit subtree focus' : 'Focus subtree'}
          onPointerMove={handleHoverMove}
          onPointerLeave={handleLeave}
          onClick={(event) => {
            event.stopPropagation()
            onFocusSubtree(node)
            if (event.detail > 0) event.currentTarget.blur()
          }}
        >
          <SubtreeIcon size={13} />
        </button>
      )}
      {fold && (
        <button
          type="button"
          className={`mindmap-fold task-card__fold ${fold.folded ? 'is-folded' : ''}${
            fold.pinned ? ' is-pinned' : ''
          }`}
          aria-expanded={!fold.folded}
          aria-label={
            fold.pinned
              ? fold.folded
                ? `Expand ${fold.count} grouped note${fold.count === 1 ? '' : 's'}`
                : `Collapse ${fold.count} grouped note${fold.count === 1 ? '' : 's'}`
              : fold.folded
                ? `Unfold ${fold.count === 1 ? '1 descendant' : `${fold.count} descendants`}`
                : `Fold ${fold.count === 1 ? '1 descendant' : `${fold.count} descendants`}`
          }
          title={
            fold.pinned
              ? fold.folded
                ? `Expand ${fold.count} grouped note${fold.count === 1 ? '' : 's'}`
                : `Collapse ${fold.count} grouped note${fold.count === 1 ? '' : 's'}`
              : fold.folded
                ? `Show ${fold.count === 1 ? '1 descendant' : `${fold.count} descendants`}`
                : `Fold ${fold.count === 1 ? '1 descendant' : `${fold.count} descendants`}`
          }
          onPointerMove={handleHoverMove}
          onPointerLeave={handleLeave}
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
        onPointerMove={handleHoverMove}
        onPointerLeave={handleLeave}
        onClick={(event) => {
          event.stopPropagation()
          onAdd(node)
        }}
      >
        <PlusIcon size={13} />
      </button>
      </div>
    </div>
  )
}
