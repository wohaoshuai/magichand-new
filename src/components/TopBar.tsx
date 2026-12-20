import type { RuntimeInfo } from '../../shared/types'
import type { ConnectionStatus } from '../hooks/useForest'

interface TopBarProps {
  runtime: RuntimeInfo
  connection: ConnectionStatus
  selectedSessionId: string | null
  hasSessions: boolean
  onNewTask: () => void
  onRuntime: () => void
  onShowIndex: () => void
  onShowTasks: () => void
}

function runtimeDot(runtime: RuntimeInfo, connection: ConnectionStatus): string {
  if (connection === 'reconnecting') return 'is-warn'
  if (runtime.status === 'error') return 'is-error'
  if (runtime.mode === 'demo') return 'is-demo'
  return 'is-live'
}

export function TopBar({
  runtime,
  connection,
  selectedSessionId,
  hasSessions,
  onNewTask,
  onRuntime,
  onShowIndex,
  onShowTasks,
}: TopBarProps) {
  const inTree = selectedSessionId !== null
  return (
    <header className="topbar" aria-label="Magic Hand navigation">
      <div className="topbar__left">
        <button type="button" className="link-button" onClick={onNewTask}>
          New task
        </button>
        <button
          type="button"
          className="link-button link-button--runtime"
          onClick={onRuntime}
          aria-haspopup="dialog"
        >
          <span className={`status-dot ${runtimeDot(runtime, connection)}`} aria-hidden="true" />
          Runtime
        </button>
      </div>

      <button type="button" className="brand" onClick={onShowIndex} aria-label="Go to forest index">
        <span className="brand__name">Magic Hand</span>
        <span className="brand__sub">prompt forest</span>
      </button>

      <nav className="topbar__right" aria-label="View">
        <button
          type="button"
          className="link-button"
          onClick={onShowTasks}
          disabled={!hasSessions}
          aria-pressed={inTree}
        >
          Tasks
        </button>
        <button
          type="button"
          className={`top-index ${inTree ? '' : 'is-active'}`}
          onClick={onShowIndex}
        >
          Forest
        </button>
      </nav>
    </header>
  )
}
