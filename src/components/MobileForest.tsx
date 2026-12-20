import type { ForestState, TaskNode } from '../../shared/types'
import {
  countTasks,
  formatRelative,
  latestTask,
  statusDotClass,
  statusLabel,
  taskPreview,
} from '../lib/format'
import { stripMarkdown } from '../../shared/title'
import { TaskArt } from './TaskArt'
import { TaskSummary } from './TaskSummary'

interface MobileForestProps {
  state: ForestState
  selectedSessionId: string | null
  onSelectSession: (sessionId: string | null) => void
  onOpenTask: (node: TaskNode, rect: DOMRect) => void
  onActivity: () => void
  blurred: boolean
}

export function MobileForest({
  state,
  selectedSessionId,
  onSelectSession,
  onOpenTask,
  onActivity,
  blurred,
}: MobileForestProps) {
  const sessions = state.sessions
  const active = sessions.find((session) => session.id === selectedSessionId)
  const activeIndex = active ? sessions.findIndex((session) => session.id === active.id) : -1
  const tasks = active ? state.nodes.filter((node) => node.sessionId === active.id) : []
  const counts = countTasks(state.nodes)
  const activeCount = counts.running + counts.queued
  const latestBySession = new Map<string, TaskNode>()
  for (const session of sessions) {
    const latest = latestTask(state.nodes.filter((node) => node.sessionId === session.id))
    if (latest) latestBySession.set(session.id, latest)
  }

  return (
    <main className={`mobile-forest ${blurred ? 'is-blurred' : ''}`}>
      <nav className="mobile-tabs" aria-label="Views">
        <button
          type="button"
          className={`mobile-tab ${selectedSessionId === null ? 'is-active' : ''}`}
          onClick={() => onSelectSession(null)}
        >
          {activeCount > 0 && (
            <span className="status-dot mobile-tab__dot is-live" aria-hidden="true" />
          )}
          Forest <span>{state.nodes.length}</span>
        </button>
        <button
          type="button"
          className="mobile-tab mobile-tab--activity"
          onClick={onActivity}
          aria-haspopup="dialog"
        >
          <span
            className={`status-dot mobile-tab__dot ${activeCount > 0 ? 'is-live' : ''}`}
            aria-hidden="true"
          />
          Activity
          {activeCount > 0 && <span>{activeCount}</span>}
        </button>
        {sessions.map((session) => {
          const count = state.nodes.filter((node) => node.sessionId === session.id).length
          const latest = latestBySession.get(session.id)
          return (
            <button
              key={session.id}
              type="button"
              className={`mobile-tab ${selectedSessionId === session.id ? 'is-active' : ''}`}
              onClick={() => onSelectSession(session.id)}
            >
              {latest &&
                (latest.status === 'running' ||
                  latest.status === 'queued' ||
                  latest.status === 'error') && (
                  <span
                    className={`status-dot mobile-tab__dot ${statusDotClass(latest.status)}`}
                    aria-hidden="true"
                  />
                )}
              {session.title} <span>{count}</span>
            </button>
          )
        })}
      </nav>

      {active ? (
        <section className="mobile-tree" aria-label={active.title}>
          <header className="mobile-tree__head">
            <div>
              <div className="eyebrow">TREE {String(activeIndex + 1).padStart(2, '0')}</div>
              <h1>{active.title}</h1>
            </div>
            <div className="mobile-tree__count">
              {tasks.length} {tasks.length === 1 ? 'node' : 'nodes'}
            </div>
          </header>
          {tasks.length === 0 ? (
            <p className="mobile-empty">No nodes yet. Start one below.</p>
          ) : (
            <div className="mobile-tasks">
              {tasks.map((node, index) => (
                <button
                  key={node.id}
                  type="button"
                  className={`mobile-task status-${node.status}`}
                  onClick={(event) => {
                    const plate = event.currentTarget.querySelector('.mobile-task__plate')
                    if (plate) onOpenTask(node, plate.getBoundingClientRect())
                  }}
                >
                  <span className="mobile-task__plate">
                    <TaskArt node={node} index={index} variant="card" />
                    <TaskSummary node={node} index={index} />
                  </span>
                  <span className="mobile-task__meta">
                    <span>{formatRelative(node.updatedAt)}</span>
                    <span>
                      {node.kind === 'artifact'
                        ? 'result node'
                        : node.kind === 'note'
                          ? node.parentId
                            ? '↳ human note'
                            : 'human note'
                          : node.parentId
                            ? '↳ continues previous'
                            : 'root task'}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="mobile-forest__index" aria-label="Forest index">
          {sessions.length === 0 ? (
            <div className="mobile-empty-block">
              <div className="eyebrow">EMPTY FOREST</div>
              <h1>Grow the first tree.</h1>
              <p>Write a task below. A tree is one DSH session shared by prompts, human notes, and agent results.</p>
            </div>
          ) : (
            <>
              <header className="mobile-tree__head">
                <div>
                  <div className="eyebrow">FOREST INDEX</div>
                  <h1>{sessions.length} {sessions.length === 1 ? 'tree' : 'trees'}</h1>
                </div>
                <div className="mobile-tree__count">{state.nodes.length} nodes</div>
              </header>
              <div className="mobile-forest__stats" aria-hidden="true">
                <span>
                  <span className="status-dot is-live" aria-hidden="true" /> {counts.running} working
                </span>
                <span>
                  <span className="status-dot is-warn" aria-hidden="true" /> {counts.queued} queued
                </span>
                <span>{counts.done} done</span>
                {counts.error > 0 && <span className="is-error">{counts.error} failed</span>}
              </div>
              <div className="mobile-session-list">
                {sessions.map((session, index) => {
                  const nodes = state.nodes.filter((node) => node.sessionId === session.id)
                  const latest = latestBySession.get(session.id)
                  const activeNode = latest?.status === 'running' || latest?.status === 'queued'
                  const snippet = latest
                    ? activeNode
                      ? stripMarkdown(latest.prompt)
                      : taskPreview(latest).text
                    : 'No nodes yet'
                  return (
                    <button
                      key={session.id}
                      type="button"
                      className="mobile-session-row"
                      onClick={() => onSelectSession(session.id)}
                    >
                      <span className="mobile-session-row__index">{String(index + 1).padStart(2, '0')}</span>
                      <span className="mobile-session-row__body">
                        <span className="mobile-session-row__title">{session.title}</span>
                        <span className="mobile-session-row__meta">
                          {nodes.length} {nodes.length === 1 ? 'node' : 'nodes'} · {formatRelative(session.updatedAt)}
                        </span>
                        <span className="mobile-session-row__summary">
                          {latest ? (
                            <>
                              <span
                                className={`status-dot ${statusDotClass(latest.status)}`}
                                aria-hidden="true"
                              />
                              <span
                                className={`mobile-session-row__summary-label mobile-session-row__summary-label--${latest.status}`}
                              >
                                {statusLabel(latest.status)}
                              </span>
                              <span className="mobile-session-row__snippet">{snippet}</span>
                            </>
                          ) : (
                            <span className="mobile-session-row__snippet">No nodes yet</span>
                          )}
                        </span>
                      </span>
                      <span className="mobile-session-row__arrow" aria-hidden="true">→</span>
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </section>
      )}
    </main>
  )
}
