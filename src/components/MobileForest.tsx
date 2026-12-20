import type { ForestState, TaskNode } from '../../shared/types'
import { formatRelative, statusLabel, todoSummary } from '../lib/format'
import { TaskArt } from './TaskArt'

interface MobileForestProps {
  state: ForestState
  selectedSessionId: string | null
  onSelectSession: (sessionId: string | null) => void
  onOpenTask: (node: TaskNode, rect: DOMRect) => void
  blurred: boolean
}

export function MobileForest({
  state,
  selectedSessionId,
  onSelectSession,
  onOpenTask,
  blurred,
}: MobileForestProps) {
  const sessions = state.sessions
  const active = sessions.find((session) => session.id === selectedSessionId)
  const activeIndex = active ? sessions.findIndex((session) => session.id === active.id) : -1
  const tasks = active ? state.nodes.filter((node) => node.sessionId === active.id) : []

  return (
    <main className={`mobile-forest ${blurred ? 'is-blurred' : ''}`}>
      <nav className="mobile-tabs" aria-label="Trees">
        <button
          type="button"
          className={`mobile-tab ${selectedSessionId === null ? 'is-active' : ''}`}
          onClick={() => onSelectSession(null)}
        >
          Forest <span>{state.nodes.length}</span>
        </button>
        {sessions.map((session) => {
          const count = state.nodes.filter((node) => node.sessionId === session.id).length
          return (
            <button
              key={session.id}
              type="button"
              className={`mobile-tab ${selectedSessionId === session.id ? 'is-active' : ''}`}
              onClick={() => onSelectSession(session.id)}
            >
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
              {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
            </div>
          </header>
          {tasks.length === 0 ? (
            <p className="mobile-empty">No tasks yet. Start one below.</p>
          ) : (
            <div className="mobile-tasks">
              {tasks.map((node, index) => {
                const dot = node.status === 'running' || node.status === 'queued' ? 'is-live' : node.status === 'error' ? 'is-error' : 'is-done'
                return (
                  <button
                    key={node.id}
                    type="button"
                    className="mobile-task"
                    onClick={(event) => {
                      const plate = event.currentTarget.querySelector('.mobile-task__plate')
                      if (plate) onOpenTask(node, plate.getBoundingClientRect())
                    }}
                  >
                    <span className="mobile-task__plate">
                      <TaskArt node={node} index={index} variant="card" />
                      {node.status === 'running' && <span className="task-scan" aria-hidden="true" />}
                    </span>
                    <span className="mobile-task__meta">
                      <span className={`status-dot ${dot}`} aria-hidden="true" />
                      <span>{statusLabel(node.status)}</span>
                      <span>{formatRelative(node.updatedAt)}</span>
                      {node.todos.length > 0 && <span>{todoSummary(node)} steps</span>}
                    </span>
                    <span className="mobile-task__title">{node.title}</span>
                    <span className="mobile-task__parent">
                      {node.parentId ? '↳ Inherits previous task' : 'Root task'}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      ) : (
        <section className="mobile-forest__index" aria-label="Forest index">
          {sessions.length === 0 ? (
            <div className="mobile-empty-block">
              <div className="eyebrow">EMPTY FOREST</div>
              <h1>Grow the first tree.</h1>
              <p>Write a task below. A tree is one DSH session; its tasks are prompts that continue the same context.</p>
            </div>
          ) : (
            <>
              <header className="mobile-tree__head">
                <div>
                  <div className="eyebrow">FOREST INDEX</div>
                  <h1>{sessions.length} {sessions.length === 1 ? 'tree' : 'trees'}</h1>
                </div>
                <div className="mobile-tree__count">{state.nodes.length} tasks</div>
              </header>
              <div className="mobile-session-list">
                {sessions.map((session, index) => {
                  const nodes = state.nodes.filter((node) => node.sessionId === session.id)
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
                          {nodes.length} {nodes.length === 1 ? 'task' : 'tasks'} · {formatRelative(session.updatedAt)}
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
