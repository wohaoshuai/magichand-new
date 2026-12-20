import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  completionCounts,
  type CompletionAlert,
  type CompletionItem,
  type CompletionStatus,
} from '../lib/completions'
import { formatRelative, statusDotClass } from '../lib/format'
import { useModalDismiss } from '../hooks/useModalDismiss'
import { CheckIcon, CloseIcon } from './Icons'
import '../completions.css'

type CompletionFilter = 'all' | CompletionStatus

const FILTERS: Array<{ value: CompletionFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'done', label: 'Done' },
  { value: 'error', label: 'Failed' },
  { value: 'cancelled', label: 'Stopped' },
]

interface CompletionCenterProps {
  items: CompletionItem[]
  unseenKeys: Set<string>
  selectedSessionId: string | null
  onClose: () => void
  onOpenNode: (item: CompletionItem, rect: DOMRect) => void
  onFocusNode: (item: CompletionItem) => void
}

function CompletionRow({
  item,
  fresh,
  currentTree,
  onSelect,
  onFocus,
}: {
  item: CompletionItem
  fresh: boolean
  currentTree: boolean
  onSelect: (rect: DOMRect) => void
  onFocus: () => void
}) {
  return (
    <div className={`completion-row completion-row--${item.status}${fresh ? ' is-new' : ''}`}>
      <button
        type="button"
        className="completion-row__main"
        onClick={(event) => onSelect(event.currentTarget.getBoundingClientRect())}
        aria-label={`${fresh ? 'New. ' : ''}${item.statusLabel} in ${item.sessionTitle}. ${item.title}. Open node.`}
      >
        <span className="completion-row__top">
          <span className={`completion-row__status completion-row__status--${item.status}`}>
            <span className={`status-dot ${statusDotClass(item.status)}`} aria-hidden="true" />
            <span>{item.statusLabel}</span>
            {fresh && <span className="completion-row__new">NEW</span>}
          </span>
          <span className="completion-row__session" title={item.sessionTitle}>
            {item.sessionTitle}
          </span>
        </span>
        <span className="completion-row__title">{item.title}</span>
        <span className={`completion-row__detail completion-row__detail--${item.status}`}>
          {item.detail}
        </span>
      </button>
      <div className="completion-row__foot">
        <span>{formatRelative(item.iso)}</span>
        <span className="completion-row__switch">
          {currentTree ? 'open node →' : 'jump to tree →'}
        </span>
        <button
          type="button"
          className="completion-row__focus"
          onClick={onFocus}
          aria-label={`Focus ${item.title} on the map`}
          title="Move the camera to this node"
        >
          Focus
        </button>
      </div>
    </div>
  )
}

