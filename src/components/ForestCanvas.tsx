import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { ForestState, SessionRecord, TaskNode } from '../../shared/types'
import { stripMarkdown } from '../../shared/title'
import { useElementSize } from '../hooks/useElementSize'
import { useViewportSize } from '../hooks/useViewportSize'
import {
  latestTask,
  statusDotClass,
  statusLabel,
  taskPreview,
  todoSummary,
} from '../lib/format'
import {
  SESSION_X_GAP,
  sessionPillY,
} from '../lib/layout'
import { clamp, rootLinkPath } from '../lib/motion'
import { BloomLayer } from './BloomLayer'

interface Layer {
  key: number
  sessionId: string
  exiting: boolean
  exitAt: number
}

interface ForestCanvasProps {
  state: ForestState
  selectedSessionId: string | null
  onSelectSession: (sessionId: string | null) => void
  onOpenTask: (node: TaskNode, rect: DOMRect) => void
}

function estimateSessionPillWidth(title: string, count: number): number {
  let text = 0
  for (const character of title) {
    text += /[\u3400-\u9fff]/.test(character) ? 13.5 : 7
  }
  return clamp(30 + text + 8 + String(count).length * 5.7, 210, 300)
}

interface SessionPillProps {
  session: SessionRecord
  count: number
  latest: TaskNode | undefined
  index: number
  x: number
  y: number
  current: boolean
  onSelect: (id: string) => void
  onMeasure: (id: string, width: number) => void
}

function SessionPill({
  session,
  count,
  latest,
  index,
  x,
  y,
  current,
  onSelect,
  onMeasure,
}: SessionPillProps) {
  const [ref, size] = useElementSize<HTMLButtonElement>()
  useEffect(() => {
    if (size.width > 0) onMeasure(session.id, size.width)
  }, [onMeasure, session.id, size.width])

  const style = {
    left: x,
    top: y,
    '--pill-order': index + 1,
  } as CSSProperties
  const preview = latest ? taskPreview(latest) : null
  const active = latest?.status === 'running' || latest?.status === 'queued'
  const snippet = latest
    ? active
      ? stripMarkdown(latest.prompt)
      : preview?.text ?? ''
    : 'No nodes yet'
  const progress = latest?.status === 'running' ? todoSummary(latest) : ''

  return (
    <button
      ref={ref}
      type="button"
      className={`node-pill session-pill ${current ? 'node-pill--current' : 'node-pill--dim'}`}
      style={style}
      data-session-id={session.id}
      onClick={() => onSelect(session.id)}
      aria-current={current ? 'true' : undefined}
      aria-label={`${session.title}, ${count} ${count === 1 ? 'node' : 'nodes'}, ${
        latest ? statusLabel(latest.status) : 'no nodes'
      }`}
      title={session.title}
    >
      <span className="session-pill__top">
        <span className="node-pill__label">{session.title}</span>
        <span className="node-pill__count">{count}</span>
      </span>
      <span className="session-pill__meta">
        {latest ? (
          <>
            <span className={`status-dot ${statusDotClass(latest.status)}`} aria-hidden="true" />
            <span className={`session-pill__status-label session-pill__status-label--${latest.status}`}>
              {statusLabel(latest.status)}
            </span>
            {progress && <span className="session-pill__progress">{progress}</span>}
            <span className="session-pill__snippet">{snippet}</span>
          </>
        ) : (
          <span className="session-pill__snippet">No nodes yet</span>
        )}
      </span>
    </button>
  )
}

