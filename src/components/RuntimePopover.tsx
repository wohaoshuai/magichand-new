import { useEffect } from 'react'
import type { ForestState } from '../../shared/types'
import { CloseIcon } from './Icons'
import { TextSizeControl } from './TextSizeControl'

interface RuntimePopoverProps {
  state: ForestState
  connection: 'connecting' | 'connected' | 'reconnecting'
  onClose: () => void
  textScale: number
  canDecreaseTextSize: boolean
  canIncreaseTextSize: boolean
  onTextScaleStep: (direction: -1 | 1) => void
}

function shortenHome(value: string): string {
  return value.replace(/^\/home\/[^/]+/, '~')
}

export function RuntimePopover({
  state,
  connection,
  onClose,
  textScale,
  canDecreaseTextSize,
  canIncreaseTextSize,
  onTextScaleStep,
}: RuntimePopoverProps) {
  const { runtime } = state
  const live = runtime.mode === 'live'

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="runtime-layer">
      <button
        type="button"
        className="runtime-catcher"
        aria-label="Close runtime information"
        onClick={onClose}
      />
      <aside className="runtime-card" role="dialog" aria-modal="false" aria-label="Runtime">
        <header className="runtime-card__head">
          <div>
            <div className="eyebrow">RUNTIME</div>
            <div className="runtime-card__title">
              <span
                className={`status-dot ${
                  runtime.status === 'error'
                    ? 'is-error'
                    : live
                      ? 'is-live'
                      : 'is-demo'
                }`}
              />
              {runtime.label}
            </div>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <CloseIcon size={16} />
          </button>
        </header>

        <dl className="runtime-grid">
          <div>
            <dt>Mode</dt>
            <dd>{live ? 'Live DSH SDK' : 'Local demo'}</dd>
          </div>
          <div>
            <dt>Connection</dt>
            <dd>
              {connection === 'reconnecting' ? 'Reconnecting' : runtime.status === 'error' ? 'Offline' : 'Ready'}
            </dd>
          </div>
          <div>
            <dt>Model</dt>
            <dd>
              {runtime.provider} / {runtime.model}
            </dd>
          </div>
          <div>
            <dt>Sessions</dt>
            <dd>
              {state.sessions.length} trees · {state.nodes.length} nodes
            </dd>
          </div>
          <div className="runtime-grid__wide">
            <dt>Workspace</dt>
            <dd title={runtime.cwd}>{shortenHome(runtime.cwd)}</dd>
          </div>
          {live && runtime.pendingApprovals.length > 0 && (
            <div className="runtime-grid__wide">
              <dt>Waiting for approval</dt>
              <dd>{runtime.pendingApprovals.length} request(s)</dd>
            </div>
          )}
        </dl>

        <div className="runtime-text-size">
          <div>
            <div className="eyebrow">TEXT SIZE</div>
            <p className="runtime-text-size__hint">Adjust reading size across the map.</p>
          </div>
          <TextSizeControl
            scale={textScale}
            canDecrease={canDecreaseTextSize}
            canIncrease={canIncreaseTextSize}
            onStep={onTextScaleStep}
            showValue
          />
        </div>

        {runtime.error && <p className="runtime-card__note is-error">{runtime.error}</p>}
        <p className="runtime-card__note">
          {live
            ? 'A tree is a shared map of prompts, human notes, and agent results in one DSH session. Continuing a tree keeps the session; a new tree starts a separate DSH session.'
            : 'Prompts are simulated locally. Set MAGICHAND_MODE=live and restart to send tasks to the local DSH SDK.'}
        </p>
        <a className="runtime-card__manage" href="/__gate">
          <span>Password &amp; access</span>
          <span aria-hidden="true">→</span>
        </a>
      </aside>
    </div>
  )
}
