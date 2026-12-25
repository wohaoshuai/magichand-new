import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { modifyUiLabWithAgent } from './agent'
import { loadUiCatalog } from './catalog'
import { hasStoredUiLabBoards, startUiLabBoardSync } from './board-sync'
import {
  activeUiBoard,
  addCatalogItemToBoard,
  addUiBoard,
  moveBoardItem,
  persistUiLabStore,
  readUiLabStore,
  removeBoardItem,
  removeUiBoard,
  selectUiBoard,
  updateUiBoardInStore,
  updateUiBoardSessionId,
} from './boards'
import { UiLabCanvas } from './components/UiLabCanvas'
import { UiLabCard } from './components/UiLabCard'
import { UiLabCatalogPicker } from './components/UiLabCatalogPicker'
import { UiLabComposer } from './components/UiLabComposer'
import { UiLabFocusPanel } from './components/UiLabFocusPanel'
import { UiLabTopBar } from './components/UiLabTopBar'
import {
  clampUiScale,
  persistUiScale,
  persistViewMode,
  readInitialUiScale,
  readInitialViewMode,
  type UiLabViewMode,
} from './scale'
import {
  readBoardHistory,
  recordBoardHistory,
  redoBoardHistory,
  undoBoardHistory,
  type UiBoardHistory,
} from './history'
import { applyTheme, readInitialTheme, type UiTheme } from './utils'
import type { UiLabBoard, UiLabStore } from './types'

interface AgentRunState {
  status: 'queued' | 'running' | 'done' | 'error'
  detail?: string
  error?: string
  summary?: string
  prompt?: string
}

interface ToastState {
  id: number
  tone: 'info' | 'error'
  text: string
}

