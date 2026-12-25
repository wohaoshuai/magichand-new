import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import type { DrawBoard } from '../boards'
import { CARD_DENSITY_MAX, CARD_DENSITY_MIN } from '../density'
import { MULTI_EXPAND_ENABLED, type ExpandMode } from '../expansion'
import { resolveModel } from '../graph-model'
import type { CardDisplayMode, GraphModel, NavEntry, View } from '../types'

interface DrawTopBarProps {
  stack: NavEntry[]
  activeModel: GraphModel
  docSubtitle: string
  activeView: View
  density: number
  cardMode: CardDisplayMode
  expandMode: ExpandMode
  theme: 'light' | 'dark'
  boards: DrawBoard[]
  activeBoard: DrawBoard
  archivedCount: number
  onSelectBoard: (boardId: string) => void
  onCreateBoard: () => void
  onArchiveBoard: (boardId: string) => void
  onShowArchived: () => void
  onBack: () => void
  onCrumb: (index: number) => void
  onZoomBy: (factor: number) => void
  onFit: () => void
  onDensityStep: (direction: -1 | 1) => void
  onCardModeChange: (mode: CardDisplayMode) => void
  onTidyLayout: () => void
  onExpandModeChange: (mode: ExpandMode) => void
  onToggleTheme: () => void
  graphComposerOpen: boolean
  onToggleGraphComposer: () => void
}

