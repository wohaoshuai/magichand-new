import { useState } from 'react'
import type { ApprovalRequest, ForestState } from '../../shared/types'
import { CloseIcon, WarningIcon } from './Icons'

interface NoticeStackProps {
  runtime: ForestState['runtime']
  sessions: ForestState['sessions']
  toast: string | null
  onDismissToast: () => void
  onDecide: (
    id: string,
    decision: 'allowed-once' | 'rejected' | 'cancelled',
  ) => Promise<void>
}

function ApprovalNotice({
  approval,
  sessionTitle,
  onDecide,
}: {
  approval: ApprovalRequest
  sessionTitle: string
  onDecide: NoticeStackProps['onDecide']
}) {
  const [busy, setBusy] = useState(false)
  const decide = async (decision: 'allowed-once' | 'rejected') => {
    if (busy) return
    setBusy(true)
    try {
      await onDecide(approval.id, decision)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="approval-notice" role="alert">
      <div className="approval-notice__icon">
        <WarningIcon size={17} />
      </div>
      <div className="approval-notice__body">
        <div className="approval-notice__title">Approval required</div>
        <p className="approval-notice__reason">
          <strong>{approval.toolName}</strong> · {sessionTitle}
          <br />
          {approval.reason}
        </p>
        <div className="approval-notice__actions">
          <button
            type="button"
            className="approval-button approval-button--allow"
            disabled={busy}
            onClick={() => void decide('allowed-once')}
          >
            Allow once
          </button>
          <button
            type="button"
            className="approval-button"
            disabled={busy}
            onClick={() => void decide('rejected')}
          >
            Reject
          </button>
        </div>
      </div>
    </div>
  )
}

export function NoticeStack({
  runtime,
  sessions,
  toast,
  onDismissToast,
  onDecide,
}: NoticeStackProps) {
  const approval = runtime.pendingApprovals[0]
  if (!approval && !toast) return null
  const session = sessions.find((item) => item.dshSessionId === approval?.sessionId)
  return (
    <div className="notice-stack">
      {approval && (
        <ApprovalNotice
          approval={approval}
          sessionTitle={session?.title ?? 'DSH session'}
          onDecide={onDecide}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          <button type="button" className="toast__close" onClick={onDismissToast} aria-label="Dismiss">
            <CloseIcon size={14} />
          </button>
        </div>
      )}
    </div>
  )
}
