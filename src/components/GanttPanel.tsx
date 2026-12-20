import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import type { ForestState, TaskNode, TaskStatus } from '../../shared/types'
import { useLiveClock } from '../hooks/useLiveClock'
import { useModalDismiss } from '../hooks/useModalDismiss'
import {
  buildGanttChart,
  formatGanttClock,
  formatGanttRange,
  type GanttRow,
} from '../lib/gantt'
import { cardTitle, countTasks, statusDotClass, statusLabel } from '../lib/format'
import { formatWorkingTime } from '../lib/timing'
import { CloseIcon, CollapseIcon, ExpandIcon } from './Icons'
import '../gantt.css'

interface GanttPanelProps {
  state: ForestState
  selectedSessionId: string | null
  onClose: () => void
  /** Move the camera to a task and close the schedule, like Activity focus. */
  onFocusNode: (node: TaskNode) => void
}

type GanttScope = 'tree' | 'all'

const LEGEND_STATUSES: TaskStatus[] = ['running', 'queued', 'done', 'error', 'cancelled']

function rowTiming(row: GanttRow): string {
  const duration = formatWorkingTime(row.durationMs)
  const start = formatGanttClock(row.startMs)
  if (row.openEnded) {
    return `${statusLabel(row.node.status)} · ${duration} · since ${start}`
  }
  const end = formatGanttClock(row.endMs)
  return `${statusLabel(row.node.status)} · ${duration} · ${start}–${end}`
}

function rowTooltip(row: GanttRow, sessionTitle: string): string {
  const lines = [
    cardTitle(row.node),
    `${sessionTitle} · ${statusLabel(row.node.status)}`,
    `${formatGanttClock(row.startMs)} – ${
      row.openEnded ? 'now' : formatGanttClock(row.endMs)
    } · ${formatWorkingTime(row.durationMs)}`,
  ]
  if (row.waitStartMs !== null && row.waitEndMs !== null) {
    lines.push(
      `Waited ${formatWorkingTime(row.waitEndMs - row.waitStartMs)} before starting`,
    )
  }
  return lines.join('\n')
}