/** Floating top bar: breadcrumb path, canvas zoom, and theme toggle. */
export const DrawTopBar = memo(function DrawTopBar({
  stack,
  activeModel,
  docSubtitle,
  activeView,
  density,
  cardMode,
  expandMode,
  theme,
  boards,
  activeBoard,
  archivedCount,
  onSelectBoard,
  onCreateBoard,
  onArchiveBoard,
  onShowArchived,
  onBack,
  onCrumb,
  onZoomBy,
  onFit,
  onDensityStep,
  onCardModeChange,
  onTidyLayout,
  onExpandModeChange,
  onToggleTheme,
  graphComposerOpen,
  onToggleGraphComposer,
}: DrawTopBarProps) {
  const densityPercent = Math.round(density * 100)
  const canDecreaseDensity = density > CARD_DENSITY_MIN + 0.001
  const canIncreaseDensity = density < CARD_DENSITY_MAX - 0.001
  const crumbsRef = useRef<HTMLElement>(null)
  const crumbsInnerRef = useRef<HTMLDivElement>(null)
  const [crumbsWidth, setCrumbsWidth] = useState<number | null>(null)
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const switcherRef = useRef<HTMLDivElement>(null)
  const switcherButtonRef = useRef<HTMLButtonElement>(null)
  const switcherMenuRef = useRef<HTMLDivElement>(null)
  const isHome = stack.length === 1

  // The graph switcher only exists on the home layer; close it whenever the
  // path leaves home or the active board changes.
  useEffect(() => {
    setSwitcherOpen(false)
  }, [stack.length, activeBoard.id])

  useEffect(() => {
    if (!switcherOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (switcherRef.current?.contains(event.target as Node)) return
      setSwitcherOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setSwitcherOpen(false)
      switcherButtonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [switcherOpen])

  useEffect(() => {
    if (!switcherOpen) return
    const current = switcherMenuRef.current?.querySelector<HTMLElement>(
      '.draw-graph-switcher__item.is-current',
    )
    current?.focus({ preventScroll: true })
  }, [switcherOpen])

  const onSwitcherMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setSwitcherOpen(false)
      switcherButtonRef.current?.focus()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    event.stopPropagation()
    const items = [
      ...(switcherMenuRef.current?.querySelectorAll<HTMLButtonElement>(
        '.draw-graph-switcher__item, .draw-graph-switcher__new, .draw-graph-switcher__archived',
      ) ?? []),
    ]
    if (items.length === 0) return
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    const nextIndex = (currentIndex + step + items.length) % items.length
    items[nextIndex]?.focus({ preventScroll: true })
  }

  // Measure the breadcrumb's natural content width so the glass pill can
  // animate width when the path grows, shrinks, or switches branches.
  useLayoutEffect(() => {
    const nav = crumbsRef.current
    const inner = crumbsInnerRef.current
    if (!nav || !inner) return
    const measure = () => {
      const innerWidth = Math.ceil(inner.getBoundingClientRect().width)
      const style = window.getComputedStyle(nav)
      const chrome =
        parseFloat(style.paddingLeft) +
        parseFloat(style.paddingRight) +
        parseFloat(style.borderLeftWidth) +
        parseFloat(style.borderRightWidth)
      const next = Math.ceil(innerWidth + chrome)
      if (next > 0) {
        setCrumbsWidth((previous) => (previous === next ? previous : next))
      }
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [stack])

  return (
    <header className="draw-topbar">
      <div className="draw-topbar__left">
        <div className="draw-nav" ref={switcherRef}>
          <nav
            className="draw-crumbs"
            aria-label="Graph path"
            ref={crumbsRef}
            style={crumbsWidth === null ? undefined : { width: `${crumbsWidth}px` }}
          >
            <div className="draw-crumbs__inner" ref={crumbsInnerRef}>
              {stack.length > 1 && (
                <button
                  type="button"
                  className="draw-crumbs__back"
                  onClick={onBack}
                  aria-label="Back to parent graph"
                  title="Back"
                >
                  ←
                </button>
              )}
              {stack.map((entry, index) => {
                const model = resolveModel(entry.graphId)
                const current = index === stack.length - 1
                if (index === 0) {
                  // The graph/board name is always a dropdown trigger, on the
                  // home layer and on every drilled layer alike.
                  return (
                    <span className="draw-crumbs__group" key={`${entry.graphId}-${index}`}>
                      <button
                        ref={switcherButtonRef}
                        type="button"
                        className={`draw-crumbs__item draw-crumbs__home${current ? ' is-current' : ''}${switcherOpen ? ' is-open' : ''}`}
                        onClick={() => setSwitcherOpen((open) => !open)}
                        aria-haspopup="menu"
                        aria-expanded={switcherOpen}
                        aria-controls={switcherOpen ? 'draw-graph-switcher-menu' : undefined}
                        aria-current={current ? 'page' : undefined}
                        title="点击切换图表"
                      >
                        <span className="draw-crumbs__home-label">{activeBoard.title}</span>
                        <svg className="draw-crumbs__chevron" viewBox="0 0 12 12" aria-hidden="true">
                          <path d="M2.5 4.5 6 8l3.5-3.5" />
                        </svg>
                      </button>
                    </span>
                  )
                }
                return (
                  <span className="draw-crumbs__group" key={`${entry.graphId}-${index}`}>
                    <span className="draw-crumbs__sep" aria-hidden="true">/</span>
                    <button
                      type="button"
                      className={`draw-crumbs__item${current ? ' is-current' : ''}`}
                      onClick={() => onCrumb(index)}
                      disabled={current}
                      aria-current={current ? 'page' : undefined}
                    >
                      {model?.title ?? entry.graphId}
                    </button>
                  </span>
                )
              })}
            </div>
          </nav>
          {switcherOpen && (
            <div
              id="draw-graph-switcher-menu"
              className="draw-graph-switcher"
              role="menu"
              aria-label="切换图表"
              ref={switcherMenuRef}
              onKeyDown={onSwitcherMenuKeyDown}
            >
              <div className="draw-graph-switcher__head">
                <span>切换图表</span>
                <span className="draw-graph-switcher__count">{boards.length}</span>
              </div>
              <div className="draw-graph-switcher__list">
                {boards.map((board) => {
                  const current = board.id === activeBoard.id
                  const canArchive = boards.length > 1
                  return (
                    <div
                      key={board.id}
                      className={`draw-graph-switcher__row${current ? ' is-current' : ''}`}
                    >
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={current}
                        className={`draw-graph-switcher__item${current ? ' is-current' : ''}`}
                        onClick={() => {
                          setSwitcherOpen(false)
                          // Picking the current graph on a drilled layer returns
                          // to its root layer; other graphs switch the board.
                          if (current) {
                            if (!isHome) onCrumb(0)
                          } else {
                            onSelectBoard(board.id)
                          }
                          requestAnimationFrame(() => switcherButtonRef.current?.focus())
                        }}
                        title={board.subtitle || board.title}
                      >
                        <span className="draw-graph-switcher__copy">
                          <span className="draw-graph-switcher__title">{board.title}</span>
                          <span className="draw-graph-switcher__meta">
                            {board.revision > 1 ? `v${board.revision}` : '自定义'}
                            {board.revision > 1 ? ` · v${board.revision}` : ''}
                            {current ? (isHome ? ' · 当前' : ' · 当前（回到根层）') : ''}
                          </span>
                        </span>
                        <span className="draw-graph-switcher__check" aria-hidden="true">
                          {current && (
                            <svg viewBox="0 0 12 12">
                              <path d="M2.2 6.4 4.8 9l5-5.4" />
                            </svg>
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="draw-graph-switcher__archive"
                        aria-label={`归档图表 ${board.title}`}
                        title={canArchive ? '归档图表' : '至少保留一张未归档图表'}
                        disabled={!canArchive}
                        onClick={() => {
                          setSwitcherOpen(false)
                          onArchiveBoard(board.id)
                          requestAnimationFrame(() => switcherButtonRef.current?.focus())
                        }}
                      >
                        <svg viewBox="0 0 14 14" aria-hidden="true">
                          <path d="M2 3.2h10v2.1H2zM3.1 5.3h7.8v5.5H3.1zM5.1 7.4h3.8" />
                        </svg>
                      </button>
                    </div>
                  )
                })}
              </div>
              <button
                type="button"
                className="draw-graph-switcher__new"
                onClick={() => {
                  setSwitcherOpen(false)
                  onCreateBoard()
                }}
              >
                ＋ 新建图表
              </button>
              <button
                type="button"
                className="draw-graph-switcher__archived"
                onClick={() => {
                  switcherButtonRef.current?.focus()
                  setSwitcherOpen(false)
                  onShowArchived()
                }}
                aria-label={`查看已归档图表（${archivedCount}）`}
                title="查看已归档图表并恢复"
              >
                <svg viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M2 3.2h10v2.1H2zM3.1 5.3h7.8v5.5H3.1zM5.1 7.4h3.8" />
                </svg>
                <span>已归档</span>
                <span className="draw-graph-switcher__archived-count">{archivedCount}</span>
              </button>
            </div>
          )}
        </div>
        <div className="draw-topbar__title">
          <h1>{activeModel.title}</h1>
          <p>{activeModel.subtitle || docSubtitle}</p>
        </div>
      </div>
      <div className="draw-topbar__right">
        <button
          type="button"
          className={`draw-icon-btn draw-graph-trigger${graphComposerOpen ? ' is-active' : ''}`}
          onClick={onToggleGraphComposer}
          aria-label="Edit graph with prompt"
          aria-expanded={graphComposerOpen}
          aria-controls="draw-graph-composer"
          title="用 prompt 编辑图表 / 新建图表（像 Magic Hand 创建 tree 一样）"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 3.2l1.5 3.8 3.9 1.4-3.9 1.5L10 13.7 8.5 9.9 4.6 8.4l3.9-1.4L10 3.2Z" />
            <path d="M15.4 12.4l.6 1.6 1.7.6-1.7.6-.6 1.6-.6-1.6-1.7-.6 1.7-.6.6-1.6Z" />
          </svg>
          <span className="draw-icon-btn__label">编辑图表</span>
        </button>
        {MULTI_EXPAND_ENABLED && (
          <div
            className="draw-expand-mode"
            role="group"
            aria-label="树展开模式"
            title={
              expandMode === 'single'
                ? '单个展开：只保留当前活动分支（点击卡片切换分支）'
                : '多个展开：允许同时保留多个分支（点击卡片增减分支）'
            }
          >
            <button
              type="button"
              className={expandMode === 'single' ? 'is-active' : ''}
              aria-pressed={expandMode === 'single'}
              onClick={() => onExpandModeChange('single')}
              title="单个展开 · 只保留当前分支"
            >
              <span className="draw-expand-mode__full">单个</span>
              <span className="draw-expand-mode__short">单</span>
            </button>
            <button
              type="button"
              className={expandMode === 'multi' ? 'is-active' : ''}
              aria-pressed={expandMode === 'multi'}
              onClick={() => onExpandModeChange('multi')}
              title="多个展开 · 可同时展开多个分支/leaf"
            >
              <span className="draw-expand-mode__full">多个</span>
              <span className="draw-expand-mode__short">多</span>
            </button>
          </div>
        )}
        <button
          type="button"
          className={`draw-compact-toggle${cardMode === 'ultra' ? ' is-active' : ''}`}
          aria-pressed={cardMode === 'ultra'}
          aria-label="Ultra compact card mode"
          onClick={() => onCardModeChange(cardMode === 'ultra' ? 'standard' : 'ultra')}
          title={
            cardMode === 'ultra'
              ? '超紧凑模式：只显示标题，隐藏卡片背景（点击恢复标准卡片）'
              : '超紧凑模式：只显示标题，隐藏卡片背景'
          }
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3 4.5h14M3 8.5h14M3 12.5h14M3 16.5h9" />
          </svg>
          <span className="draw-compact-toggle__label">超紧凑</span>
        </button>
        <button
          type="button"
          className="draw-icon-btn draw-tidy-btn"
          onClick={onTidyLayout}
          aria-label="Tidy board layout"
          title="整理布局：自动重排当前 Board 的卡片位置（带过渡动画）"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <rect x="3" y="3.4" width="5.4" height="4.2" rx="1.1" />
            <rect x="11.6" y="3.4" width="5.4" height="4.2" rx="1.1" />
            <rect x="3" y="12.4" width="5.4" height="4.2" rx="1.1" />
            <rect x="11.6" y="12.4" width="5.4" height="4.2" rx="1.1" />
          </svg>
          <span className="draw-icon-btn__label">整理</span>
        </button>
        <div
          className="draw-density"
          role="group"
          aria-label={`Card density ${densityPercent}%`}
          title={`卡片密度 ${densityPercent}% · 越低越舒展，越高越紧凑`}
        >
          <span className="draw-density__label" aria-hidden="true">
            <svg className="draw-density__icon" viewBox="0 0 12 12" aria-hidden="true">
              <rect x="1" y="1" width="4" height="4" rx="0.8" />
              <rect x="7" y="1" width="4" height="4" rx="0.8" />
              <rect x="1" y="7" width="4" height="4" rx="0.8" />
              <rect x="7" y="7" width="4" height="4" rx="0.8" />
            </svg>
            <span className="draw-density__text">密度</span>
          </span>
          <button
            type="button"
            onClick={() => onDensityStep(-1)}
            disabled={!canDecreaseDensity}
            aria-label="Decrease card density"
            title="降低卡片密度（更舒展）"
          >
            −
          </button>
          <span className="draw-density__value" aria-hidden="true">{densityPercent}%</span>
          <button
            type="button"
            onClick={() => onDensityStep(1)}
            disabled={!canIncreaseDensity}
            aria-label="Increase card density"
            title="提高卡片密度（更紧凑）"
          >
            +
          </button>
        </div>
        <div className="draw-zoom" role="group" aria-label="Canvas zoom">
          <button type="button" onClick={() => onZoomBy(1 / 1.15)} aria-label="Zoom out">−</button>
          <span className="draw-zoom__value">{Math.round(activeView.scale * 100)}%</span>
          <button type="button" onClick={() => onZoomBy(1.15)} aria-label="Zoom in">+</button>
          <button type="button" className="draw-zoom__fit" onClick={onFit}>Fit</button>
        </div>
        <button
          type="button"
          className="draw-icon-btn"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
        >
          {theme === 'dark' ? (
            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3.6" /><path d="M10 2.2v2M10 15.8v2M2.2 10h2M15.8 10h2M4.5 4.5l1.4 1.4M14.1 14.1l1.4 1.4M15.5 4.5l-1.4 1.4M5.9 14.1l-1.4 1.4" /></svg>
          ) : (
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16.4 12.4A6.9 6.9 0 0 1 7.6 3.6a6.9 6.9 0 1 0 8.8 8.8Z" /></svg>
          )}
          <span className="draw-icon-btn__label">{theme === 'dark' ? 'Night' : 'Day'}</span>
        </button>
      </div>
    </header>
  )
}
)
