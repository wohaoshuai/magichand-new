import { useMemo, useState, type CSSProperties } from 'react'
import type { SessionRecord, TaskNode } from '../../shared/types'
import {
  ancestorsOf,
  rankNodesByDistance,
  slotFor,
  type BloomSlot,
} from '../lib/layout'
import { growForWidth, type Vec2 } from '../lib/motion'
import { BloomLink, type LinkTone } from './BloomLink'
import { TaskCard, type RelaxTarget } from './TaskCard'

interface BloomLayerProps {
  session: SessionRecord
  nodes: TaskNode[]
  sessionX: number
  sessionY: number
  sessionPillWidth: number
  exiting: boolean
  onOpen: (node: TaskNode, rect: DOMRect) => void
}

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
  exiting,
  onOpen,
}: BloomLayerProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  const geometry = useMemo(() => {
    const slots = new Map<string, BloomSlot & { x: number; y: number }>()
    for (const [index, node] of nodes.entries()) {
      const slot = slotFor(index)
      slots.set(node.id, { ...slot, x: slot.x, y: sessionY + slot.y })
    }
    const origin = { x: sessionX + sessionPillWidth + 2, y: sessionY }
    const positions = Object.fromEntries(
      [...slots].map(([id, slot]) => [id, { x: slot.x, y: slot.y }]),
    )
    const ranks = rankNodesByDistance(nodes, positions, origin)
    const nodeById = new Map(nodes.map((node) => [node.id, node]))
    return { slots, origin, ranks, nodeById }
  }, [nodes, sessionX, sessionPillWidth, sessionY])

  const anyHover = hoveredId !== null && geometry.nodeById.has(hoveredId)
  const ancestors = useMemo(
    () => (hoveredId ? ancestorsOf(nodes, hoveredId) : new Set<string>()),
    [hoveredId, nodes],
  )
  const hoveredSlot = hoveredId ? geometry.slots.get(hoveredId) : undefined

  const relaxFor = (node: TaskNode, slot: BloomSlot & { x: number; y: number }): RelaxTarget => {
    if (!anyHover || !hoveredId) return { dx: 0, dy: 0, grow: 1 }
    if (node.id === hoveredId) return { dx: 0, dy: 0, grow: growForWidth(slot.w) }
    if (!hoveredSlot) return { dx: 0, dy: 0, grow: 1 }
    const dx = slot.x - hoveredSlot.x
    const dy = slot.y - hoveredSlot.y
    const distance = Math.hypot(dx, dy) || 1
    const fade = Math.max(0, 1 - distance / 620)
    const push = 30 * fade * fade
    return { dx: (dx / distance) * push, dy: (dy / distance) * push, grow: 1 }
  }

  const handleLeave = (id: string, related: EventTarget | null) => {
    const stillInCard =
      related instanceof Element && related.closest('.task-card') !== null
    if (!stillInCard) setHoveredId((current) => (current === id ? null : current))
  }

  const layerStyle = {
    transformOrigin: `${geometry.origin.x}px ${geometry.origin.y}px`,
  } as CSSProperties

  return (
    <div
      className={`bloom-layer ${exiting ? 'is-exiting' : ''}`}
      style={layerStyle}
      data-layer-session={session.id}
      aria-hidden={exiting || undefined}
    >
      <svg
        className="node-links node-links--bloom"
        width="2600"
        height="2000"
        aria-hidden="true"
      >
        {nodes.map((node) => {
          const slot = geometry.slots.get(node.id)
          if (!slot) return null
          const parent = node.parentId ? geometry.slots.get(node.parentId) : undefined
          const source = parent ? { x: parent.x, y: parent.y } : geometry.origin
          return (
            <BloomLink
              key={`link-${node.id}`}
              source={source}
              target={{ x: slot.x, y: slot.y }}
              rank={geometry.ranks[node.id] ?? 0}
              tone={linkToneFor(node, hoveredId, ancestors)}
            />
          )
        })}
      </svg>

      {nodes.map((node, index) => {
        const slot = geometry.slots.get(node.id)
        if (!slot) return null
        const parent = node.parentId ? geometry.slots.get(node.parentId) : undefined
        const source: Vec2 = parent
          ? { x: parent.x, y: parent.y }
          : geometry.origin
        return (
          <TaskCard
            key={node.id}
            node={node}
            index={index}
            width={slot.w}
            height={slot.h}
            source={source}
            target={{ x: slot.x, y: slot.y }}
            rank={geometry.ranks[node.id] ?? 0}
            hovered={hoveredId === node.id}
            anyHover={anyHover}
            relax={relaxFor(node, slot)}
            onHover={setHoveredId}
            onLeave={handleLeave}
            onOpen={onOpen}
          />
        )
      })}
    </div>
  )
}
