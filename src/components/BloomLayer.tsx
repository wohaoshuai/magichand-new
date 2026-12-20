import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import type { NodeCreateMode, SessionRecord, TaskNode } from '../../shared/types'
import {
  ancestorsOf,
  layoutBloomNodes,
  rankNodesByDistance,
  type BloomSlot,
} from '../lib/layout'
import { latestTask } from '../lib/format'
import { filterNodes, isNodeFilterActive, type NodeFilterState } from '../lib/node-filter'
import { descendantCount, foldedDescendants } from '../lib/mindmap'
import { growForWidth, prefersReducedMotion, type Vec2 } from '../lib/motion'
import { BloomLink, type LinkTone } from './BloomLink'
import { NodeComposer } from './NodeComposer'
import { TaskCard, type RelaxTarget } from './TaskCard'

interface BloomLayerProps {
  session: SessionRecord
  nodes: TaskNode[]
  sessionX: number
  sessionY: number
  sessionPillWidth: number
  scale: number
  exiting: boolean
  filter: NodeFilterState
  onOpen: (node: TaskNode, rect: DOMRect) => void
  onCreateChild: (parent: TaskNode, content: string, mode: NodeCreateMode) => Promise<boolean>
  foldedIds: Set<string>
  foldsEnabled?: boolean
  onToggleFold: (nodeId: string) => void
}

interface ScaledSlot extends BloomSlot {
  x: number
  y: number
}

interface BloomGeometry {
  filterIds: Set<string> | null
  mountedNodes: TaskNode[]
  visibleSet: Set<string>
  visibleNodes: TaskNode[]
  nodeById: Map<string, TaskNode>
  origin: Vec2
  slots: Map<string, ScaledSlot>
  fullLayout: ReturnType<typeof layoutBloomNodes>
  ranks: Record<string, number>
  fullRanks: Record<string, number>
}

type Point = { x: number; y: number }

const EMPTY_IDS = new Set<string>()
const NODE_STAGGER_MS = 14
const NODE_STAGGER_MAX_STEPS = 10
/** Links reappear once gliding cards have essentially settled. */
const LINK_REVEAL_DELAY_MS = 540
const LINK_REVEAL_DURATION_MS = 180

/** Staggered delay shared by card moves and their collapse/expand fades. */
function nodeDelayMs(geometry: BloomGeometry, id: string, hidden: boolean): number {
  const rank = hidden ? geometry.fullRanks[id] ?? 0 : geometry.ranks[id] ?? 0
  return Math.min(Math.max(rank, 0), NODE_STAGGER_MAX_STEPS) * NODE_STAGGER_MS
}

/**
 * TaskCard owns springs and hover state, and hidden cards stay mounted so they
 * can fade back in. Comparing props by value keeps the 70+ already-placed
 * cards from re-rendering on every filter toggle; only the cards whose slot or
 * visibility actually changed are reconciled.
 */
const MemoTaskCard = memo(
  TaskCard,
  (previous, next) =>
    previous.node === next.node &&
    previous.index === next.index &&
    previous.width === next.width &&
    previous.height === next.height &&
    previous.textScale === next.textScale &&
    previous.source.x === next.source.x &&
    previous.source.y === next.source.y &&
    previous.target.x === next.target.x &&
    previous.target.y === next.target.y &&
    previous.rank === next.rank &&
    previous.hovered === next.hovered &&
    previous.anyHover === next.anyHover &&
    previous.relax.dx === next.relax.dx &&
    previous.relax.dy === next.relax.dy &&
    previous.relax.grow === next.relax.grow &&
    previous.adding === next.adding &&
    previous.current === next.current &&
    previous.fold?.folded === next.fold?.folded &&
    previous.fold?.count === next.fold?.count,
)

function linkToneFor(
  node: TaskNode,
  hoveredId: string | null,
  ancestors: Set<string>,
): LinkTone {
  if (!hoveredId) return 'cool'
  if (node.id === hoveredId) return 'hot'
  if (ancestors.has(node.id)) return 'warm'
  if (node.parentId === hoveredId) return 'warm'
  return 'cool'
}

