import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import type { DrawBoard } from '../boards'
import { fetchDrawTrees, type DrawTreeOption, type DrawTreeBinding } from '../node-runs'

interface DrawTreeBindModalProps {
  board: DrawBoard
  /** `run` opens from an unbound node RUN and continues after binding. */
  mode: 'run' | 'manage'
  pendingNodeTitle?: string
  onConfirm: (tree: DrawTreeBinding) => void
  onClose: () => void
  onUnbind?: () => void
}

/**
 * Binding modal for /draw: pick any active Magic Hand tree, then confirm.
 * Used both before the first node RUN and from the bottom-left tree pill.
 */
export function DrawTreeBindModal({
  board,
  mode,
  pendingNodeTitle,
  onConfirm,
  onClose,
  onUnbind,
}: DrawTreeBindModalProps) {
  const cardRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const [trees, setTrees] = useState<DrawTreeOption[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>(board.boundTreeId ?? '')
  const [loading, setLoading] = useState(false)

  const loadTrees = useCallback(() => {
    let active = true
    setLoading(true)
    setError(null)
    fetchDrawTrees()
      .then((next) => {
        if (!active) return
        setTrees(next)
        setSelectedId((current) => {
          if (current && next.some((tree) => tree.id === current)) return current
          if (board.boundTreeId && next.some((tree) => tree.id === board.boundTreeId)) {
            return board.boundTreeId
          }
          return ''
        })
      })
      .catch((cause) => {
        if (!active) return
        setTrees(null)
        setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [board.boundTreeId])

  useEffect(() => {
    const cancel = loadTrees()
    return cancel
  }, [loadTrees])

  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const { body } = document
    const previousOverflow = body.style.overflow
    body.style.overflow = 'hidden'
    cardRef.current?.focus({ preventScroll: true })
    const frame = requestAnimationFrame(() => {
      const target =
        cardRef.current?.querySelector<HTMLElement>('.draw-bind-row.is-selected') ??
        cardRef.current?.querySelector<HTMLElement>('.draw-bind-row')
      target?.focus({ preventScroll: true })
    })
    return () => {
      cancelAnimationFrame(frame)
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

  const filteredTrees = useMemo(() => {
    if (!trees) return null
    const needle = query.trim().toLowerCase()
    if (!needle) return trees
    return trees.filter((tree) => tree.title.toLowerCase().includes(needle))
  }, [trees, query])

  const selectedTree = trees?.find((tree) => tree.id === selectedId) ?? null
  const canConfirm = Boolean(selectedTree) && !loading

  const confirm = () => {
    if (!selectedTree) return
    onConfirm({ id: selectedTree.id, name: selectedTree.title })
  }

  const onListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const rows = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>('.draw-bind-row') ?? []),
    ].filter((row) => !row.disabled)
    if (rows.length === 0) return
    event.preventDefault()
    const current = rows.indexOf(document.activeElement as HTMLButtonElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    const next = (current + step + rows.length) % rows.length
    rows[next]?.focus({ preventScroll: true })
  }

  return (
    <div className="draw-bind-layer">
      <button
        type="button"
        className="draw-bind-catcher"
        aria-label="关闭绑定 Tree"
        onClick={onClose}
      />
      <aside
        ref={cardRef}
        className="draw-bind-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="draw-bind-title"
        tabIndex={-1}
      >
        <header className="draw-bind-card__head">
          <div>
            <div className="draw-bind-eyebrow">BIND TREE</div>
            <div className="draw-bind-title" id="draw-bind-title">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 14V8.4M8 8.4 4.4 4.8M8 8.4l3.6-3.6M8 8.4V4.2" />
                <circle cx="8" cy="3.2" r="1.4" />
                <circle cx="3.7" cy="4.1" r="1.4" />
                <circle cx="12.3" cy="4.1" r="1.4" />
              </svg>
              {mode === 'run' ? '运行前绑定 Tree' : '绑定 Magic Hand Tree'}
            </div>
          </div>
          <button
            type="button"
            className="draw-bind-close"
            onClick={onClose}
            aria-label="关闭"
            title="关闭"
          >
            <svg viewBox="0 0 14 14" aria-hidden="true">
              <path d="M3.2 3.2l7.6 7.6M10.8 3.2l-7.6 7.6" />
            </svg>
          </button>
        </header>

        <p className="draw-bind-hint">
          {mode === 'run' ? (
            <>
              为「{pendingNodeTitle || board.title}」选择要运行任务的 Tree。确认后会立即在 Tree 中创建并运行任务。
            </>
          ) : (
            <>
              为图表「{board.title}」选择绑定的 Tree。绑定后，每个节点都可以 RUN 并实时显示任务进度。
            </>
          )}
        </p>

        {board.boundTreeId && (
          <div className="draw-bind-current">
            <span className="draw-bind-current__label">当前绑定</span>
            <span className="draw-bind-current__name">
              {board.boundTreeName || '未命名 Tree'}
            </span>
          </div>
        )}

        {trees && trees.length > 5 && (
          <label className="draw-bind-search">
            <svg viewBox="0 0 14 14" aria-hidden="true">
              <circle cx="6.1" cy="6.1" r="3.9" />
              <path d="m9 9 3 3" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索 Tree 名称…"
              aria-label="搜索 Tree 名称"
              spellCheck={false}
            />
          </label>
        )}

        <div
          className="draw-bind-list"
          role="radiogroup"
          aria-label="选择要绑定的 Tree"
          ref={listRef}
          onKeyDown={onListKeyDown}
        >
          {loading && trees === null && (
            <div className="draw-bind-state" role="status">
              <span className="draw-bind-spinner" aria-hidden="true" />
              正在读取 Tree…
            </div>
          )}
          {error && (
            <div className="draw-bind-state is-error" role="alert">
              <span>{error}</span>
              <button type="button" className="draw-bind-retry" onClick={() => loadTrees()}>
                重试
              </button>
            </div>
          )}
          {trees && trees.length === 0 && (
            <div className="draw-bind-state">
              还没有可绑定的 Tree。请先在 Magic Hand 创建一个 Tree。
            </div>
          )}
          {trees && trees.length > 0 && filteredTrees?.length === 0 && (
            <div className="draw-bind-state">没有匹配的 Tree。</div>
          )}
          {filteredTrees?.map((tree) => {
            const selected = tree.id === selectedId
            const current = tree.id === board.boundTreeId
            return (
              <button
                key={tree.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`draw-bind-row${selected ? ' is-selected' : ''}`}
                onClick={() => setSelectedId(tree.id)}
                onDoubleClick={() => {
                  setSelectedId(tree.id)
                  onConfirm({ id: tree.id, name: tree.title })
                }}
              >
                <span className="draw-bind-row__radio" aria-hidden="true">
                  {selected && (
                    <svg viewBox="0 0 12 12">
                      <path d="M2.2 6.4 4.8 9l5-5.4" />
                    </svg>
                  )}
                </span>
                <span className="draw-bind-row__copy">
                  <span className="draw-bind-row__title">
                    {tree.title}
                    {current && <span className="draw-bind-row__current">当前</span>}
                  </span>
                  <span className="draw-bind-row__meta">
                    <span>{tree.nodeCount} 个节点</span>
                    {tree.activeCount > 0 && (
                      <>
                        <span className="draw-bind-row__dot">·</span>
                        <span className="draw-bind-row__active">
                          <i aria-hidden="true" />
                          {tree.activeCount} 个运行中
                        </span>
                      </>
                    )}
                  </span>
                </span>
              </button>
            )
          })}
        </div>

        <footer className="draw-bind-card__foot">
          {onUnbind && board.boundTreeId && (
            <button type="button" className="draw-bind-unbind" onClick={onUnbind}>
              解除绑定
            </button>
          )}
          <span className="draw-bind-card__spacer" />
          <button type="button" className="draw-bind-cancel" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="draw-bind-confirm"
            onClick={confirm}
            disabled={!canConfirm}
          >
            {mode === 'run' ? '绑定并运行' : '绑定 Tree'}
          </button>
        </footer>
      </aside>
    </div>
  )
}