export default function UILabApp() {
  const catalog = useMemo(() => loadUiCatalog(), [])
  // Capture before the persistence effect below seeds localStorage on a fresh browser.
  const [hadLocalUiLabBoards] = useState(() => hasStoredUiLabBoards())
  const [store, setStore] = useState(() => readUiLabStore(catalog))
  const [theme, setTheme] = useState<UiTheme>(() => readInitialTheme())
  const [scale, setScale] = useState<number>(() => readInitialUiScale())
  const [viewMode, setViewMode] = useState<UiLabViewMode>(() => readInitialViewMode())
  const [editMode, setEditMode] = useState(false)
  const [revealItemId, setRevealItemId] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null)
  const [agentRuns, setAgentRuns] = useState<Record<string, AgentRunState>>({})
  const [toast, setToast] = useState<ToastState | null>(null)
  const storeRef = useRef(store)
  storeRef.current = store
  const historyRef = useRef<Record<string, UiBoardHistory>>({})

  const activeBoard = activeUiBoard(store)
  const activeRun = agentRuns[activeBoard.id]
  const agentBusy = activeRun?.status === 'queued' || activeRun?.status === 'running'

  useEffect(() => {
    persistUiLabStore(store)
  }, [store])

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  useEffect(() => {
    persistUiScale(scale)
  }, [scale])

  useEffect(() => {
    persistViewMode(viewMode)
  }, [viewMode])

  useEffect(() => {
    if (viewMode === 'grid') setEditMode(false)
  }, [viewMode])

  useEffect(() => {
    if (focusedItemId && !activeBoard.items.some((item) => item.id === focusedItemId)) {
      setFocusedItemId(null)
    }
  }, [activeBoard.items, focusedItemId])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2400)
    return () => window.clearTimeout(timer)
  }, [toast])

  const notify = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ id: Date.now(), tone, text })
  }, [])

  const commitStore = useCallback((nextStore: UiLabStore) => {
    storeRef.current = nextStore
    setStore(nextStore)
  }, [])

  // Persist boards to the server filesystem (localStorage stays the cache),
  // hydrate from it, and poll for changes made on other devices.
  useEffect(() => {
    if (typeof window === 'undefined') return
    return startUiLabBoardSync(catalog, hadLocalUiLabBoards, (nextStore) => {
      commitStore(nextStore)
    })
  }, [catalog, commitStore, hadLocalUiLabBoards])

  const recordBoardEdit = useCallback((previous: UiLabBoard, next: UiLabBoard) => {
    if (previous === next) return
    const history = readBoardHistory(historyRef.current, previous.id)
    historyRef.current = {
      ...historyRef.current,
      [previous.id]: recordBoardHistory(history, previous),
    }
  }, [])

  const updateActiveBoard = useCallback((updater: (board: UiLabBoard) => UiLabBoard) => {
    const current = storeRef.current
    const board = activeUiBoard(current)
    const next = updater(board)
    if (next === board) return
    recordBoardEdit(board, next)
    commitStore(updateUiBoardInStore(current, next))
  }, [commitStore, recordBoardEdit])

  const undoActiveBoard = useCallback(() => {
    const current = storeRef.current
    const board = activeUiBoard(current)
    const history = readBoardHistory(historyRef.current, board.id)
    const step = undoBoardHistory(history, board)
    if (!step) return
    historyRef.current = { ...historyRef.current, [board.id]: step.history }
    commitStore(updateUiBoardInStore(current, step.board))
    setRevealItemId(null)
  }, [commitStore])

  const redoActiveBoard = useCallback(() => {
    const current = storeRef.current
    const board = activeUiBoard(current)
    const history = readBoardHistory(historyRef.current, board.id)
    const step = redoBoardHistory(history, board)
    if (!step) return
    historyRef.current = { ...historyRef.current, [board.id]: step.history }
    commitStore(updateUiBoardInStore(current, step.board))
    setRevealItemId(null)
  }, [commitStore])

  const handleSelectBoard = useCallback((boardId: string) => {
    const current = storeRef.current
    const next = selectUiBoard(current, boardId)
    if (next !== current) commitStore(next)
    setFocusedItemId(null)
    setRevealItemId(null)
  }, [commitStore])

  const handleCreateBoard = useCallback(() => {
    try {
      const result = addUiBoard(storeRef.current)
      historyRef.current = {
        ...historyRef.current,
        [result.board.id]: { past: [], future: [] },
      }
      commitStore(result.store)
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error')
    }
    setFocusedItemId(null)
    setRevealItemId(null)
  }, [commitStore, notify])

  const handleDeleteBoard = useCallback((boardId: string) => {
    try {
      const result = removeUiBoard(storeRef.current, boardId)
      if (historyRef.current[boardId]) {
        const nextHistory = { ...historyRef.current }
        delete nextHistory[boardId]
        historyRef.current = nextHistory
      }
      commitStore(result)
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error')
    }
    setFocusedItemId(null)
    setRevealItemId(null)
  }, [commitStore, notify])

  const handleAddCatalog = useCallback((componentId: string) => {
    const current = storeRef.current
    const board = activeUiBoard(current)
    try {
      const { board: nextBoard, item } = addCatalogItemToBoard(board, catalog, componentId)
      recordBoardEdit(board, nextBoard)
      commitStore(updateUiBoardInStore(current, nextBoard))
      setRevealItemId(item.id)
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error')
    }
  }, [catalog, commitStore, notify, recordBoardEdit])

  const handleRemoveItem = useCallback((itemId: string) => {
    updateActiveBoard((board) => removeBoardItem(board, itemId))
    setFocusedItemId((current) => (current === itemId ? null : current))
    notify('已移除')
  }, [notify, updateActiveBoard])

  const handleMoveItem = useCallback((itemId: string, x: number, y: number) => {
    updateActiveBoard((board) => moveBoardItem(board, itemId, x, y))
  }, [updateActiveBoard])

  const handleRunAgent = useCallback(async (prompt: string): Promise<boolean> => {
    const target = activeUiBoard(storeRef.current)
    const instruction = prompt.trim()
    if (!instruction) return false
    const patchRun = (patch: Partial<AgentRunState>) => {
      setAgentRuns((current) => {
        const existing = current[target.id]
        return {
          ...current,
          [target.id]: {
            ...(existing ?? { status: 'queued' as const }),
            ...patch,
            status: patch.status ?? existing?.status ?? 'queued',
          },
        }
      })
    }
    patchRun({ status: 'queued', prompt: instruction, error: undefined, detail: undefined })
    try {
      const result = await modifyUiLabWithAgent(target, instruction, catalog, {
        onProgress: (progress) => patchRun({ status: progress.status, detail: progress.detail }),
        onSessionCreated: (sessionId) => {
          const current = storeRef.current
          const board = current.boards.find((entry) => entry.id === target.id)
          if (!board || board.sessionId === sessionId) return
          commitStore(updateUiBoardInStore(current, updateUiBoardSessionId(board, sessionId)))
        },
      })
      const newItem = result.board.items.find((item) => !target.items.some((old) => old.id === item.id))
      const current = storeRef.current
      const previous = current.boards.find((entry) => entry.id === result.board.id)
      if (previous) {
        recordBoardEdit(previous, result.board)
        commitStore(updateUiBoardInStore(current, result.board))
      }
      if (newItem) setRevealItemId(newItem.id)
      setAgentRuns((current) => ({
        ...current,
        [target.id]: { status: 'done', summary: result.summary, prompt: instruction },
      }))
      notify(result.summary || '已更新')
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setAgentRuns((current) => ({
        ...current,
        [target.id]: { status: 'error', error: message, prompt: instruction },
      }))
      notify(message, 'error')
      return false
    }
  }, [catalog, commitStore, notify, recordBoardEdit])

  const focusedIndex = focusedItemId
    ? activeBoard.items.findIndex((item) => item.id === focusedItemId)
    : -1
  const focusedItem = focusedIndex >= 0 ? activeBoard.items[focusedIndex] : null

  const stepFocus = useCallback((direction: -1 | 1) => {
    if (activeBoard.items.length === 0) return
    setFocusedItemId((currentId) => {
      const currentIndex = currentId
        ? activeBoard.items.findIndex((item) => item.id === currentId)
        : -1
      const base = currentIndex >= 0 ? currentIndex : 0
      const next = (base + direction + activeBoard.items.length) % activeBoard.items.length
      return activeBoard.items[next]?.id ?? null
    })
  }, [activeBoard.items])

  const handleViewModeChange = useCallback((mode: UiLabViewMode) => {
    setViewMode(mode)
    if (mode === 'grid') setEditMode(false)
  }, [])

  const handleScaleChange = useCallback((value: number) => {
    setScale(clampUiScale(value))
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      const target = event.target instanceof HTMLElement ? event.target : null
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (
        target?.closest('input, textarea, select, [contenteditable="true"]') ||
        active?.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return
      }
      if (document.querySelector('.uilab-focus, .uilab-picker')) return
      event.preventDefault()
      if (key === 'y' || event.shiftKey) redoActiveBoard()
      else undoActiveBoard()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [redoActiveBoard, undoActiveBoard])

  const activeHistory = readBoardHistory(historyRef.current, activeBoard.id)
  const canUndo = activeHistory.past.length > 0
  const canRedo = activeHistory.future.length > 0

  return (
    <div
      className="uilab-app"
      data-composer-open={composerOpen ? 'true' : 'false'}
      data-view={viewMode}
      style={{ '--uilab-scale': scale } as CSSProperties}
    >
      <UiLabTopBar
        boards={store.boards}
        activeBoard={activeBoard}
        theme={theme}
        viewMode={viewMode}
        scale={scale}
        editMode={editMode}
        composerOpen={composerOpen}
        agentBusy={agentBusy}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undoActiveBoard}
        onRedo={redoActiveBoard}
        onSelectBoard={handleSelectBoard}
        onCreateBoard={handleCreateBoard}
        onDeleteBoard={handleDeleteBoard}
        onOpenPicker={() => setPickerOpen(true)}
        onToggleComposer={() => setComposerOpen((open) => !open)}
        onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
        onScaleChange={handleScaleChange}
        onViewModeChange={handleViewModeChange}
        onToggleEdit={() => setEditMode((current) => !current)}
      />

      {viewMode === 'canvas' ? (
        <UiLabCanvas
          key={activeBoard.id}
          board={activeBoard}
          catalog={catalog}
          theme={theme}
          scale={scale}
          editMode={editMode}
          revealItemId={revealItemId}
          onOpenItem={setFocusedItemId}
          onRemoveItem={handleRemoveItem}
          onMoveItem={handleMoveItem}
          onOpenPicker={() => setPickerOpen(true)}
          onOpenComposer={() => setComposerOpen(true)}
          onExitEdit={() => setEditMode(false)}
        />
      ) : (
        <main className="uilab-main uilab-main--grid">
          {activeBoard.items.length === 0 ? (
            <section className="uilab-empty" data-testid="empty-board">
              <div className="uilab-empty__mark" aria-hidden="true">✦</div>
              <h2>空的 Board</h2>
              <div className="uilab-empty__actions">
                <button type="button" className="uilab-primary-btn" onClick={() => setPickerOpen(true)}>
                  添加组件
                </button>
                <button type="button" className="uilab-glass-btn" onClick={() => setComposerOpen(true)}>
                  让 Agent 创作
                </button>
              </div>
            </section>
          ) : (
            <section className="uilab-grid" aria-label="Component board">
              {activeBoard.items.map((item, index) => (
                <UiLabCard
                  key={item.id}
                  item={item}
                  index={index}
                  catalog={catalog}
                  theme={theme}
                  scale={scale}
                  onOpen={setFocusedItemId}
                  onRemove={handleRemoveItem}
                />
              ))}
            </section>
          )}
        </main>
      )}

      <UiLabComposer
        open={composerOpen}
        board={activeBoard}
        busy={agentBusy}
        progress={
          agentBusy
            ? { status: activeRun?.status === 'running' ? 'running' : 'queued', detail: activeRun?.detail }
            : null
        }
        error={activeRun?.status === 'error' ? activeRun.error ?? 'Agent 更新失败' : null}
        lastSummary={
          activeRun?.status === 'error'
            ? null
            : activeRun?.status === 'done'
              ? activeRun.summary ?? activeBoard.lastAgent?.summary ?? null
              : activeBoard.lastAgent?.summary ?? null
        }
        onSubmit={handleRunAgent}
      />

      {focusedItem && (
        <UiLabFocusPanel
          item={focusedItem}
          index={focusedIndex}
          total={activeBoard.items.length}
          catalog={catalog}
          theme={theme}
          scale={scale}
          onClose={() => setFocusedItemId(null)}
          onPrev={() => stepFocus(-1)}
          onNext={() => stepFocus(1)}
          onRemove={handleRemoveItem}
        />
      )}

      {pickerOpen && (
        <UiLabCatalogPicker
          catalog={catalog}
          theme={theme}
          scale={scale}
          onAdd={handleAddCatalog}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {toast && (
        <div key={toast.id} className={`uilab-toast${toast.tone === 'error' ? ' is-error' : ''}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
          {toast.tone === 'error' ? '!' : '✓'}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  )
}
