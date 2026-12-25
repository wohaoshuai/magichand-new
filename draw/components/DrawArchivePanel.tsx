import { useEffect, useRef } from 'react'
import type { DrawBoard } from '../boards'

interface DrawArchivePanelProps {
  boards: DrawBoard[]
  onClose: () => void
  onRestore: (boardId: string) => void
}

function archiveDate(value: string | undefined): string {
  if (!value) return '最近'
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value)
  return match ? match[1] : value.slice(0, 10) || '最近'
}

function boardCardCount(board: DrawBoard): number {
  return board.graphs[board.startGraph]?.nodes.length ?? 0
}

/** Archived graph boards modal: restore points hidden from the graph switcher. */
export function DrawArchivePanel({ boards, onClose, onRestore }: DrawArchivePanelProps) {
  const cardRef = useRef<HTMLElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)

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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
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
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  return (
    <div className="draw-archive-layer">
      <button
        type="button"
        className="draw-archive-catcher"
        aria-label="关闭已归档图表"
        onClick={onClose}
      />
      <aside
        ref={cardRef}
        className="draw-archive-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="draw-archive-title"
        tabIndex={-1}
      >
        <header className="draw-archive-card__head">
          <div>
            <div className="draw-archive-eyebrow">ARCHIVED GRAPHS</div>
            <div className="draw-archive-title" id="draw-archive-title">
              <svg viewBox="0 0 14 14" aria-hidden="true">
                <path d="M2 3.2h10v2.1H2zM3.1 5.3h7.8v5.5H3.1zM5.1 7.4h3.8" />
              </svg>
              {boards.length === 0
                ? '暂无归档图表'
                : `${boards.length} 个已归档图表`}
            </div>
          </div>
          <button
            type="button"
            className="draw-archive-close"
            onClick={onClose}
            aria-label="关闭"
            title="关闭"
          >
            <svg viewBox="0 0 14 14" aria-hidden="true">
              <path d="M3.2 3.2l7.6 7.6M10.8 3.2l-7.6 7.6" />
            </svg>
          </button>
        </header>

        {boards.length === 0 ? (
          <div className="draw-archive-empty">
            <p>在图表下拉菜单里点击图表右侧的归档按钮，图表会保留全部内容并移动到这里。</p>
          </div>
        ) : (
          <>
            <p className="draw-archive-hint">
              已归档的图表不会出现在切换器和编辑器里，恢复后会回到原来的位置。
            </p>
            <ul className="draw-archive-list">
              {boards.map((board) => (
                <li key={board.id} className="draw-archive-row">
                  <div className="draw-archive-row__body">
                    <div className="draw-archive-row__title">{board.title}</div>
                    <div className="draw-archive-row__meta">
                      <span>{board.revision > 1 ? `v${board.revision}` : '自定义'}</span>
                      <span className="draw-archive-row__dot">·</span>
                      <span>{boardCardCount(board)} 张卡片</span>
                      <span className="draw-archive-row__dot">·</span>
                      <span>归档于 {archiveDate(board.archivedAt)}</span>
                    </div>
                    {board.subtitle && (
                      <div className="draw-archive-row__subtitle">{board.subtitle}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="draw-archive-row__restore"
                    onClick={() => {
                      onRestore(board.id)
                      requestAnimationFrame(() => {
                        const next =
                          cardRef.current?.querySelector<HTMLElement>(
                            '.draw-archive-row__restore',
                          ) ?? cardRef.current
                        next?.focus({ preventScroll: true })
                      })
                    }}
                    aria-label={`恢复图表 ${board.title}`}
                  >
                    <svg viewBox="0 0 14 14" aria-hidden="true">
                      <path d="M2.6 6.1A4.5 4.5 0 1 1 3.7 10M2.6 3.1v3h3" />
                    </svg>
                    恢复
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  )
}
