import { useEffect, useRef, useState } from 'react'
import {
  clampUiScale,
  stepUiScale,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  type UiLabViewMode,
} from '../scale'
import type { UiLabBoard } from '../types'
import type { UiTheme } from '../utils'
import {
  ChevronIcon,
  EditIcon,
  PlusIcon,
  RedoIcon,
  SettingsIcon,
  SparkIcon,
  TrashIcon,
  UndoIcon,
} from './icons'

interface UiLabTopBarProps {
  boards: UiLabBoard[]
  activeBoard: UiLabBoard
  theme: UiTheme
  viewMode: UiLabViewMode
  scale: number
  editMode: boolean
  composerOpen: boolean
  agentBusy: boolean
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onSelectBoard: (boardId: string) => void
  onCreateBoard: () => void
  onDeleteBoard: (boardId: string) => void
  onOpenPicker: () => void
  onToggleComposer: () => void
  onToggleTheme: () => void
  onScaleChange: (scale: number) => void
  onViewModeChange: (mode: UiLabViewMode) => void
  onToggleEdit: () => void
}

export function UiLabTopBar({
  boards,
  activeBoard,
  theme,
  viewMode,
  scale,
  editMode,
  composerOpen,
  agentBusy,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectBoard,
  onCreateBoard,
  onDeleteBoard,
  onOpenPicker,
  onToggleComposer,
  onToggleTheme,
  onScaleChange,
  onViewModeChange,
  onToggleEdit,
}: UiLabTopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const settingsRef = useRef<HTMLDivElement>(null)
  const settingsTriggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      if (menuRef.current?.contains(event.target)) return
      setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      triggerRef.current?.focus()
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!settingsOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      if (settingsRef.current?.contains(event.target)) return
      setSettingsOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setSettingsOpen(false)
      settingsTriggerRef.current?.focus()
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [settingsOpen])

  const percent = Math.round(scale * 100)

  return (
    <header className="uilab-topbar" aria-label="UILab navigation">
      <div className="uilab-topbar__left">
        <div className="uilab-board-menu" ref={menuRef}>
          <button
            ref={triggerRef}
            type="button"
            className="uilab-board-trigger"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="切换 Board"
            onClick={() => setMenuOpen((open) => !open)}
            data-testid="board-trigger"
          >
            <span className="uilab-board-trigger__mark" aria-hidden="true">UI</span>
            <span className="uilab-board-trigger__title">{activeBoard.title}</span>
            <ChevronIcon size={13} className={`uilab-chevron${menuOpen ? ' is-open' : ''}`} />
          </button>

          {menuOpen && (
            <div className="uilab-board-panel" role="menu" aria-label="Boards" data-testid="board-menu">
              <div className="uilab-board-panel__list">
                {boards.map((board) => {
                  const active = board.id === activeBoard.id
                  return (
                    <div key={board.id} className={`uilab-board-row${active ? ' is-active' : ''}`}>
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className="uilab-board-row__main"
                        onClick={() => {
                          onSelectBoard(board.id)
                          setMenuOpen(false)
                        }}
                      >
                        <span className="uilab-board-row__check" aria-hidden="true">{active ? '✓' : ''}</span>
                        <span className="uilab-board-row__title">{board.title}</span>
                      </button>
                      <button
                        type="button"
                        className="uilab-board-row__delete"
                        aria-label={`删除 Board ${board.title}`}
                        title={boards.length <= 1 ? '至少保留一个 Board' : '删除这个 Board'}
                        disabled={boards.length <= 1}
                        onClick={() => {
                          if (boards.length <= 1) return
                          if (!window.confirm(`删除 Board「${board.title}」？这个操作不可撤销。`)) return
                          onDeleteBoard(board.id)
                        }}
                      >
                        <TrashIcon size={13} />
                      </button>
                    </div>
                  )
                })}
              </div>
              <button
                type="button"
                className="uilab-board-panel__new"
                onClick={() => {
                  onCreateBoard()
                  setMenuOpen(false)
                }}
                data-testid="new-board"
              >
                <PlusIcon size={13} />
                新建 Board
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="uilab-topbar__right">
        <button
          type="button"
          className="uilab-icon-btn uilab-history-btn"
          onClick={onUndo}
          disabled={!canUndo}
          title="撤销 (⌘/Ctrl+Z)"
          aria-label="撤销"
          aria-keyshortcuts="Meta+Z Control+Z"
          data-testid="undo"
        >
          <UndoIcon size={15} />
        </button>
        <button
          type="button"
          className="uilab-icon-btn uilab-history-btn"
          onClick={onRedo}
          disabled={!canRedo}
          title="重做 (⌘/Ctrl+Shift+Z)"
          aria-label="重做"
          aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z Control+Y"
          data-testid="redo"
        >
          <RedoIcon size={15} />
        </button>
        <button
          type="button"
          className="uilab-icon-btn"
          onClick={onOpenPicker}
          title="添加组件"
          aria-label="添加组件"
          data-testid="add-component"
        >
          <PlusIcon size={15} />
        </button>
        {viewMode === 'canvas' && (
          <button
            type="button"
            className={`uilab-icon-btn${editMode ? ' is-active' : ''}`}
            aria-pressed={editMode}
            onClick={onToggleEdit}
            title={editMode ? '完成编辑' : '编辑位置'}
            aria-label={editMode ? '完成编辑' : '编辑位置'}
            data-testid="edit-toggle"
          >
            <EditIcon size={14} />
          </button>
        )}
        <button
          type="button"
          className={`uilab-icon-btn${composerOpen ? ' is-active' : ''}${agentBusy ? ' is-busy' : ''}`}
          aria-pressed={composerOpen}
          onClick={onToggleComposer}
          title="Agent"
          aria-label="Agent"
          data-testid="agent-toggle"
        >
          {agentBusy ? <span className="uilab-agent-busy-dot" aria-hidden="true" /> : <span className="uilab-agent-dot" aria-hidden="true" />}
          <SparkIcon size={14} />
        </button>
        <div className="uilab-settings-wrap" ref={settingsRef}>
          <button
            ref={settingsTriggerRef}
            type="button"
            className={`uilab-icon-btn${settingsOpen ? ' is-active' : ''}`}
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((open) => !open)}
            title="设置"
            aria-label="设置"
            data-testid="settings-toggle"
          >
            <SettingsIcon size={15} />
          </button>
          {settingsOpen && (
            <div className="uilab-settings" role="dialog" aria-label="UILab settings" data-testid="settings-panel">
              <div className="uilab-settings__row">
                <span className="uilab-settings__label">Scale</span>
                <div className="uilab-scale">
                  <button
                    type="button"
                    className="uilab-step"
                    aria-label="减小缩放"
                    onClick={() => onScaleChange(stepUiScale(scale, -1))}
                    disabled={scale <= UI_SCALE_MIN + 0.001}
                  >
                    −
                  </button>
                  <span className="uilab-scale__value" data-testid="scale-value">{percent}%</span>
                  <button
                    type="button"
                    className="uilab-step"
                    aria-label="增大缩放"
                    onClick={() => onScaleChange(stepUiScale(scale, 1))}
                    disabled={scale >= UI_SCALE_MAX - 0.001}
                  >
                    +
                  </button>
                </div>
              </div>
              <input
                className="uilab-scale__range"
                type="range"
                min={Math.round(UI_SCALE_MIN * 100)}
                max={Math.round(UI_SCALE_MAX * 100)}
                step={10}
                value={percent}
                onChange={(event) => onScaleChange(clampUiScale(Number(event.target.value) / 100))}
                aria-label="Scale"
                data-testid="scale-range"
              />

              <div className="uilab-settings__row">
                <span className="uilab-settings__label">View</span>
                <div className="uilab-segmented" role="group" aria-label="View mode">
                  <button
                    type="button"
                    className={viewMode === 'canvas' ? 'is-active' : ''}
                    aria-pressed={viewMode === 'canvas'}
                    onClick={() => onViewModeChange('canvas')}
                    data-testid="view-canvas"
                  >
                    Canvas
                  </button>
                  <button
                    type="button"
                    className={viewMode === 'grid' ? 'is-active' : ''}
                    aria-pressed={viewMode === 'grid'}
                    onClick={() => onViewModeChange('grid')}
                    data-testid="view-grid"
                  >
                    Grid
                  </button>
                </div>
              </div>

              <div className="uilab-settings__row">
                <span className="uilab-settings__label">Theme</span>
                <div className="uilab-segmented" role="group" aria-label="Theme">
                  <button
                    type="button"
                    className={theme === 'light' ? 'is-active' : ''}
                    aria-pressed={theme === 'light'}
                    onClick={() => {
                      if (theme !== 'light') onToggleTheme()
                    }}
                  >
                    Day
                  </button>
                  <button
                    type="button"
                    className={theme === 'dark' ? 'is-active' : ''}
                    aria-pressed={theme === 'dark'}
                    onClick={() => {
                      if (theme !== 'dark') onToggleTheme()
                    }}
                  >
                    Night
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
