import type { RuntimeInfo } from '../../shared/types'
import type { ConnectionStatus } from '../hooks/useForest'
import { TextSizeControl } from './TextSizeControl'

interface TopBarProps {
  runtime: RuntimeInfo
  connection: ConnectionStatus
  selectedSessionId: string | null
  hasSessions: boolean
  activeCount: number
  onNewTask: () => void
  onRuntime: () => void
  onActivity: () => void
  onShowIndex: () => void
  onShowTasks: () => void
  textScale: number
  canDecreaseTextSize: boolean
  canIncreaseTextSize: boolean
  onTextScaleStep: (direction: -1 | 1) => void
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
  activeCount,
  onNewTask,
  onRuntime,
  onActivity,
  onShowIndex,
  onShowTasks,
  textScale,
  canDecreaseTextSize,
  canIncreaseTextSize,
  onTextScaleStep,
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
        <button
          type="button"
          className="link-button link-button--activity"
          onClick={onActivity}
          aria-haspopup="dialog"
          aria-label={`Forest activity, ${activeCount} work nodes in flight`}
        >
          <span className={`status-dot ${activeCount > 0 ? 'is-live' : ''}`} aria-hidden="true" />
          Activity
          {activeCount > 0 && <span className="topbar-count">{activeCount}</span>}
        </button>
        <TextSizeControl
          className="text-size--topbar"
          scale={textScale}
          canDecrease={canDecreaseTextSize}
          canIncrease={canIncreaseTextSize}
          onStep={onTextScaleStep}
          showValue
        />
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