export function ForestCanvas({
  state,
  selectedSessionId,
  onSelectSession,
  onOpenTask,
}: ForestCanvasProps) {
  const viewport = useViewportSize()
  const [rootRef, rootSize] = useElementSize<HTMLButtonElement>()
  const [pillWidths, setPillWidths] = useState<Record<string, number>>({})
  const canvasRef = useRef<HTMLDivElement>(null)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [panning, setPanning] = useState(false)
  const drag = useRef<{
    pointerId: number
    startX: number
    startY: number
    panX: number
    panY: number
    moved: boolean
  } | null>(null)

  const rootWidth = rootSize.width || 92
  const sessionX = rootWidth + SESSION_X_GAP
  const nodesBySession = useMemo(() => {
    const groups = new Map<string, TaskNode[]>()
    for (const node of state.nodes) {
      const list = groups.get(node.sessionId) ?? []
      list.push(node)
      groups.set(node.sessionId, list)
    }
    return groups
  }, [state.nodes])
  const countBySession = useMemo(() => {
    const counts = new Map<string, number>()
    for (const [sessionId, nodes] of nodesBySession) counts.set(sessionId, nodes.length)
    return counts
  }, [nodesBySession])
  const latestBySession = useMemo(() => {
    const latest = new Map<string, TaskNode>()
    for (const [sessionId, nodes] of nodesBySession) {
      const node = latestTask(nodes)
      if (node) latest.set(sessionId, node)
    }
    return latest
  }, [nodesBySession])

  const initialHasNodes =
    selectedSessionId !== null &&
    (nodesBySession.get(selectedSessionId)?.length ?? 0) > 0
  const [layers, setLayers] = useState<Layer[]>(() =>
    initialHasNodes
      ? [{ key: 0, sessionId: selectedSessionId as string, exiting: false, exitAt: 0 }]
      : [],
  )
  const activeSessionRef = useRef<string | null>(selectedSessionId)
  const nextLayerKey = useRef(1)

  useEffect(() => {
    if (selectedSessionId === activeSessionRef.current) return
    activeSessionRef.current = selectedSessionId
    setPan({ x: 0, y: 0 })
    setPanning(false)
    const now = Date.now()
    setLayers((previous) => {
      const exited = previous.map((layer) =>
        layer.exiting ? layer : { ...layer, exiting: true, exitAt: now },
      )
      if (!selectedSessionId) return exited
      if ((nodesBySession.get(selectedSessionId)?.length ?? 0) === 0) return exited
      return [
        ...exited,
        {
          key: nextLayerKey.current++,
          sessionId: selectedSessionId,
          exiting: false,
          exitAt: 0,
        },
      ]
    })
    // A selection change owns the camera reset; node updates are handled by the live layer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSessionId])

  useEffect(() => {
    const exiting = layers.filter((layer) => layer.exiting)
    if (!exiting.length) return
    const timers = exiting.map((layer) => {
      const remaining = Math.max(0, 500 - (Date.now() - layer.exitAt))
      return window.setTimeout(() => {
        setLayers((previous) =>
          previous.filter(
            (candidate) => !candidate.exiting || Date.now() - candidate.exitAt < 500,
          ),
        )
      }, remaining)
    })
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [layers])

  const reportWidth = useCallback((id: string, width: number) => {
    setPillWidths((previous) => {
      if (previous[id] !== undefined && Math.abs(previous[id] - width) < 0.25) return previous
      return { ...previous, [id]: width }
    })
  }, [])

  useEffect(() => {
    const node = canvasRef.current
    if (!node) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.height : 1
      const dx = (event.deltaX || 0) * factor
      const dy = (event.deltaY || 0) * factor
      setPan((previous) => ({
        x: clamp(previous.x - dx, -1500, 600),
        y: clamp(previous.y - dy, -950, 600),
      }))
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [viewport.height])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const target = event.target as Element
    if (target.closest('button, a, input, textarea, select, label, .task-card')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: pan.x,
      panY: pan.y,
      moved: false,
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    if (!current.moved && Math.hypot(dx, dy) > 6) {
      current.moved = true
      setPanning(true)
    }
    if (!current.moved) return
    setPan({
      x: clamp(current.panX + dx, -1500, 600),
      y: clamp(current.panY + dy, -950, 600),
    })
  }

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    drag.current = null
    setPanning(false)
  }

  const cameraX = selectedSessionId !== null ? 56 : Math.max(56, viewport.width * 0.41)
  const cameraY = viewport.height * 0.491

  return (
    <div
      ref={canvasRef}
      className={`node-archive ${panning ? 'is-panning' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      data-selected-session={selectedSessionId ?? 'forest'}
    >
      <div
        className="world-camera"
        style={{ transform: `translate3d(${cameraX}px, ${cameraY}px, 0)` }}
      >
        <div
          className="world-pan"
          style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0)` }}
        >
          <svg className="node-links node-links--root" width="2600" height="2000" aria-hidden="true">
            {state.sessions.map((session, index) => {
              const y = sessionPillY(index)
              const active = session.id === selectedSessionId
              return (
                <path
                  key={`root-link-${session.id}`}
                  className={`node-link node-link--root ${
                    active ? 'node-link--path' : 'node-link--dim'
                  }`}
                  d={rootLinkPath({ x: rootWidth, y: 0 }, { x: sessionX, y })}
                  pathLength={1}
                  vectorEffect="non-scaling-stroke"
                  style={{ '--link-order': index } as CSSProperties}
                />
              )
            })}
          </svg>

          <div className="pill-layer">
            <button
              ref={rootRef}
              type="button"
              className={`node-pill root-pill ${
                selectedSessionId === null ? 'node-pill--current' : 'node-pill--path'
              }`}
              onClick={() => onSelectSession(null)}
              aria-current={selectedSessionId === null ? 'true' : undefined}
              aria-label={`Forest, ${state.sessions.length} trees and ${state.nodes.length} nodes`}
            >
              <span className="node-pill__label">Forest</span>
              <span className="node-pill__count">{state.nodes.length}</span>
            </button>

            {state.sessions.map((session, index) => (
              <SessionPill
                key={session.id}
                session={session}
                count={countBySession.get(session.id) ?? 0}
                latest={latestBySession.get(session.id)}
                index={index}
                x={sessionX}
                y={sessionPillY(index)}
                current={session.id === selectedSessionId}
                onSelect={onSelectSession}
                onMeasure={reportWidth}
              />
            ))}

            {state.sessions.length === 0 && (
              <div className="empty-world-note" style={{ left: sessionX }}>
                No trees yet — give Magic Hand a task below.
              </div>
            )}
          </div>

          {layers.map((layer) => {
            const session = state.sessions.find((item) => item.id === layer.sessionId)
            const nodes = nodesBySession.get(layer.sessionId)
            if (!session || !nodes?.length) return null
            return (
              <BloomLayer
                key={layer.key}
                session={session}
                nodes={nodes}
                sessionX={sessionX}
                sessionY={sessionPillY(state.sessions.findIndex((item) => item.id === session.id))}
                sessionPillWidth={
                  pillWidths[session.id] ??
                  estimateSessionPillWidth(session.title, nodes.length)
                }
                exiting={layer.exiting}
                onOpen={onOpenTask}
              />
            )
          })}
        </div>
      </div>

      <div className="veil veil--left" aria-hidden="true" />
      <div className="veil veil--right" aria-hidden="true" />
      <div className="veil veil--top" aria-hidden="true" />
      <div className="veil veil--bottom" aria-hidden="true" />
    </div>
  )
}