export function GanttPanel({
  state,
  selectedSessionId,
  onClose,
  onFocusNode,
}: GanttPanelProps) {
  const { closing, requestClose } = useModalDismiss(onClose)
  const cardRef = useRef<HTMLElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const selectedSession = selectedSessionId
    ? state.sessions.find((session) => session.id === selectedSessionId)
    : undefined
  const [scope, setScope] = useState<GanttScope>(selectedSessionId ? 'tree' : 'all')
  const effectiveScope: GanttScope =
    selectedSession && scope === 'tree' ? 'tree' : 'all'

  const scopedNodes = useMemo(() => {
    if (effectiveScope === 'tree' && selectedSession) {
      return state.nodes.filter((node) => node.sessionId === selectedSession.id)
    }
    return state.nodes
  }, [effectiveScope, selectedSession, state.nodes])

  const anyActive = useMemo(
    () =>
      scopedNodes.some(
        (node) => node.status === 'running' || node.status === 'queued',
      ),
    [scopedNodes],
  )
  const now = useLiveClock(anyActive, 1_000)
  const chart = useMemo(() => buildGanttChart(scopedNodes, now), [scopedNodes, now])

  const groups = useMemo(() => {
    if (chart.rows.length === 0) return []
    const rowsBySession = new Map<string, GanttRow[]>()
    for (const row of chart.rows) {
      const list = rowsBySession.get(row.node.sessionId)
      if (list) list.push(row)
      else rowsBySession.set(row.node.sessionId, [row])
    }
    const orderedIds = [
      ...state.sessions.map((session) => session.id).filter((id) => rowsBySession.has(id)),
      ...[...rowsBySession.keys()].filter(
        (id) => !state.sessions.some((session) => session.id === id),
      ),
    ]
    return orderedIds.map((sessionId) => {
      const rows = (rowsBySession.get(sessionId) ?? []).slice().sort(
        (left, right) =>
          left.requestedMs - right.requestedMs ||
          left.startMs - right.startMs ||
          left.node.createdAt.localeCompare(right.node.createdAt),
      )
      const session = state.sessions.find((item) => item.id === sessionId)
      return {
        id: sessionId,
        title: session?.title ?? 'Untitled tree',
        rows,
      }
    })
  }, [chart.rows, state.sessions])

  const counts = useMemo(
    () => countTasks(chart.rows.map((row) => row.node)),
    [chart.rows],
  )
  const scopeTitle =
    effectiveScope === 'tree' && selectedSession ? selectedSession.title : 'All trees'

  // Escape closes; Tab cycles through the panel's controls and rows.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (fullscreen) setFullscreen(false)
        else requestClose()
        return
      }
      if (event.key !== 'Tab') return
      const card = cardRef.current
      if (!card) return
      const focusables = Array.from(
        card.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0)
      if (focusables.length === 0) {
        event.preventDefault()
        card.focus()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const current = document.activeElement
      if (event.shiftKey && (current === first || current === card || !card.contains(current))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (current === last || !card.contains(current))) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [fullscreen, requestClose])

  // Move focus into the schedule, remember the trigger, and restore it later.
  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const { body } = document
    const previousOverflow = body.style.overflow
    body.style.overflow = 'hidden'
    cardRef.current?.focus({ preventScroll: true })
    return () => {
      body.style.overflow = previousOverflow
      const target = previousFocus.current
      if (target && document.contains(target)) target.focus({ preventScroll: true })
    }
  }, [])

  // Keep the panel clear of the composer, matching Activity and Done panels.
  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    if (fullscreen) {
      card.style.removeProperty('--gantt-max-height')
      return
    }
    const composer = document.querySelector<HTMLElement>('.composer-wrap')
    const updateBounds = () => {
      const cardTop = card.getBoundingClientRect().top
      const composerTop = composer?.getBoundingClientRect().top ?? window.innerHeight
      const bottomLimit = Math.min(composerTop, window.innerHeight) - 12
      card.style.setProperty(
        '--gantt-max-height',
        `${Math.max(220, Math.floor(bottomLimit - cardTop))}px`,
      )
    }
    updateBounds()
    window.addEventListener('resize', updateBounds)
    window.visualViewport?.addEventListener('resize', updateBounds)
    const observer =
      composer && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateBounds)
        : null
    if (composer) observer?.observe(composer)
    return () => {
      window.removeEventListener('resize', updateBounds)
      window.visualViewport?.removeEventListener('resize', updateBounds)
      observer?.disconnect()
    }
  }, [fullscreen])

  const focusNode = useCallback(
    (node: TaskNode) => {
      onFocusNode(node)
    },
    [onFocusNode],
  )

  const nowFlagClass =
    chart.nowPct === null
      ? ''
      : chart.nowPct > 88
        ? ' is-right'
        : chart.nowPct < 12
          ? ' is-left'
          : ''

  return (
    <div
      className={`gantt-layer${fullscreen ? ' is-fullscreen' : ''}${
        closing ? ' is-closing' : ''
      }`}
    >
      <button
        type="button"
        className="gantt-catcher"
        aria-label="Close Gantt schedule"
        onClick={requestClose}
      />
      <aside
        ref={cardRef}
        className={`gantt-panel${fullscreen ? ' is-fullscreen' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gantt-dialog-title"
        tabIndex={-1}
      >
        <header className="gantt-panel__head">
          <div className="gantt-panel__heading">
            <div className="eyebrow">GANTT · SCHEDULE</div>
            <h2 className="gantt-panel__title" id="gantt-dialog-title">
              {scopeTitle}
            </h2>
            <div className="gantt-panel__meta">
              {chart.rows.length} {chart.rows.length === 1 ? 'task' : 'tasks'}
              {effectiveScope === 'all' && groups.length > 0
                ? ` · ${groups.length} ${groups.length === 1 ? 'tree' : 'trees'}`
                : ''}
              {chart.rows.length > 0
                ? ` · ${formatGanttRange(chart.startMs, chart.endMs)}`
                : ''}
            </div>
          </div>
          <div className="gantt-panel__actions">
            <button
              type="button"
              className="icon-button"
              onClick={() => setFullscreen((value) => !value)}
              aria-label={fullscreen ? 'Exit fullscreen Gantt' : 'Fullscreen Gantt'}
              aria-pressed={fullscreen}
              title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            >
              {fullscreen ? <CollapseIcon size={16} /> : <ExpandIcon size={16} />}
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={requestClose}
              aria-label="Close Gantt schedule"
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </header>

        <div className="gantt-toolbar">
          {selectedSession && (
            <div className="gantt-scope" role="group" aria-label="Gantt scope">
              <button
                type="button"
                className="gantt-scope__btn"
                aria-pressed={effectiveScope === 'tree'}
                onClick={() => setScope('tree')}
              >
                This tree
              </button>
              <button
                type="button"
                className="gantt-scope__btn"
                aria-pressed={effectiveScope === 'all'}
                onClick={() => setScope('all')}
              >
                All trees
              </button>
            </div>
          )}
          {chart.rows.length > 0 && (
            <div className="gantt-legend" aria-label="Task status totals">
              {LEGEND_STATUSES.filter(
                (status) => status === 'running' || status === 'queued' || counts[status] > 0,
              ).map((status) => (
                <span
                  key={status}
                  className={`gantt-legend__item${
                    status === 'error' ? ' is-error' : ''
                  }`}
                >
                  <span
                    className={`status-dot ${statusDotClass(status)}`}
                    aria-hidden="true"
                  />
                  {counts[status]} {statusLabel(status).toLowerCase()}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="gantt-body">
          {chart.rows.length === 0 ? (
            <div className="gantt-empty" role="status">
              <strong>No timed tasks yet</strong>
              <span>
                Tasks and notes appear here with their run time once they are created or
                started.
              </span>
            </div>
          ) : (
            <div
              className="gantt-scroll"
              role="region"
              aria-label="Gantt timeline"
              tabIndex={0}
            >
              <div
                className="gantt-grid"
                style={{ '--gantt-intervals': chart.intervals } as CSSProperties}
              >
                <div className="gantt-cell gantt-head gantt-head--label">Task</div>
                <div className="gantt-cell gantt-head gantt-head--axis">
                  {chart.ticks.map((tick, index) => (
                    <span
                      key={tick.atMs}
                      className={`gantt-tick${
                        index === 0
                          ? ' is-first'
                          : index === chart.ticks.length - 1
                            ? ' is-last'
                            : ''
                      }`}
                      style={{ left: `${tick.leftPct}%` }}
                    >
                      {tick.label}
                    </span>
                  ))}
                  {chart.nowPct !== null && (
                    <span
                      className={`gantt-now-flag${nowFlagClass}`}
                      style={{ left: `${chart.nowPct}%` }}
                    >
                      Now
                    </span>
                  )}
                </div>

                {groups.map((group) => (
                  <Fragment key={group.id}>
                    <div className="gantt-cell gantt-group gantt-group--label">
                      <span className="gantt-group__dot" aria-hidden="true" />
                      <span className="gantt-group__title" title={group.title}>
                        {group.title}
                      </span>
                      <span className="gantt-group__count">{group.rows.length}</span>
                    </div>
                    <div className="gantt-cell gantt-group gantt-group--track" />
                    {group.rows.map((row) => {
                      const title = cardTitle(row.node)
                      const ariaLabel = `Focus ${statusLabel(row.node.status).toLowerCase()} task ${title} in ${group.title}. ${rowTiming(row)}.`
                      return (
                        <Fragment key={row.node.id}>
                          <button
                            type="button"
                            className="gantt-cell gantt-label"
                            onClick={() => focusNode(row.node)}
                            title={`Focus on the map\n${rowTooltip(row, group.title)}`}
                            aria-label={ariaLabel}
                          >
                            <span
                              className={`status-dot ${statusDotClass(row.node.status)}`}
                              aria-hidden="true"
                            />
                            <span className="gantt-label__body">
                              <span className="gantt-label__title">{title}</span>
                              <span className="gantt-label__meta">{rowTiming(row)}</span>
                            </span>
                          </button>
                          <div className="gantt-cell gantt-track">
                            {row.waitLeftPct !== null && row.waitWidthPct !== null && (
                              <span
                                className="gantt-wait"
                                style={{
                                  left: `${row.waitLeftPct}%`,
                                  width: `${row.waitWidthPct}%`,
                                }}
                                title={`Waited ${formatWorkingTime(
                                  (row.waitEndMs ?? row.startMs) -
                                    (row.waitStartMs ?? row.startMs),
                                )} before starting`}
                              />
                            )}
                            {chart.nowPct !== null && (
                              <span
                                className="gantt-now-line"
                                style={{ left: `${chart.nowPct}%` }}
                                aria-hidden="true"
                              />
                            )}
                            <button
                              type="button"
                              className={`gantt-bar gantt-bar--${row.node.status}${
                                row.openEnded ? ' is-open' : ''
                              }`}
                              style={{
                                left: `${row.leftPct}%`,
                                width: `${row.widthPct}%`,
                              }}
                              onClick={() => focusNode(row.node)}
                              title={rowTooltip(row, group.title)}
                              aria-label={ariaLabel}
                            />
                          </div>
                        </Fragment>
                      )
                    })}
                  </Fragment>
                ))}
              </div>
            </div>
          )}
        </div>

        {chart.rows.length > 0 && (
          <div className="gantt-foot">
            Bars show active run time; pale leads show waiting before a run started. Click a
            task or bar to focus it on the map.
          </div>
        )}
      </aside>
    </div>
  )
}
