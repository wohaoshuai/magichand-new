import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ForestState, TaskNode } from '../shared/types'
import { ActivityPanel } from './components/ActivityPanel'
import { Composer } from './components/Composer'
import { FocusOverlay } from './components/FocusOverlay'
import { ForestCanvas } from './components/ForestCanvas'
import { MobileForest } from './components/MobileForest'
import { NoticeStack } from './components/NoticeStack'
import { RuntimePopover } from './components/RuntimePopover'
import { TopBar } from './components/TopBar'
import { useForest } from './hooks/useForest'
import { useMediaQuery } from './hooks/useMediaQuery'
import { useTextScale } from './hooks/useTextScale'
import { countTasks } from './lib/format'
import type { Rect } from './lib/motion'

interface FocusState {
  nodeId: string
  origin: Rect
}

function LoadingScreen({ error }: { error: string | null }) {
  return (
    <div className="loading-screen">
      <div className="loading-brand">
        <span className="brand__name">Magic Hand</span>
        <span className="brand__sub">prompt forest</span>
      </div>
      <div className="loading-line">
        <span className="status-dot is-live" aria-hidden="true" />
        {error ? 'Waiting for the local API…' : 'Assembling the forest…'}
      </div>
      {error && <p className="loading-error">{error}</p>}
      <p className="loading-hint">
        Start the local API with <code>npm run dev</code> or <code>npm run dev:api</code>.
      </p>
    </div>
  )
}

