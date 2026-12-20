import { useEffect, useMemo, useRef, useState } from 'react'
import type { SessionRecord, TaskNode } from '../../shared/types'
import { statusDotClass, summarizeTreeStatus } from '../lib/format'
import { ArchiveIcon, EditIcon } from './Icons'

interface TreeSwitcherProps {
  sessions: SessionRecord[]
  nodes: TaskNode[]
  selectedSessionId: string | null
  onSelectSession: (sessionId: string | null) => void
  archivedCount: number
  onArchiveSession: (session: SessionRecord) => void
  onRenameSession: (session: SessionRecord) => void
  onShowArchived: () => void
}

/** Compact tree dropdown that lives in the desktop top bar. */
export function TreeSwitcher({
  sessions,
  nodes,
  selectedSessionId,
  onSelectSession,
  onArchiveSession,
  onRenameSession,
}: TreeSwitcherProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const countBySession = useMemo(() => {
    const counts = new Map<string, number>()
    for (const node of nodes) {
      counts.set(node.sessionId, (counts.get(node.sessionId) ?? 0) + 1)
    }
    return counts
  }, [nodes])
  const statusBySession = useMemo(() => {
    const statuses = new Map<string, ReturnType<typeof summarizeTreeStatus>>()
    const nodesBySession = new Map<string, TaskNode[]>()
    for (const node of nodes) {
      const list = nodesBySession.get(node.sessionId) ?? []
      list.push(node)
      nodesBySession.set(node.sessionId, list)
    }
    for (const session of sessions) {
      statuses.set(session.id, summarizeTreeStatus(nodesBySession.get(session.id) ?? []))
    }
    return statuses
  }, [nodes, sessions])

  const currentIndex = sessions.findIndex((session) => session.id === selectedSessionId)
  const current = currentIndex >= 0 ? sessions[currentIndex] : undefined
  const count = current ? countBySession.get(current.id) ?? 0 : 0
  const currentStatus = current ? statusBySession.get(current.id) : undefined

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!current) return null
  const total = sessions.length

  return (
    <div className="tree-switcher" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="tree-switcher__trigger"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Current tree: ${current.title}. Switch tree`}
        title={current.title}
      >
        <span className="tree-switcher__title">{current.title}</span>
        {currentStatus && currentStatus.running > 0 && (
          <span className="tree-switcher__working" title={currentStatus.label}>
            <span className="status-dot is-live" aria-hidden="true" />
            {currentStatus.label}
          </span>
        )}
        <span className="tree-switcher__count">{count}</span>
        <svg
          className="tree-switcher__chevron"
          width="10"
          height="10"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m5 7.5 5 5 5-5" />
        </svg>
      </button>

      {open && (
        <div className="tree-switcher__menu">
          <div className="tree-switcher__menu-head">
            <span>Switch tree</span>
            <span className="tree-switcher__menu-count">
              {total} {total === 1 ? 'tree' : 'trees'}
            </span>
          </div>
          <div className="tree-switcher__list" role="listbox" aria-label="Trees">
            {sessions.map((session, index) => {
              const sessionStatus = statusBySession.get(session.id)
              const sessionCount = countBySession.get(session.id) ?? 0
              const active = session.id === selectedSessionId
              return (
                <div
                  key={session.id}
                  className={`tree-switcher__row ${active ? 'is-active' : ''}`}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`tree-switcher__option ${active ? 'is-active' : ''}`}
                    aria-label={`Tree ${index + 1} of ${total}: ${session.title}`}
                    onClick={() => {
                      setOpen(false)
                      onSelectSession(session.id)
                    }}
                  >
                    <span className="tree-switcher__index">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="tree-switcher__option-body">
                      <span className="tree-switcher__option-title">{session.title}</span>
                      <span className="tree-switcher__option-meta">
                        {sessionStatus?.status && (
                          <>
                            <span
                              className={`status-dot ${statusDotClass(sessionStatus.status)}`}
                              aria-hidden="true"
                            />
                            <span>{sessionStatus.label}</span>
                            <span className="tree-switcher__dot">·</span>
                          </>
                        )}
                        <span>
                          {sessionCount} {sessionCount === 1 ? 'node' : 'nodes'}
                        </span>
                      </span>
                    </span>
                    {active && (
                      <span className="tree-switcher__check" aria-hidden="true">
                        ✓
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="tree-switcher__rename"
                    aria-label={`Rename tree ${session.title}`}
                    title="Rename tree"
                    onClick={() => {
                      setOpen(false)
                      onRenameSession(session)
                    }}
                  >
                    <EditIcon size={12} />
                  </button>
                  <button
                    type="button"
                    className="tree-switcher__archive"
                    aria-label={`Archive tree ${session.title}`}
                    title="Archive tree"
                    onClick={() => {
                      setOpen(false)
                      onArchiveSession(session)
                    }}
                  >
                    <ArchiveIcon size={12} />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {currentStatus?.status
          ? `${current.title}: ${currentStatus.label}`
          : `${current.title}: no nodes yet`}
      </span>
    </div>
  )
}
