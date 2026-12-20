import { useEffect, useMemo, useRef, useState } from 'react'
import { useModalDismiss } from '../hooks/useModalDismiss'
import type { ForestState, SessionRecord, TaskNode } from '../../shared/types'
import {
  formatRelative,
  latestTask,
  statusDotClass,
  statusLabel,
} from '../lib/format'
import { partitionForest, sessionHasActiveNodes } from '../lib/archive'
import { ArchiveIcon, CloseIcon, EditIcon, RestoreIcon } from './Icons'
import '../archive-panel.css'

interface ArchivePanelProps {
  state: ForestState
  onClose: () => void
  onRestore: (session: SessionRecord) => Promise<boolean>
  onRename: (session: SessionRecord) => void
}

interface ArchivedRowProps {
  session: SessionRecord
  nodes: TaskNode[]
  restoring: boolean
  onRestore: () => void
  onRename: () => void
}

function ArchivedRow({ session, nodes, restoring, onRestore, onRename }: ArchivedRowProps) {
  const latest = latestTask(nodes)
  const running = nodes.filter((node) => node.status === 'running').length
  const queued = nodes.filter((node) => node.status === 'queued').length
  const hasActive = sessionHasActiveNodes(nodes)

  return (
    <li className="archive-row">
      <div className="archive-row__body">
        <div className="archive-row__title">{session.title}</div>
        <div className="archive-row__meta">
          {latest && (
            <>
              <span className={`status-dot ${statusDotClass(latest.status)}`} aria-hidden="true" />
              <span>{statusLabel(latest.status)}</span>
              <span className="archive-row__dot">·</span>
            </>
          )}
          <span>
            {nodes.length} {nodes.length === 1 ? 'node' : 'nodes'}
          </span>
          <span className="archive-row__dot">·</span>
          <span>archived {session.archivedAt ? formatRelative(session.archivedAt) : 'recently'}</span>
        </div>
        {hasActive && (
          <p className="archive-row__note">
            {running > 0 && `${running} running ${running === 1 ? 'task finishes' : 'tasks finish'} in the background.`}
            {running > 0 && queued > 0 ? ' ' : ''}
            {queued > 0 && `${queued} queued ${queued === 1 ? 'node resumes' : 'nodes resume'} after restore.`}
          </p>
        )}
      </div>
      <div className="archive-row__actions">
        <button
          type="button"
          className="archive-row__rename"
          onClick={onRename}
          disabled={restoring}
          aria-label={`Rename tree ${session.title}`}
          title="Rename tree"
        >
          <EditIcon size={13} />
        </button>
        <button
          type="button"
          className="archive-row__restore"
          onClick={onRestore}
          disabled={restoring}
          aria-label={`Restore tree ${session.title}`}
        >
          <RestoreIcon size={13} />
          {restoring ? 'Restoring…' : 'Restore'}
        </button>
      </div>
    </li>
  )
}

export function ArchivePanel({ state, onClose, onRestore, onRename }: ArchivePanelProps) {
  const cardRef = useRef<HTMLElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const { closing, requestClose } = useModalDismiss(onClose)
  const { archivedSessions, archivedNodes } = useMemo(() => partitionForest(state), [state])

  const nodesBySession = useMemo(() => {
    const groups = new Map<string, TaskNode[]>()
    for (const node of archivedNodes) {
      const list = groups.get(node.sessionId) ?? []
      list.push(node)
      groups.set(node.sessionId, list)
    }
    return groups
  }, [archivedNodes])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        requestClose()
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
  }, [requestClose])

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

  const handleRestore = async (session: SessionRecord) => {
    if (restoringId) return
    setRestoringId(session.id)
    try {
      await onRestore(session)
    } finally {
      setRestoringId(null)
    }
  }

  return (
    <div className={`archive-layer${closing ? ' is-closing' : ''}`}>
      <button
        type="button"
        className="archive-catcher"
        aria-label="Close archived trees"
        onClick={requestClose}
      />
      <aside
        ref={cardRef}
        className="archive-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="archive-dialog-title"
        tabIndex={-1}
      >
        <header className="archive-card__head">
          <div>
            <div className="eyebrow">ARCHIVED TREES</div>
            <div className="archive-card__title" id="archive-dialog-title">
              <ArchiveIcon size={16} />
              {archivedSessions.length === 0
                ? 'No archived trees'
                : `${archivedSessions.length} archived ${archivedSessions.length === 1 ? 'tree' : 'trees'}`}
            </div>
          </div>
          <button type="button" className="icon-button" onClick={requestClose} aria-label="Close">
            <CloseIcon size={16} />
          </button>
        </header>

        {archivedSessions.length === 0 ? (
          <div className="archive-empty">
            <p>
              Archive any tree from the forest index or the tree switcher. Archived trees keep all of
              their nodes and can be restored at any time.
            </p>
          </div>
        ) : (
          <>
            <p className="archive-hint">
              Archived trees are hidden from the forest, activity, and mindmap. Restore one to bring
              it back exactly where it was.
            </p>
            <ul className="archive-list">
              {archivedSessions.map((session) => (
                <ArchivedRow
                  key={session.id}
                  session={session}
                  nodes={nodesBySession.get(session.id) ?? []}
                  restoring={restoringId === session.id}
                  onRestore={() => void handleRestore(session)}
                  onRename={() => onRename(session)}
                />
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  )
}