export function BloomLayer({
  session,
  nodes,
  sessionX,
  sessionY,
  sessionPillWidth,
  scale,
  exiting,
  filter,
  onOpen,
  onCreateChild,
  foldedIds,
  foldsEnabled = true,
  onToggleFold,
}: BloomLayerProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [addingId, setAddingId] = useState<string | null>(null)
  const nodeRefs = useRef(new Map<string, HTMLDivElement>())
  const nodeAnimations = useRef(new Map<string, Animation>())
  const previousSlots = useRef(new Map<string, Point>())
  const linksSvgRef = useRef<SVGSVGElement>(null)
  const linkRevealTimerRef = useRef<number | null>(null)
  const linkRevealMountedRef = useRef(false)
  const previousLinkLayoutKeyRef = useRef<string | null>(null)

  const foldHiddenIds = useMemo(
    () => (foldsEnabled ? foldedDescendants(nodes, foldedIds) : EMPTY_IDS),
    [foldedIds, foldsEnabled, nodes],
  )

  /**
   * Filtered Flow view keeps every card mounted: active/new cards slide into
   * the compact layout while the rest shrink away in place. Keeping the hidden
   * cards in the DOM means toggling the filter back on can expand them smoothly
   * without replaying their original entrance bloom.
   */
  const bloomGeometry = useMemo<BloomGeometry>(() => {
    const filterActive = isNodeFilterActive(filter)
    const filteredNodes = filterActive ? filterNodes(nodes, filter) : nodes
    const filterIds = filterActive ? new Set(filteredNodes.map((node) => node.id)) : null
    const fullLayout = layoutBloomNodes(nodes)
    const compactLayout = filterActive ? layoutBloomNodes(filteredNodes) : null
    const mountedNodes = filterActive
      ? nodes
      : nodes.filter((node) => !foldHiddenIds.has(node.id))
    const visibleSet = filterIds ?? new Set(mountedNodes.map((node) => node.id))
    const origin = { x: sessionX + sessionPillWidth + 2, y: sessionY }

    const slots = new Map<string, ScaledSlot>()
    for (const node of mountedNodes) {
      const placement =
        compactLayout && filterIds?.has(node.id)
          ? compactLayout.byId.get(node.id)
          : fullLayout.byId.get(node.id)
      if (!placement) continue
      slots.set(node.id, {
        x: placement.x * scale,
        y: sessionY + placement.y * scale,
        w: placement.w * scale,
        h: placement.h * scale,
      })
    }

    const visibleNodes = nodes.filter((node) => visibleSet.has(node.id))
    const positions: Record<string, Point> = {}
    for (const node of visibleNodes) {
      const slot = slots.get(node.id)
      if (slot) positions[node.id] = { x: slot.x, y: slot.y }
    }
    const ranks = rankNodesByDistance(visibleNodes, positions, origin)

    const fullPositions: Record<string, Point> = {}
    for (const node of mountedNodes) {
      const placement = fullLayout.byId.get(node.id)
      if (!placement) continue
      fullPositions[node.id] = {
        x: placement.x * scale,
        y: sessionY + placement.y * scale,
      }
    }
    const fullRanks = rankNodesByDistance(mountedNodes, fullPositions, origin)
    const nodeById = new Map(nodes.map((node) => [node.id, node]))

    return {
      filterIds,
      mountedNodes,
      visibleSet,
      visibleNodes,
      nodeById,
      origin,
      slots,
      fullLayout,
      ranks,
      fullRanks,
    }
  }, [
    foldHiddenIds,
    filter,
    nodes,
    scale,
    sessionPillWidth,
    sessionX,
    sessionY,
  ])

  // Hide links while a filter change repositions cards, then fade them back in
  // once the gliding cards have settled. Keeping the SVG mounted preserves the
  // links' entrance springs while avoiding per-frame path repaints during the
  // reflow.
  const linkLayoutKey = bloomGeometry.filterIds
    ? `${[...bloomGeometry.filterIds].join('|')}@${scale}`
    : `all@${scale}`

  useLayoutEffect(() => {
    const svg = linksSvgRef.current
    if (!linkRevealMountedRef.current) {
      linkRevealMountedRef.current = true
      previousLinkLayoutKeyRef.current = linkLayoutKey
      return
    }
    if (previousLinkLayoutKeyRef.current === linkLayoutKey) return
    previousLinkLayoutKeyRef.current = linkLayoutKey
    if (!svg) return
    if (linkRevealTimerRef.current !== null) {
      window.clearTimeout(linkRevealTimerRef.current)
      linkRevealTimerRef.current = null
    }
    svg.style.transition = 'none'
    svg.style.opacity = '0'
    const reveal = window.setTimeout(() => {
      const current = linksSvgRef.current
      if (!current) return
      current.style.transition = `opacity ${LINK_REVEAL_DURATION_MS}ms ease`
      current.style.opacity = '1'
      linkRevealTimerRef.current = window.setTimeout(() => {
        const settled = linksSvgRef.current
        if (settled) {
          settled.style.transition = ''
          settled.style.opacity = ''
        }
        linkRevealTimerRef.current = null
      }, LINK_REVEAL_DURATION_MS + 40)
    }, LINK_REVEAL_DELAY_MS)
    linkRevealTimerRef.current = reveal
  }, [linkLayoutKey])

  const invisibleIds = useMemo(() => {
    const next = new Set(foldHiddenIds)
    if (bloomGeometry.filterIds) {
      for (const node of nodes) {
        if (!bloomGeometry.filterIds.has(node.id)) next.add(node.id)
      }
    }
    return next
  }, [bloomGeometry.filterIds, foldHiddenIds, nodes])

  useEffect(() => {
    if (hoveredId && invisibleIds.has(hoveredId)) setHoveredId(null)
    if (addingId && invisibleIds.has(addingId)) setAddingId(null)
  }, [addingId, hoveredId, invisibleIds])

  // Keep filtered-out cards out of keyboard tab order. Direct tabIndex updates
  // avoid re-rendering every hidden TaskCard just to toggle a button attribute.
  useEffect(() => {
    const active = document.activeElement
    for (const [id, wrapper] of nodeRefs.current) {
      const hidden = invisibleIds.has(id)
      if (hidden && active instanceof Node && wrapper.contains(active)) {
        ;(active as HTMLElement).blur()
      }
      wrapper.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
        button.tabIndex = hidden ? -1 : 0
      })
    }
  }, [invisibleIds])

  useEffect(() => {
    if (!addingId) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (target?.closest('.task-add-pop') || target?.closest('.task-add')) return
      setAddingId(null)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [addingId])

  // Cards whose layout slot moved (filter toggle, text scale) glide from their
  // previous position. Hidden cards animate in place through CSS transitions.
  useLayoutEffect(() => {
    const next = new Map<string, Point>()
    const reduced = prefersReducedMotion()
    for (const node of bloomGeometry.mountedNodes) {
      const slot = bloomGeometry.slots.get(node.id)
      if (!slot) continue
      next.set(node.id, { x: slot.x, y: slot.y })
      const previous = previousSlots.current.get(node.id)
      if (!previous || reduced) continue
      const dx = previous.x - slot.x
      const dy = previous.y - slot.y
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
      const element = nodeRefs.current.get(node.id)
      if (!element) continue
      const hidden =
        bloomGeometry.filterIds !== null && !bloomGeometry.visibleSet.has(node.id)
      const delay = nodeDelayMs(bloomGeometry, node.id, hidden)
      nodeAnimations.current.get(node.id)?.cancel()
      const animation = element.animate(
        [{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }],
        {
          duration: 480,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          delay,
          fill: 'backwards',
        },
      )
      nodeAnimations.current.set(node.id, animation)
      animation.addEventListener('finish', () => {
        if (nodeAnimations.current.get(node.id) === animation) {
          nodeAnimations.current.delete(node.id)
          animation.cancel()
        }
      })
    }
    for (const [id, animation] of nodeAnimations.current) {
      if (next.has(id)) continue
      animation.cancel()
      nodeAnimations.current.delete(id)
    }
    previousSlots.current = next
  }, [bloomGeometry])

  useEffect(
    () => () => {
      for (const animation of nodeAnimations.current.values()) animation.cancel()
      nodeAnimations.current.clear()
      if (linkRevealTimerRef.current !== null) {
        window.clearTimeout(linkRevealTimerRef.current)
        linkRevealTimerRef.current = null
      }
    },
    [],
  )

  const indexById = useMemo(
    () => new Map(nodes.map((node, index) => [node.id, index])),
    [nodes],
  )
  const currentId = useMemo(
    () => latestTask(bloomGeometry.visibleNodes)?.id ?? null,
    [bloomGeometry.visibleNodes],
  )
  const foldableIds = useMemo(
    () =>
      new Set(
        nodes
          .map((node) => node.parentId)
          .filter((parentId): parentId is string => Boolean(parentId)),
      ),
    [nodes],
  )

  const isFilterHidden = (node: TaskNode): boolean =>
    bloomGeometry.filterIds !== null && !bloomGeometry.filterIds.has(node.id)
  const hoveredVisible = hoveredId !== null && !invisibleIds.has(hoveredId)
  const anyHover = hoveredVisible && bloomGeometry.nodeById.has(hoveredId)
  const ancestors = useMemo(
    () => (hoveredVisible ? ancestorsOf(nodes, hoveredId) : new Set<string>()),
    [nodes, hoveredId, hoveredVisible],
  )
  const hoveredSlot = hoveredId ? bloomGeometry.slots.get(hoveredId) : undefined
  const addingNode = addingId ? bloomGeometry.nodeById.get(addingId) : undefined
  const addingSlot = addingId ? bloomGeometry.slots.get(addingId) : undefined

  const relaxFor = (node: TaskNode, slot: ScaledSlot): RelaxTarget => {
    if (!anyHover || !hoveredId) return { dx: 0, dy: 0, grow: 1 }
    if (node.id === hoveredId) return { dx: 0, dy: 0, grow: growForWidth(slot.w / scale) }
    if (!hoveredSlot) return { dx: 0, dy: 0, grow: 1 }
    const dx = slot.x - hoveredSlot.x
    const dy = slot.y - hoveredSlot.y
    const distance = Math.hypot(dx, dy) || 1
    const fade = Math.max(0, 1 - distance / (620 * scale))
    const push = 30 * scale * fade * fade
    return { dx: (dx / distance) * push, dy: (dy / distance) * push, grow: 1 }
  }

  const handleLeave = useCallback((id: string, related: EventTarget | null) => {
    const stillInCard =
      related instanceof Element && related.closest('.task-card') !== null
    if (!stillInCard) setHoveredId((current) => (current === id ? null : current))
  }, [])

  const layerStyle = {
    transformOrigin: `${bloomGeometry.origin.x}px ${bloomGeometry.origin.y}px`,
  } as CSSProperties

  return (
    <div
      className={`bloom-layer ${exiting ? 'is-exiting' : ''}`}
      style={layerStyle}
      data-layer-session={session.id}
      aria-hidden={exiting || undefined}
    >
      <svg
        ref={linksSvgRef}
        className="node-links node-links--bloom"
        width={Math.round(2600 * Math.max(1, scale))}
        height={Math.round(2000 * Math.max(1, scale))}
        aria-hidden="true"
      >
        {bloomGeometry.mountedNodes.map((node) => {
          const slot = bloomGeometry.slots.get(node.id)
          if (!slot) return null
          const hidden = isFilterHidden(node)
          const fullPlacement = bloomGeometry.fullLayout.byId.get(node.id)
          const fullParent = node.parentId
            ? bloomGeometry.fullLayout.byId.get(node.parentId)
            : undefined
          const parent = node.parentId ? bloomGeometry.nodeById.get(node.parentId) : undefined
          const parentSlot = parent ? bloomGeometry.slots.get(parent.id) : undefined
          let source: Vec2
          let target: Vec2
          if (hidden && fullPlacement) {
            // Hidden links stay anchored to the full layout while they fade.
            target = {
              x: fullPlacement.x * scale,
              y: sessionY + fullPlacement.y * scale,
            }
            source = fullParent
              ? { x: fullParent.x * scale, y: sessionY + fullParent.y * scale }
              : bloomGeometry.origin
          } else {
            target = { x: slot.x, y: slot.y }
            source =
              parent && parentSlot && bloomGeometry.visibleSet.has(parent.id)
                ? { x: parentSlot.x, y: parentSlot.y }
                : bloomGeometry.origin
          }
          const delay = nodeDelayMs(bloomGeometry, node.id, hidden)
          return (
            <g
              key={`link-${node.id}`}
              className={`bloom-link-group${hidden ? ' is-filter-hidden' : ''}`}
              style={{ '--flow-node-delay': `${delay}ms` } as CSSProperties}
            >
              <BloomLink
                source={source}
                target={target}
                rank={bloomGeometry.ranks[node.id] ?? 0}
                tone={linkToneFor(node, hoveredVisible ? hoveredId : null, ancestors)}
              />
            </g>
          )
        })}
      </svg>

      {bloomGeometry.mountedNodes.map((node) => {
        const slot = bloomGeometry.slots.get(node.id)
        if (!slot) return null
        const hidden = isFilterHidden(node)
        const delay = nodeDelayMs(bloomGeometry, node.id, hidden)
        const parent = node.parentId ? bloomGeometry.nodeById.get(node.parentId) : undefined
        const parentSlot =
          parent && bloomGeometry.visibleSet.has(parent.id)
            ? bloomGeometry.slots.get(parent.id)
            : undefined
        // Hidden cards stay mounted at their full-layout slot. Anchor their
        // source to the full layout too so filtering does not change their
        // props and force 70+ hidden cards through React reconciliation.
        const fullParent = node.parentId
          ? bloomGeometry.fullLayout.byId.get(node.parentId)
          : undefined
        const sourceAbs = hidden
          ? fullParent
            ? {
                x: fullParent.x * scale,
                y: sessionY + fullParent.y * scale,
              }
            : bloomGeometry.origin
          : parentSlot ?? bloomGeometry.origin
        // TaskCard renders inside a zero-size wrapper placed at the card's
        // center. Giving it wrapper-relative coordinates keeps its existing
        // parent-to-slot bloom entrance unchanged.
        const source: Vec2 = { x: sourceAbs.x - slot.x, y: sourceAbs.y - slot.y }
        const descendants =
          foldsEnabled && foldableIds.has(node.id) ? descendantCount(nodes, node.id) : 0
        const hovered = hoveredVisible && hoveredId === node.id
        return (
          <div
            key={node.id}
            ref={(element) => {
              if (element) nodeRefs.current.set(node.id, element)
              else nodeRefs.current.delete(node.id)
            }}
            className={`bloom-node${hidden ? ' is-filter-hidden' : ''}${
              hovered ? ' is-hovered' : ''
            }`}
            style={
              {
                left: slot.x,
                top: slot.y,
                zIndex: hidden ? 0 : hovered ? 20 : 1,
                '--flow-node-delay': `${delay}ms`,
                '--bloom-card-w': `${slot.w}px`,
                '--bloom-card-h': `${slot.h}px`,
              } as CSSProperties
            }
            aria-hidden={hidden || undefined}
            data-bloom-node={node.id}
            data-filter-hidden={hidden ? 'true' : undefined}
          >
            <MemoTaskCard
              node={node}
              index={indexById.get(node.id) ?? 0}
              width={slot.w}
              height={slot.h}
              textScale={scale}
              source={source}
              target={{ x: 0, y: 0 }}
              rank={bloomGeometry.fullRanks[node.id] ?? 0}
              hovered={hovered}
              anyHover={anyHover}
              relax={relaxFor(node, slot)}
              onHover={setHoveredId}
              onLeave={handleLeave}
              onOpen={onOpen}
              onAdd={(targetNode) => {
                setAddingId((current) => (current === targetNode.id ? null : targetNode.id))
              }}
              adding={addingId === node.id}
              current={node.id === currentId}
              fold={
                descendants > 0
                  ? {
                      folded: foldedIds.has(node.id),
                      count: descendants,
                      onToggle: () => onToggleFold(node.id),
                    }
                  : undefined
              }
            />
          </div>
        )
      })}

      {addingNode && addingSlot && (
        <div
          className="task-add-pop"
          style={{
            left: addingSlot.x,
            top: addingSlot.y + addingSlot.h / 2 + 12,
          }}
        >
          <NodeComposer
            parentNode={addingNode}
            onCreate={(content, mode) => onCreateChild(addingNode, content, mode)}
            onClose={() => setAddingId(null)}
          />
        </div>
      )}
    </div>
  )
}
