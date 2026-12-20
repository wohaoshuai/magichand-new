import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import type { SessionRecord, TaskNode } from '../../shared/types'
import { useViewportSize } from '../hooks/useViewportSize'
import {
  FOCUS_CLOSE_MS,
  focusTargetRect,
  prefersReducedMotion,
  type Rect,
} from '../lib/motion'
import { formatDuration, formatRelative, shortId, statusLabel, todoSummary } from '../lib/format'
import { CloseIcon, CopyIcon } from './Icons'
import { TaskArt } from './TaskArt'

interface FocusOverlayProps {
  node: TaskNode
  session: SessionRecord | undefined
  index: number
  originRect: Rect
  onClosed: () => void
  onClosingStart?: () => void
}

type Phase = 'origin' | 'open' | 'closing'

function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  return new Promise((resolve, reject) => {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    try {
      document.execCommand('copy')
      resolve()
    } catch (error) {
      reject(error)
    } finally {
      area.remove()
    }
  })
}

export function FocusOverlay({
  node,
  session,
  index,
  originRect,
  onClosed,
  onClosingStart,
}: FocusOverlayProps) {
  const viewport = useViewportSize()
  const target = useMemo(
    () => focusTargetRect(viewport.width, viewport.height),
    [viewport.width, viewport.height],
  )
  const reduced = useRef(prefersReducedMotion())
  const [phase, setPhase] = useState<Phase>('origin')
  const [rect, setRect] = useState<Rect>(originRect)
  const [copied, setCopied] = useState(false)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<number | null>(null)
  const copyTimer = useRef<number | null>(null)
  const onClosedRef = useRef(onClosed)
  onClosedRef.current = onClosed
  const onClosingStartRef = useRef(onClosingStart)
  onClosingStartRef.current = onClosingStart

  const requestClose = useCallback(() => {
    if (phase === 'closing') return
    onClosingStartRef.current?.()
    setPhase('closing')
    setRect(originRect)
    if (reduced.current) {
      onClosedRef.current()
      return
    }
    closeTimer.current = window.setTimeout(() => onClosedRef.current(), FOCUS_CLOSE_MS + 40)
  }, [originRect, phase])

  useLayoutEffect(() => {
    let first = 0
    let second = 0
    if (reduced.current) {
      setRect(target)
      setPhase('open')
    } else {
      first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => {
          setRect(target)
          setPhase('open')
        })
      })
    }
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
    // Only the opening transition should be scheduled once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (phase !== 'open') return
    setRect(target)
  }, [phase, target])

  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        requestClose()
        return
      }
      if (event.key !== 'Tab' || !shellRef.current) return
      const focusable = [
        ...shellRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]):not([tabindex="-1"])',
        ),
      ]
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [requestClose])

  useEffect(() => {
    return () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current)
      if (copyTimer.current) window.clearTimeout(copyTimer.current)
    }
  }, [])

  const handleCopy = async () => {
    try {
      await copyText(node.prompt)
      setCopied(true)
      if (copyTimer.current) window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => setCopied(false), 1_800)
    } catch {
      setCopied(false)
    }
  }

  const figureStyle: CSSProperties = {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  }
  const barTop = target.top - 40
  const railTop = target.top + target.height + 16
  const railItems = node.todos.slice(0, 4)

  return (
    <div
      ref={shellRef}
      className={`focus-shell phase-${phase}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Task details: ${node.title}`}
      data-focus-node={node.id}
      data-origin-x={Math.round(originRect.left)}
      data-origin-y={Math.round(originRect.top)}
      data-origin-w={Math.round(originRect.width)}
      data-origin-h={Math.round(originRect.height)}
    >
      <button
        type="button"
        className="focus-hit"
        tabIndex={-1}
        aria-label="Close task details"
        onClick={requestClose}
      />

      <div
        className="focus-bar"
        style={{ left: target.left, top: barTop, width: target.width }}
      >
        <div className="focus-bar__context">
          <span className="focus-bar__session">{session?.title ?? 'Unassigned session'}</span>
          <span className="focus-bar__slash">/</span>
          <span className="focus-bar__task">Task {String(index + 1).padStart(2, '0')}</span>
          <span className="focus-bar__relative">{formatRelative(node.updatedAt)}</span>
        </div>
        <div className="focus-bar__actions">
          <button
            type="button"
            className="focus-copy"
            onClick={handleCopy}
            title="Copy this prompt"
          >
            <CopyIcon size={14} />
            <span>{copied ? 'Copied' : 'Copy prompt'}</span>
          </button>
          <button
            ref={closeButtonRef}
            type="button"
            className="focus-close"
            onClick={requestClose}
            aria-label="Close task details"
          >
            <CloseIcon size={18} />
          </button>
        </div>
      </div>

      <div
        className={`focus-figure ${phase === 'origin' ? '' : phase === 'closing' ? 'is-closing' : 'is-open'}`}
        style={figureStyle}
        aria-busy={phase !== 'open'}
      >
        <TaskArt node={node} index={index} variant="focus" />
        <div className="focus-info" aria-hidden={phase !== 'open'}>
          <div className="focus-info__meta">
            <span className={`status-dot task-dot--${node.status}`} aria-hidden="true" />
            <span>{statusLabel(node.status)}</span>
            {node.todos.length > 0 && <span>{todoSummary(node)} steps</span>}
            {node.durationMs !== null && <span>{formatDuration(node.durationMs)}</span>}
          </div>
          <h2 className="focus-info__title">{node.title}</h2>

          <section className="focus-section">
            <div className="focus-label">PROMPT</div>
            <p className="focus-prompt">{node.prompt}</p>
          </section>

          <section className="focus-section focus-section--result">
            <div className="focus-label">
              RESULT
              {node.status === 'running' && <span className="focus-working">DSH is working</span>}
            </div>
            {node.error ? (
              <p className="focus-error">{node.error}</p>
            ) : node.result ? (
              <p className="focus-result">{node.result}</p>
            ) : (
              <p className="focus-empty">
                {node.status === 'queued'
                  ? 'Queued for the next DSH turn.'
                  : node.status === 'running'
                    ? 'Waiting for the first assistant message…'
                    : 'No result yet.'}
              </p>
            )}
          </section>

          {node.todos.length > 0 && (
            <section className="focus-section">
              <div className="focus-label">AGENT TODO</div>
              <ul className="focus-todos">
                {node.todos.map((todo, todoIndex) => (
                  <li key={`${todo.content}-${todoIndex}`} className={`todo-${todo.status}`}>
                    <span className="todo-mark" aria-hidden="true" />
                    <span>{todo.content}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {node.activity.length > 0 && (
            <section className="focus-section focus-section--activity">
              <div className="focus-label">ACTIVITY</div>
              <div className="focus-activity">
                {node.activity.slice(-5).map((item) => (
                  <span key={item.id} className="activity-chip">
                    {item.name}
                    {item.detail ? ` · ${item.detail}` : ''}
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      <div
        className="focus-rail"
        style={{ left: target.left, top: railTop, width: target.width }}
        aria-hidden={phase !== 'open'}
      >
        <div className="focus-rail__tile is-id">
          <span className="focus-rail__kicker">TASK</span>
          <span className="focus-rail__big">{String(index + 1).padStart(2, '0')}</span>
        </div>
        {railItems.length > 0
          ? railItems.map((todo, todoIndex) => (
              <div
                key={`${todo.content}-${todoIndex}`}
                className={`focus-rail__tile todo-${todo.status}`}
              >
                <span className="focus-rail__status" aria-hidden="true" />
                <span className="focus-rail__text">{todo.content}</span>
              </div>
            ))
          : [
              ['STATUS', statusLabel(node.status)],
              ['DURATION', formatDuration(node.durationMs)],
              ['SESSION', shortId(session?.dshSessionId ?? '—', 7, 4)],
            ].map(([label, value]) => (
              <div key={label} className="focus-rail__tile">
                <span className="focus-rail__kicker">{label}</span>
                <span className="focus-rail__text">{value}</span>
              </div>
            ))}
      </div>
      <div className="sr-only" aria-live="polite">
        {phase === 'open' ? `Opened task ${node.title}.` : ''}
      </div>
    </div>
  )
}
