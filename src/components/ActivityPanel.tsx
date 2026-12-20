import { useEffect } from 'react'
import type { ForestState, TaskNode } from '../../shared/types'
import { stripMarkdown } from '../../shared/title'
import {
  countTasks,
  formatRelative,
  statusDotClass,
  statusLabel,
  taskPreview,
  todoSummary,
} from '../lib/format'
import { CloseIcon } from './Icons'

interface ActivityPanelProps {
  state: ForestState
  onClose: () => void
  onSelectSession: (sessionId: string) => void
}

function startedAt(node: TaskNode): number {
  return Date.parse(node.startedAt ?? node.createdAt)
}

function finishedAt(node: TaskNode): number {
  return Date.parse(node.completedAt ?? node.updatedAt)
}

function ActivityRow({
  node,
  sessionTitle,
  onSelect,
}: {
  node: TaskNode
  sessionTitle: string
  onSelect: () => void
}) {
  const preview = taskPreview(node)
  const active = node.status === 'running' || node.status === 'queued'
  const artifact = node.kind === 'artifact' ? node.artifact : undefined
  const displayPrompt = stripMarkdown(artifact?.title || node.prompt)
  const age = formatRelative(
    active ? (node.startedAt ?? node.createdAt) : (node.completedAt ?? node.updatedAt),
  )

  return (
    <button
      type="button"
      className={`activity-row activity-row--${node.status}`}
      onClick={onSelect}
      aria-label={`${artifact ? 'Table' : statusLabel(node.status)} node in ${sessionTitle}. ${displayPrompt}`}
    >
      <span className="activity-row__top">
        <span className={`activity-row__status activity-row__status--${node.status}`}>
          <span className={`status-dot ${statusDotClass(node.status)}`} aria-hidden="true" />
          <span>{artifact ? 'Table' : statusLabel(node.status)}</span>
          {node.status === 'running' && node.todos.length > 0 && (
            <span className="activity-row__progress">{todoSummary(node)}</span>
          )}
        </span>
        <span className="activity-row__session">{sessionTitle}</span>
      </span>
      <span className="activity-row__prompt">{displayPrompt}</span>
      <span className={`activity-row__detail activity-row__detail--${preview.tone}`}>
        {preview.text}
      </span>
      <span className="activity-row__foot">
        <span>{preview.label}</span>
        <span>{age}</span>
        <span className="activity-row__switch">open tree →</span>
      </span>
    </button>
  )
}

export function ActivityPanel({ state, onClose, onSelectSession }: ActivityPanelProps) {
  const counts = countTasks(state.nodes)
  const activeCount = counts.running + counts.queued
  const sessionTitles = new Map(state.sessions.map((session) => [session.id, session.title]))
  const active = state.nodes
    .filter((node) => node.status === 'running' || node.status === 'queued')
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'running' ? -1 : 1
      return startedAt(a) - startedAt(b)
    })
  const recent = state.nodes
    .filter((node) => node.status !== 'running' && node.status !== 'queued')
    .sort((a, b) => finishedAt(b) - finishedAt(a))
    .slice(0, 7)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="activity-layer">
      <button
        type="button"
        className="activity-catcher"
        aria-label="Close forest activity"
        onClick={onClose}
      />
      <aside className="activity-card" role="dialog" aria-modal="false" aria-label="Forest activity">
        <header className="activity-card__head">
          <div>
            <div className="eyebrow">FOREST ACTIVITY</div>
            <div className="activity-card__title">
              <span
                className={`status-dot ${
                  counts.running > 0 ? 'is-live' : counts.queued > 0 ? 'is-warn' : 'is-done'
                }`}
                aria-hidden="true"
              />
              {activeCount > 0 ? `${activeCount} in flight` : 'Nothing in flight'}
            </div>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <CloseIcon size={16} />
          </button>
        </header>

        <div className="activity-counts" aria-label="Forest node totals">
          <span>
            <span className="status-dot is-live" aria-hidden="true" /> {counts.running} working
          </span>
          <span>
            <span className="status-dot is-warn" aria-hidden="true" /> {counts.queued} queued
          </span>
          <span>{counts.done} done</span>
          {counts.error > 0 && <span className="is-error">{counts.error} failed</span>}
          {counts.cancelled > 0 && <span>{counts.cancelled} stopped</span>}
        </div>

        <section className="activity-section">
          <div className="activity-section__label">
            <span>IN FLIGHT</span>
            <span>{active.length}</span>
          </div>
          {active.length === 0 ? (
            <p className="activity-empty">
              Nothing is running right now. Start a task below, or pick a tree to read its results.
            </p>
          ) : (
            <div className="activity-list">
              {active.map((node) => (
                <ActivityRow
                  key={node.id}
                  node={node}
                  sessionTitle={sessionTitles.get(node.sessionId) ?? 'Unassigned session'}
                  onSelect={() => onSelectSession(node.sessionId)}
                />
              ))}
            </div>
          )}
        </section>

        <section className="activity-section">
          <div className="activity-section__label">
            <span>LATEST RESULTS</span>
            <span>{recent.length}</span>
          </div>
          {recent.length === 0 ? (
            <p className="activity-empty">Results will show up here as tasks finish.</p>
          ) : (
            <div className="activity-list">
              {recent.map((node) => (
                <ActivityRow
                  key={node.id}
                  node={node}
                  sessionTitle={sessionTitles.get(node.sessionId) ?? 'Unassigned session'}
                  onSelect={() => onSelectSession(node.sessionId)}
                />
              ))}
            </div>
          )}
        </section>
      </aside>
    </div>
  )
}