export function CompletionCenter({
  items,
  unseenKeys,
  selectedSessionId,
  onClose,
  onOpenNode,
  onFocusNode,
}: CompletionCenterProps) {
  const cardRef = useRef<HTMLElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const [filter, setFilter] = useState<CompletionFilter>('all')
  const { closing, requestClose } = useModalDismiss(onClose)

  const counts = useMemo(() => completionCounts(items), [items])
  const unseenCount = useMemo(
    () => items.filter((item) => unseenKeys.has(item.key)).length,
    [items, unseenKeys],
  )

  const visible = useMemo(
    () => (filter === 'all' ? items : items.filter((item) => item.status === filter)),
    [filter, items],
  )
  const fresh = useMemo(
    () => visible.filter((item) => unseenKeys.has(item.key)),
    [unseenKeys, visible],
  )
  const earlier = useMemo(
    () => visible.filter((item) => !unseenKeys.has(item.key)),
    [unseenKeys, visible],
  )

  useEffect(() => {
    if (filter !== 'all' && counts[filter] === 0) setFilter('all')
  }, [counts, filter])

  // Modal keyboard handling: Escape closes, Tab cycles inside the card.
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

  // Move focus into the dialog, remember the trigger, and lock background scroll.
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

  // Stay clear of the composer just like the Activity panel does.
  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    const composer = document.querySelector<HTMLElement>('.composer-wrap')
    const updateBounds = () => {
      const cardTop = card.getBoundingClientRect().top
      const composerTop = composer?.getBoundingClientRect().top ?? window.innerHeight
      const bottomLimit = Math.min(composerTop, window.innerHeight) - 12
      card.style.setProperty(
        '--completion-max-height',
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
  }, [])

  const select = useCallback(
    (item: CompletionItem, rect: DOMRect) => onOpenNode(item, rect),
    [onOpenNode],
  )

  return (
    <div className={`completion-layer${closing ? ' is-closing' : ''}`}>
      <button
        type="button"
        className="completion-catcher"
        aria-label="Close finished tasks"
        onClick={requestClose}
      />
      <aside
        ref={cardRef}
        className="completion-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="completion-dialog-title"
        tabIndex={-1}
      >
        <header className="completion-card__head">
          <div>
            <div className="eyebrow">FINISHED ACROSS TREES</div>
            <div className="completion-card__title" id="completion-dialog-title">
              <span
                className={`status-dot ${unseenCount > 0 ? 'is-done' : counts.error > 0 ? 'is-error' : ''}`}
                aria-hidden="true"
              />
              {unseenCount > 0
                ? `${unseenCount} new ${unseenCount === 1 ? 'result' : 'results'}`
                : items.length > 0
                  ? `${items.length} finished ${items.length === 1 ? 'node' : 'nodes'}`
                  : 'Nothing finished yet'}
            </div>
          </div>
          <button type="button" className="icon-button" onClick={requestClose} aria-label="Close">
            <CloseIcon size={16} />
          </button>
        </header>

        <p className="completion-card__hint">
          Finished tasks from every tree collect here, including work completed while you were in
          another tree. Open one to jump straight to its node.
        </p>

        <div className="completion-counts" aria-label="Finished node totals">
          <span className="is-new">
            <span className="completion-counts__dot" aria-hidden="true" /> {unseenCount} new
          </span>
          <span>
            <span className="status-dot is-done" aria-hidden="true" /> {counts.done} done
          </span>
          {counts.error > 0 && (
            <span className="is-error">
              <span className="status-dot is-error" aria-hidden="true" /> {counts.error} failed
            </span>
          )}
          {counts.cancelled > 0 && (
            <span>
              <span className="status-dot" aria-hidden="true" /> {counts.cancelled} stopped
            </span>
          )}
        </div>

        {items.length > 0 && (
          <div className="completion-filters" role="group" aria-label="Filter finished nodes">
            {FILTERS.filter(
              (entry) =>
                entry.value === 'all' ||
                counts[entry.value] > 0,
            ).map((entry) => {
              const total = entry.value === 'all' ? items.length : counts[entry.value]
              return (
                <button
                  key={entry.value}
                  type="button"
                  className="completion-filter"
                  aria-pressed={filter === entry.value}
                  onClick={() => setFilter(entry.value)}
                >
                  {entry.label}
                  <span className="completion-filter__count">{total}</span>
                </button>
              )
            })}
          </div>
        )}

        <div className="completion-body">
          {items.length === 0 ? (
            <p className="completion-empty">
              When a task, note, or result table reaches a final state in any tree, it will show up
              here so a finish never gets lost in another tree.
            </p>
          ) : visible.length === 0 ? (
            <p className="completion-empty">
              No {FILTERS.find((entry) => entry.value === filter)?.label.toLowerCase() ?? ''} results
              yet.
            </p>
          ) : (
            <>
              {fresh.length > 0 && (
                <section className="completion-section" aria-label="New finished nodes">
                  <div className="completion-section__label">
                    <span>New</span>
                    <span>{fresh.length}</span>
                  </div>
                  <div className="completion-list">
                    {fresh.map((item) => (
                      <CompletionRow
                        key={item.key}
                        item={item}
                        fresh
                        currentTree={item.sessionId === selectedSessionId}
                        onSelect={(rect) => select(item, rect)}
                        onFocus={() => onFocusNode(item)}
                      />
                    ))}
                  </div>
                </section>
              )}
              {earlier.length > 0 && (
                <section className="completion-section" aria-label="Earlier finished nodes">
                  <div className="completion-section__label">
                    <span>{fresh.length > 0 ? 'Earlier' : 'Finished'}</span>
                    <span>{earlier.length}</span>
                  </div>
                  <div className="completion-list">
                    {earlier.map((item) => (
                      <CompletionRow
                        key={item.key}
                        item={item}
                        fresh={false}
                        currentTree={item.sessionId === selectedSessionId}
                        onSelect={(rect) => select(item, rect)}
                        onFocus={() => onFocusNode(item)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
        <span className="sr-only" aria-live="polite">
          {unseenCount > 0
            ? `${unseenCount} newly finished ${unseenCount === 1 ? 'node' : 'nodes'} across trees.`
            : ''}
        </span>
      </aside>
    </div>
  )
}

interface CompletionToastsProps {
  alerts: CompletionAlert[]
  onDismiss: (id: string) => void
  onOpen: (alert: CompletionAlert) => void
  onFocus: (alert: CompletionAlert) => void
}

const ALERT_LIFETIME_MS = 12_000

export function CompletionToasts({ alerts, onDismiss, onOpen, onFocus }: CompletionToastsProps) {
  useEffect(() => {
    if (alerts.length === 0) return
    const timers = alerts.map((alert) =>
      window.setTimeout(() => onDismiss(alert.id), ALERT_LIFETIME_MS),
    )
    return () => {
      for (const timer of timers) window.clearTimeout(timer)
    }
  }, [alerts, onDismiss])

  if (alerts.length === 0) return null
  return (
    <>
      {alerts.map((alert) => {
        const first = alert.items[0]
        const single = alert.items.length === 1
        const tone =
          alert.items.some((item) => item.status === 'error')
            ? 'error'
            : alert.items.some((item) => item.status === 'cancelled')
              ? 'cancelled'
              : 'done'
        return (
          <div
            key={alert.id}
            className={`completion-alert completion-alert--${tone}`}
            role="status"
          >
            <span className="completion-alert__icon" aria-hidden="true">
              <CheckIcon size={15} />
            </span>
            <div className="completion-alert__body">
              <div className="completion-alert__eyebrow">
                <span className={`status-dot ${statusDotClass(first.status)}`} aria-hidden="true" />
                {single
                  ? `${first.statusLabel} in ${alert.sessionTitle}`
                  : `${alert.items.length} finished in ${alert.sessionTitle}`}
              </div>
              <div className="completion-alert__title">
                {single ? first.title : `${first.title} +${alert.items.length - 1} more`}
              </div>
              {single && <div className="completion-alert__detail">{first.detail}</div>}
            </div>
            <div className="completion-alert__actions">
              <button
                type="button"
                className="completion-alert__focus"
                onClick={() => onFocus(alert)}
                aria-label={`Focus ${single ? first.title : `${first.title} (newest of ${alert.items.length} finished)`} on the map`}
                title="Move the camera to this node"
              >
                Focus
              </button>
              <button
                type="button"
                className="completion-alert__open"
                onClick={() => onOpen(alert)}
              >
                {single ? 'Open' : 'Review'}
              </button>
              <button
                type="button"
                className="completion-alert__close"
                onClick={() => onDismiss(alert.id)}
                aria-label="Dismiss completion alert"
              >
                <CloseIcon size={13} />
              </button>
            </div>
          </div>
        )
      })}
    </>
  )
}