export default function App() {
  const { state, connection, loadError, createTask, createNote, decideApproval } = useForest()
  const mobile = useMediaQuery('(max-width: 900px)')
  const {
    scale: textScale,
    stepScale,
    canDecrease: canDecreaseTextSize,
    canIncrease: canIncreaseTextSize,
  } = useTextScale()
  const [selectedSessionId, setSelectedSessionId] = useState<string | null | undefined>(undefined)
  const initialized = useRef(false)
  const [runtimeOpen, setRuntimeOpen] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)
  const [focus, setFocus] = useState<FocusState | null>(null)
  const [focusClosing, setFocusClosing] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | null>(null)

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 5_000)
  }, [])

  const handleTextScaleStep = useCallback(
    (direction: -1 | 1) => {
      const next = stepScale(direction)
      if (next !== textScale) showToast(`Text size: ${Math.round(next * 100)}%`)
    },
    [showToast, stepScale, textScale],
  )

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!state || initialized.current) return
    initialized.current = true
    let next: string | null
    const stored = window.localStorage.getItem('magichand:view')
    if (stored === 'root') {
      next = null
    } else if (stored && state.sessions.some((session) => session.id === stored)) {
      next = stored
    } else {
      next = state.sessions[0]?.id ?? null
    }
    setSelectedSessionId(next)
  }, [state])

  const selectSession = useCallback((id: string | null) => {
    setSelectedSessionId(id)
    setRuntimeOpen(false)
    setActivityOpen(false)
    window.localStorage.setItem('magichand:view', id ?? 'root')
  }, [])

  const activeSession = useMemo(
    () =>
      selectedSessionId
        ? state?.sessions.find((session) => session.id === selectedSessionId)
        : undefined,
    [selectedSessionId, state?.sessions],
  )
  const activeNodes = useMemo(
    () =>
      selectedSessionId
        ? (state?.nodes.filter((node) => node.sessionId === selectedSessionId) ?? [])
        : [],
    [selectedSessionId, state?.nodes],
  )
  const taskCounts = useMemo(() => countTasks(state?.nodes ?? []), [state?.nodes])

  const focusNode = focus ? state?.nodes.find((node) => node.id === focus.nodeId) : undefined
  const focusSession = focusNode
    ? state?.sessions.find((session) => session.id === focusNode.sessionId)
    : undefined
  const focusNodes = focusNode
    ? state?.nodes.filter((node) => node.sessionId === focusNode.sessionId) ?? []
    : []
  const focusIndex = focusNodes.findIndex((node) => node.id === focusNode?.id)

  useEffect(() => {
    if (focus && state && !focusNode) {
      setFocus(null)
      setFocusClosing(false)
    }
  }, [focus, focusNode, state])

  const openTask = useCallback((node: TaskNode, rect: DOMRect) => {
    setRuntimeOpen(false)
    setActivityOpen(false)
    setFocusClosing(false)
    setFocus({
      nodeId: node.id,
      origin: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    })
  }, [])

  const toggleRuntime = useCallback(() => {
    setActivityOpen(false)
    setRuntimeOpen((open) => !open)
  }, [])

  const toggleActivity = useCallback(() => {
    setRuntimeOpen(false)
    setActivityOpen((open) => !open)
  }, [])

  const handleCreate = useCallback(
    async (prompt: string, mode: 'inherit' | 'new') => {
      if (!state) return false
      try {
        const response = await createTask({
          prompt,
          mode,
          sessionId: mode === 'inherit' ? activeSession?.id ?? null : null,
        })
        if (response.session.id !== selectedSessionId) selectSession(response.session.id)
        return true
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not create the task.')
        return false
      }
    },
    [activeSession?.id, createTask, selectedSessionId, selectSession, showToast, state],
  )

  const handleCreateNote = useCallback(
    async (content: string) => {
      if (!activeSession) {
        showToast('Select a tree before adding a note.')
        return false
      }
      try {
        await createNote({ sessionId: activeSession.id, content })
        showToast('Note queued — the agent will read it and decide what to do.')
        return true
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not add the note.')
        return false
      }
    },
    [activeSession, createNote, showToast],
  )

  const handleDecide = useCallback(
    async (id: string, decision: 'allowed-once' | 'rejected' | 'cancelled') => {
      try {
        await decideApproval(id, decision)
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not answer the approval request.')
      }
    },
    [decideApproval, showToast],
  )

  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => {
      const input = document.getElementById('composer-input') as HTMLTextAreaElement | null
      input?.focus()
    })
  }, [])

  if (!state || selectedSessionId === undefined) {
    return <LoadingScreen error={connection === 'reconnecting' ? 'Reconnecting to the local API…' : loadError} />
  }

  const showIndex = () => selectSession(null)
  const showTasks = () => {
    if (selectedSessionId !== null) return
    if (state.sessions[0]) selectSession(state.sessions[0].id)
    else focusComposer()
  }
  const focusOpen = focus !== null && focusNode !== undefined
  const readableState: ForestState = state
  const activeCount = taskCounts.running + taskCounts.queued
  const metaParts = [
    `${readableState.sessions.length} ${readableState.sessions.length === 1 ? 'tree' : 'trees'}`,
    `${readableState.nodes.length} ${readableState.nodes.length === 1 ? 'node' : 'nodes'}`,
    ...(taskCounts.running ? [`${taskCounts.running} working`] : []),
    ...(taskCounts.queued ? [`${taskCounts.queued} queued`] : []),
    ...(taskCounts.done ? [`${taskCounts.done} done`] : []),
    ...(taskCounts.error ? [`${taskCounts.error} failed`] : []),
    ...(taskCounts.cancelled ? [`${taskCounts.cancelled} stopped`] : []),
  ]

  return (
    <div
      className={`app-shell ${focusOpen ? 'is-focus-open' : ''} ${
        focusClosing ? 'is-focus-closing' : ''
      }`}
    >
      <TopBar
        runtime={readableState.runtime}
        connection={connection}
        selectedSessionId={selectedSessionId}
        hasSessions={readableState.sessions.length > 0}
        activeCount={activeCount}
        onNewTask={focusComposer}
        onRuntime={toggleRuntime}
        onActivity={toggleActivity}
        onShowIndex={showIndex}
        onShowTasks={showTasks}
        textScale={textScale}
        canDecreaseTextSize={canDecreaseTextSize}
        canIncreaseTextSize={canIncreaseTextSize}
        onTextScaleStep={handleTextScaleStep}
      />

      {mobile ? (
        <MobileForest
          state={readableState}
          selectedSessionId={selectedSessionId}
          onSelectSession={selectSession}
          onOpenTask={openTask}
          onActivity={toggleActivity}
          blurred={focusOpen}
        />
      ) : (
        <ForestCanvas
          state={readableState}
          selectedSessionId={selectedSessionId}
          onSelectSession={selectSession}
          onOpenTask={openTask}
        />
      )}

      <div className="page-meta" aria-hidden="true">
        <span>{selectedSessionId ? activeSession?.title ?? 'Session' : 'Forest index'}</span>
        <span>{metaParts.join(' · ')}</span>
      </div>

      <Composer
        activeSession={activeSession}
        activeNodes={activeNodes}
        onCreate={handleCreate}
        onCreateNote={handleCreateNote}
      />

      <NoticeStack
        runtime={readableState.runtime}
        sessions={readableState.sessions}
        toast={toast}
        onDismissToast={() => setToast(null)}
        onDecide={handleDecide}
      />

      {runtimeOpen && (
        <RuntimePopover
          state={readableState}
          connection={connection}
          onClose={() => setRuntimeOpen(false)}
          textScale={textScale}
          canDecreaseTextSize={canDecreaseTextSize}
          canIncreaseTextSize={canIncreaseTextSize}
          onTextScaleStep={handleTextScaleStep}
        />
      )}

      {activityOpen && (
        <ActivityPanel
          state={readableState}
          onClose={() => setActivityOpen(false)}
          onSelectSession={selectSession}
        />
      )}

      {focusOpen && focus && focusNode && (
        <FocusOverlay
          node={focusNode}
          session={focusSession}
          index={focusIndex}
          originRect={focus.origin}
          onClosingStart={() => setFocusClosing(true)}
          onClosed={() => {
            setFocus(null)
            setFocusClosing(false)
          }}
        />
      )}
    </div>
  )
}
