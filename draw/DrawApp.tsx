import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { DrawFocusOverlay } from './components/DrawFocusOverlay'
import { DrawGraphComposer } from './components/DrawGraphComposer'
import { DrawTopBar } from './components/DrawTopBar'
import { GraphLayer } from './components/DrawGraphLayer'
import { DrawTreeBindModal } from './components/DrawTreeBindModal'
import { DrawNodeMenu } from './components/DrawNodeMenu'
import {
  FOCUS_TRANSITION_MS,
  fitLayerScene,
  focusPanelScene,
  focusPanelSpan,
  interpolateSceneView,
} from './layer-scene'
import { FOCUS_CLOSE_MS, detailCopyText, focusTargetRect } from './focus'
import {
  MULTI_EXPAND_ENABLED,
  ROOT_EXPANSION_ID,
  addChildExpansion,
  collapseExpansion,
  createRootExpansion,
  expandedAnchorIdsByPanel,
  expansionPath,
  expansionStack,
  findChildExpansion,
  persistExpandMode,
  readInitialExpandMode,
  retainExpansionPath,
  type ExpandMode,
} from './expansion'
import {
  CARD_DENSITY_STEP,
  clampCardDensity,
  persistCardDensity,
  readInitialCardDensity,
} from './density'
import {
  normalizeCardMode,
  persistCardMode,
  readInitialCardMode,
} from './card-mode'
import {
  MAX_SCALE,
  MIN_SCALE,
  ensureDetailModel,
  ensurePointsModel,
  ensureItemModel,
  graphGeometry,
  graphModels,
  loadDocument,
  nodeRect,
  resolveModel,
  startModel,
} from './graph-model'
import {
  DRAW_BOARDS_STORAGE_KEY,
  activeDrawBoards,
  archiveDrawBoard,
  archivedDrawBoards,
  bindDrawBoardTree,
  createEmptyDrawBoard,
  persistDrawBoardsStore,
  readDrawBoardsStore,
  restoreDrawBoard,
  setBoardNodeRun,
  unbindDrawBoardTree,
  updateBoardSessionId,
  type DrawBoard,
} from './boards'
import { DrawArchivePanel } from './components/DrawArchivePanel'
import { DrawLiveFeed } from './components/DrawLiveFeed'
import {
  diffDrawDocuments,
  liveFeedRowsFromDiff,
  type DrawLiveEdgeMark,
  type DrawLiveFeedBatch,
  type DrawLiveNodeMark,
  type DrawLiveSource,
} from './live-crud'
import { ensureGraphSession } from './graph-agent'
import {
  buildNodeRunPrompt,
  createDrawNodeRunTask,
  drawNodeRunFromTask,
  isDrawRunActive,
  nodeRunKey,
  splitNodeRunKey,
  type DrawNodeRun,
  type DrawTreeBinding,
} from './node-runs'
import { useDrawRunTracker } from './use-node-runs'
import { syncTreeTasksToBoard } from './tree-todo-sync'
import { tidyBoardLayout } from './tidy-layout'
import { aggregateChildRuns } from './run-aggregate'
import { DRAW_LONG_PRESS_MS, isLongPressPointer, longPressMoved } from './long-press'
import { buildExpansionLayout, type ExpansionTreeLayout } from './tree-layout'
import type {
  CardDisplayMode,
  DragState,
  DrawNode,
  ExpansionMap,
  GraphModel,
  Rect,
  View,
} from './types'
import { persistStoredScale, readStoredScale } from './scale'
import { hasTextSelection } from '../src/lib/selection'
import { clamp, copyText, prefersReducedMotion, readInitialTheme } from './utils'
import {
  PAN_FRICTION,
  PAN_MIN_FLING_SPEED,
  PAN_SAMPLE_RETENTION_MS,
  PAN_STOP_SPEED,
  decayAxis,
  panSlop,
  panVelocity,
} from '../src/lib/pan'

const initialBoardsStore = readDrawBoardsStore()
const initialBoard =
  initialBoardsStore.boards.find((board) => board.id === initialBoardsStore.activeBoardId) ??
  initialBoardsStore.boards[0]
loadDocument(initialBoard)

/** Mobile top bar becomes two rows (crumbs + controls), so reserve more top space. */
function cameraInsetsForViewport(composerOpen = false) {
  if (typeof window !== 'undefined' && window.innerWidth <= 720) {
    return { top: 136, bottom: composerOpen ? 190 : 36, side: 20 }
  }
  return composerOpen ? { bottom: 148 } : {}
}

/** Keep a short recent pointer-sample window for touch flick velocity. */
function pushPanSample(state: DragState, x: number, y: number, t: number): void {
  const previous = state.samples[state.samples.length - 1]
  const time = previous ? Math.max(previous.t, t) : t
  state.samples.push({ x, y, t: time })
  const cutoff = time - PAN_SAMPLE_RETENTION_MS
  while (state.samples.length > 2 && state.samples[1].t < cutoff) state.samples.shift()
}

interface DrawLongPressState {
  pointerId: number
  timer: number
  x: number
  y: number
  card: HTMLButtonElement
  expansionId: string
  nodeId: string
  fired: boolean
  onOtherPointerDown: (event: PointerEvent) => void
}

interface DrawTreeLinksProps {
  width: number
  height: number
  links: ExpansionTreeLayout['links']
  x: number
  y: number
  scale: number
}

/** Memoized SVG tree-link layer: camera moves are applied imperatively while
 *  hover/selection re-renders skip the whole link path list. */
const DrawTreeLinks = memo(function DrawTreeLinks({
  width,
  height,
  links,
  x,
  y,
  scale,
}: DrawTreeLinksProps) {
  return (
    <svg
      className="draw-tree-links"
      width={width * scale}
      height={height * scale}
      viewBox={`0 0 ${width} ${height}`}
      style={{
        transform: `translate3d(${x}px, ${y}px, 0)`,
      }}
      aria-hidden="true"
    >
      {links.map((link) => (
        <g key={link.id} className="draw-tree-link-group">
          {link.paths.map((d, index) => (
            <path key={`p-${index}`} className="draw-tree-link" d={d} />
          ))}
          {link.dots.map((dot, index) => (
            <circle key={`d-${index}`} cx={dot.x} cy={dot.y} r={2.4} />
          ))}
          {link.paths.map((d, index) => (
            <path key={`hit-${index}`} className="draw-tree-link-hit" d={d} />
          ))}
        </g>
      ))}
    </svg>
  )
})

export default function DrawApp() {
  const stageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const longPressRef = useRef<DrawLongPressState | null>(null)
  const keyboardNavRef = useRef(false)
  const lastCardRef = useRef<{ expansionId: string; id: string } | null>(null)
  const focusRevealFrame = useRef<number | null>(null)
  const enterTimer = useRef<number | null>(null)
  const sizeRef = useRef('')
  const hoveredTargetRef = useRef<{
    expansionId: string
    graphId: string
    nodeId: string
  } | null>(null)
  // Every expanded branch is a node in this expansion tree. Multiple leaves can
  // stay open at once; the active branch path drives the top-bar breadcrumb and
  // focus detail resolution.
  const [boards, setBoards] = useState<DrawBoard[]>(initialBoardsStore.boards)
  const [docRevision, setDocRevision] = useState(0)
  // Transient live CRUD marks keyed by graph then node id / edge key. They
  // drive card/edge create-update-delete transitions and are cleared on timer.
  const [liveNodeMarks, setLiveNodeMarks] = useState<
    Record<string, Record<string, DrawLiveNodeMark>>
  >({})
  const [liveEdgeMarks, setLiveEdgeMarks] = useState<
    Record<string, Record<string, DrawLiveEdgeMark>>
  >({})
  const [liveFeed, setLiveFeed] = useState<DrawLiveFeedBatch[]>([])
  const [activeBoardId, setActiveBoardId] = useState(initialBoardsStore.activeBoardId)
  const [composerOpen, setComposerOpen] = useState(false)
  const [archivePanelOpen, setArchivePanelOpen] = useState(false)
  const [contextMenu, setContextMenu] = useState<{
    boardId: string
    graphId: string
    expansionId: string
    nodeId: string
    x: number
    y: number
  } | null>(null)
  const [bindModal, setBindModal] = useState<{
    mode: 'run' | 'manage'
    boardId: string
    graphId?: string
    nodeId?: string
  } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimer = useRef<number | null>(null)
  const [expansions, setExpansions] = useState<ExpansionMap>(() =>
    createRootExpansion(
      initialBoard.startGraph,
      resolveModel(initialBoard.startGraph)?.title ?? startModel.title,
    ),
  )
  const [activeId, setActiveId] = useState<string>(ROOT_EXPANSION_ID)
  const [expandMode, setExpandMode] = useState<ExpandMode>(readInitialExpandMode)
  const [enterIds, setEnterIds] = useState<Set<string>>(() => new Set())
  // One shared camera for the whole tree. Navigating or expanding/collapsing
  // keeps this scale and only shifts the focus to the active panel.
  const [view, setView] = useState<View | null>(null)
  const [panning, setPanning] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedOrigin, setSelectedOrigin] = useState<Rect | null>(null)
  const [focusPhase, setFocusPhase] = useState<'origin' | 'open' | 'closing'>('origin')
  const [focusRect, setFocusRect] = useState<Rect | null>(null)
  const [copied, setCopied] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(readInitialTheme)
  const [density, setDensity] = useState<number>(readInitialCardDensity)
  const [cardMode, setCardMode] = useState<CardDisplayMode>(readInitialCardMode)
  const focusCloseTimer = useRef<number | null>(null)
  const focusCopyTimer = useRef<number | null>(null)
  const focusRafs = useRef<number[]>([])
  const viewAnimationFrame = useRef<number | null>(null)
  const panInertiaFrame = useRef<number | null>(null)
  const panSyncTimer = useRef<number | null>(null)
  const suppressClickRef = useRef(false)
  const clickResetTimer = useRef<number | null>(null)
  const focusInfoRef = useRef<HTMLDivElement | null>(null)

  // The camera ref is authoritative during imperative panning; React state is
  // only synced after the gesture settles, like Magic Hand's direct DOM pan.
  const viewRef = useRef<View | null>(view)
  // Last user-visible zoom scale; restored on the next open and used while
  // switching/updating boards so the canvas never resets to fit unexpectedly.
  const storedScaleRef = useRef<number | null>(readStoredScale())

  const activeExpansion = expansions[activeId] ?? expansions[ROOT_EXPANSION_ID]
  const activePath = useMemo(
    () => expansionPath(expansions, activeExpansion.id),
    [expansions, activeExpansion.id],
  )
  const stack = useMemo(
    () => expansionStack(expansions, activeExpansion.id),
    [expansions, activeExpansion.id],
  )
  const activeModel = resolveModel(activeExpansion.graphId) ?? startModel
  const activeView = view ?? { x: 0, y: 0, scale: storedScaleRef.current ?? 1 }
  const sceneLayout = useMemo(
    () => buildExpansionLayout(expansions, density, expandMode, cardMode),
    [expansions, density, expandMode, cardMode, docRevision],
  )
  const sceneLayoutRef = useRef<ExpansionTreeLayout>(sceneLayout)
  sceneLayoutRef.current = sceneLayout
  const activeIdRef = useRef(activeExpansion.id)
  activeIdRef.current = activeExpansion.id
  const expansionsRef = useRef(expansions)
  expansionsRef.current = expansions
  const expandModeRef = useRef(expandMode)
  expandModeRef.current = expandMode
  const densityRef = useRef(density)
  densityRef.current = density
  const cardModeRef = useRef(cardMode)
  cardModeRef.current = cardMode
  const activeBoards = useMemo(() => activeDrawBoards(boards), [boards])
  const archivedBoards = useMemo(() => archivedDrawBoards(boards), [boards])
  const activeBoard =
    activeBoards.find((board) => board.id === activeBoardId) ?? activeBoards[0] ?? boards[0]
  const activeBoardIdRef = useRef(activeBoard.id)
  activeBoardIdRef.current = activeBoard.id
  const activeBoardRef = useRef(activeBoard)
  activeBoardRef.current = activeBoard
  /** Graphs reference already loaded into the renderer's document cache. */
  const loadedGraphsRef = useRef(initialBoard.graphs)
  const activeModelRef = useRef(activeModel)
  activeModelRef.current = activeModel
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId
  const boardsRef = useRef(boards)
  boardsRef.current = boards
  const liveSeqRef = useRef(0)
  const liveTimersRef = useRef<Map<string, number>>(new Map())
  const pendingLiveSourceRef = useRef<DrawLiveSource | null>(null)
  const livePreviousRef = useRef<DrawBoard>(initialBoard)

  const trackedRunTaskIds = useMemo(() => {
    const ids = new Set<string>()
    for (const board of boards) {
      for (const run of Object.values(board.runs ?? {})) {
        if (run.taskId) ids.add(run.taskId)
      }
    }
    return [...ids]
  }, [boards])
  const boundBoardKey = useMemo(() => {
    const entries = new Set<string>()
    for (const board of boards) {
      if (!board.archivedAt && board.boundTreeId) {
        entries.add(`${board.id}@${board.boundTreeId}`)
      }
    }
    return [...entries].sort().join('|')
  }, [boards])
  const boundTreeKey = useMemo(() => {
    const ids = new Set<string>()
    for (const board of boards) {
      if (!board.archivedAt && board.boundTreeId) ids.add(board.boundTreeId)
    }
    return [...ids].sort().join('\n')
  }, [boards])
  const boundTreeIds = useMemo(
    () => (boundTreeKey ? boundTreeKey.split('\n') : []),
    [boundTreeKey],
  )
  const { snapshots: runSnapshots, ingestTask, treeTasks } = useDrawRunTracker(
    trackedRunTaskIds,
    boundTreeIds,
  )
  const runSnapshotsRef = useRef(runSnapshots)
  runSnapshotsRef.current = runSnapshots
  const nodeRunsByGraph = useMemo(() => {
    const byGraph: Record<string, Record<string, DrawNodeRun>> = {}
    for (const [key, stored] of Object.entries(activeBoard.runs ?? {})) {
      const parts = splitNodeRunKey(key)
      if (!parts || !activeBoard.graphs[parts.graphId]) continue
      const live = runSnapshots[stored.taskId] ?? stored
      const graphRuns = (byGraph[parts.graphId] ??= {})
      graphRuns[parts.nodeId] = live
    }
    return byGraph
  }, [activeBoard.runs, activeBoard.graphs, runSnapshots])
  // Fold runs from hidden child graphs into their parent cards so activity on
  // a leaf deep inside a layer still shows on the nearest visible parent.
  const runAggregatesByGraph = useMemo(
    () => aggregateChildRuns(activeBoard, nodeRunsByGraph),
    [activeBoard.graphs, nodeRunsByGraph],
  )
  const activeRunCount = useMemo(() => {
    let count = 0
    for (const stored of Object.values(activeBoard.runs ?? {})) {
      const live = runSnapshots[stored.taskId] ?? stored
      if (isDrawRunActive(live.status)) count += 1
    }
    return count
  }, [activeBoard.runs, runSnapshots])
  const composerOpenRef = useRef(composerOpen)
  composerOpenRef.current = composerOpen
  const archivePanelOpenRef = useRef(archivePanelOpen)
  archivePanelOpenRef.current = archivePanelOpen
  const bindModalOpenRef = useRef(Boolean(bindModal))
  bindModalOpenRef.current = Boolean(bindModal)
  const contextMenuOpenRef = useRef(Boolean(contextMenu))
  contextMenuOpenRef.current = Boolean(contextMenu)
  const expandedCardsByPanel = useMemo(
    () => expandedAnchorIdsByPanel(expansions),
    [expansions],
  )
  const selectedNode = selectedId ? activeModel.nodeById.get(selectedId) ?? null : null
  const stepIndex =
    selectedNode && selectedNode.order > 0
      ? activeModel.sequence.findIndex((node) => node.id === selectedNode.id)
      : -1
  const focusTarget =
    selectedNode && typeof window !== 'undefined'
      ? focusTargetRect(window.innerWidth, window.innerHeight)
      : null
  const focusRailItems =
    selectedNode && selectedNode.order > 0 && activeModel.sequence.length > 1
      ? Array.from(
          { length: Math.min(4, activeModel.sequence.length - 1) },
          (_, offset) => activeModel.sequence[(stepIndex + 1 + offset) % activeModel.sequence.length],
        ).filter((node) => node.id !== selectedNode.id)
      : []
  const focusContextTitle =
    selectedNode && selectedNode.title === activeModel.title && stack.length > 1
      ? resolveModel(stack[stack.length - 2].graphId)?.title ?? activeModel.title
      : activeModel.title

  const cancelFocusRafs = useCallback(() => {
    for (const frame of focusRafs.current) cancelAnimationFrame(frame)
    focusRafs.current = []
  }, [])

  const finishClose = useCallback(() => {
    if (focusCloseTimer.current !== null) {
      window.clearTimeout(focusCloseTimer.current)
      focusCloseTimer.current = null
    }
    setSelectedId(null)
    setSelectedOrigin(null)
    setFocusRect(null)
    setFocusPhase('origin')
    setCopied(false)
  }, [])

  const selectDetailNode = useCallback((id: string) => {
    setSelectedId(id)
    setCopied(false)
  }, [])

  const openDetail = (node: DrawNode, origin: Rect) => {
    if (focusCloseTimer.current !== null) {
      window.clearTimeout(focusCloseTimer.current)
      focusCloseTimer.current = null
    }
    if (focusCopyTimer.current !== null) {
      window.clearTimeout(focusCopyTimer.current)
      focusCopyTimer.current = null
    }
    cancelFocusRafs()
    setSelectedId(node.id)
    setSelectedOrigin(origin)
    setCopied(false)
    const target = focusTargetRect(window.innerWidth, window.innerHeight)
    if (prefersReducedMotion()) {
      setFocusRect(target)
      setFocusPhase('open')
      return
    }
    setFocusPhase('origin')
    setFocusRect(origin)
    const first = requestAnimationFrame(() => {
      const second = requestAnimationFrame(() => {
        focusRafs.current = []
        setFocusRect(target)
        setFocusPhase('open')
      })
      focusRafs.current.push(second)
    })
    focusRafs.current.push(first)
  }

  const closeDetail = useCallback(() => {
    if (!selectedId || focusPhase === 'closing') return
    cancelFocusRafs()
    if (focusCloseTimer.current !== null) {
      window.clearTimeout(focusCloseTimer.current)
      focusCloseTimer.current = null
    }
    setFocusPhase('closing')
    if (selectedOrigin) setFocusRect(selectedOrigin)
    if (prefersReducedMotion()) {
      finishClose()
      return
    }
    focusCloseTimer.current = window.setTimeout(() => {
      focusCloseTimer.current = null
      finishClose()
    }, FOCUS_CLOSE_MS + 40)
  }, [selectedId, focusPhase, selectedOrigin, cancelFocusRafs, finishClose])

  const copySelectedDetail = async () => {
    if (!selectedNode) return
    try {
      await copyText(detailCopyText(selectedNode))
      setCopied(true)
      if (focusCopyTimer.current !== null) window.clearTimeout(focusCopyTimer.current)
      focusCopyTimer.current = window.setTimeout(() => {
        focusCopyTimer.current = null
        setCopied(false)
      }, 1800)
    } catch {
      setCopied(false)
    }
  }

  useEffect(() => {
    setCopied(false)
    focusInfoRef.current?.scrollTo({ top: 0 })
  }, [selectedId])

  useEffect(() => {
    if (!selectedNode || focusPhase !== 'open') return
    const onResize = () => {
      setFocusRect(focusTargetRect(window.innerWidth, window.innerHeight))
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [selectedNode, focusPhase])

  const markEntering = (ids: string | string[] | null) => {
    if (enterTimer.current !== null) window.clearTimeout(enterTimer.current)
    enterTimer.current = null
    const list = ids === null ? [] : Array.isArray(ids) ? ids : [ids]
    setEnterIds(new Set(list))
    if (list.length > 0) {
      enterTimer.current = window.setTimeout(() => {
        enterTimer.current = null
        setEnterIds(new Set())
      }, 380)
    }
  }

  /** Apply a camera view directly to the stage DOM (tree links, layers, labels). */
  const applyViewToDom = useCallback((next: View) => {
    const stage = stageRef.current
    if (!stage) return
    const links = stage.querySelector<SVGElement>('.draw-tree-links')
    if (links) {
      // The SVG lays out at `scale` (viewBox stays in world units) so
      // non-scaling-stroke keeps every tree link exactly 1px at any zoom.
      links.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`
    }
    const scale = next.scale || 1
    for (const layer of stage.querySelectorAll<HTMLElement>('.draw-layer')) {
      const ox = Number(layer.dataset.offsetX ?? 0)
      const oy = Number(layer.dataset.offsetY ?? 0)
      // Layers and cards are laid out at the scaled size; the transform only pans.
      layer.style.transform = `translate3d(${next.x + ox * scale}px, ${next.y + oy * scale}px, 0)`
    }
  }, [])

  const cancelPanStateSync = useCallback(() => {
    if (panSyncTimer.current !== null) {
      window.clearTimeout(panSyncTimer.current)
      panSyncTimer.current = null
    }
  }, [])

  // Panning is applied directly to the DOM every frame and stays out of React
  // state: syncing the whole tree after a wheel/drag gesture would recreate
  // every layer and link just to reproduce the transform that is already on
  // screen. Camera state is synced by scale-changing operations instead.
  const syncPanStateNow = useCallback(() => {
    cancelPanStateSync()
  }, [cancelPanStateSync])

  const schedulePanStateSync = useCallback(() => {
    cancelPanStateSync()
  }, [cancelPanStateSync])

  // After any React commit, re-apply the authoritative camera so an unrelated
  // re-render can never snap the canvas back to a stale state view.
  useLayoutEffect(() => {
    if (viewRef.current) applyViewToDom(viewRef.current)
  })

  const cancelViewAnimation = useCallback(() => {
    if (viewAnimationFrame.current !== null) {
      cancelAnimationFrame(viewAnimationFrame.current)
      viewAnimationFrame.current = null
    }
    if (panInertiaFrame.current !== null) {
      cancelAnimationFrame(panInertiaFrame.current)
      panInertiaFrame.current = null
    }
  }, [])

  /** Glide the camera to a focus target along the focus transition curve. */
  const animateViewTo = useCallback(
    (target: View) => {
      cancelPanStateSync()
      const from = viewRef.current
      if (!from || prefersReducedMotion()) {
        cancelViewAnimation()
        viewRef.current = target
        setView(target)
        return
      }
      const dx = target.x - from.x
      const dy = target.y - from.y
      const ds = target.scale - from.scale
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(ds) < 0.0001) {
        cancelViewAnimation()
        viewRef.current = target
        setView(target)
        return
      }
      cancelViewAnimation()
      const sameScale = Math.abs(ds) < 0.0001
      const startedAt = performance.now()
      const tick = (now: number) => {
        const progress = Math.min(1, Math.max(0, (now - startedAt) / FOCUS_TRANSITION_MS))
        const next = progress >= 1 ? target : interpolateSceneView(from, target, progress)
        viewRef.current = next
        if (sameScale) {
          // Camera-only navigation keeps the scale, so update the already
          // laid-out layers directly and sync React once when it settles.
          applyViewToDom(next)
        } else {
          setView(next)
        }
        if (progress < 1) {
          viewAnimationFrame.current = requestAnimationFrame(tick)
        } else {
          viewAnimationFrame.current = null
          if (sameScale) setView(target)
        }
      }
      viewAnimationFrame.current = requestAnimationFrame(tick)
    },
    [applyViewToDom, cancelViewAnimation, cancelPanStateSync],
  )

  const fitCurrent = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    cancelViewAnimation()
    cancelPanStateSync()
    const next = fitLayerScene(sceneLayout, rect, cameraInsetsForViewport(composerOpenRef.current))
    viewRef.current = next
    setView(next)
  }, [sceneLayout, cancelViewAnimation, cancelPanStateSync])

  const repackFor = (nextDensity: number, nextCardMode: CardDisplayMode) => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nextLayout = buildExpansionLayout(expansions, nextDensity, expandMode, nextCardMode)
    const current = viewRef.current
    if (current) {
      animateViewTo(
        focusViewForLayout(
          nextLayout,
          expansions,
          activeExpansion.id,
          current.scale,
          rect,
        ),
      )
    } else {
      cancelPanStateSync()
      const nextView = fitLayerScene(
        nextLayout,
        rect,
        cameraInsetsForViewport(composerOpenRef.current),
      )
      viewRef.current = nextView
      setView(nextView)
    }
  }

  const changeDensity = (value: number) => {
    const next = clampCardDensity(value)
    if (next === density) return
    densityRef.current = next
    setDensity(next)
    persistCardDensity(next)
    repackFor(next, cardModeRef.current)
  }

  const changeCardMode = (value: CardDisplayMode) => {
    const next = normalizeCardMode(value)
    if (next === cardMode) return
    cardModeRef.current = next
    setCardMode(next)
    persistCardMode(next)
    repackFor(densityRef.current, next)
  }

  const stepDensity = (direction: -1 | 1) => {
    changeDensity(Math.round((density + direction * CARD_DENSITY_STEP) * 100) / 100)
  }

  const zoomBy = useCallback(
    (factor: number, centerX?: number, centerY?: number) => {
      const stage = stageRef.current
      if (!stage) return
      const rect = stage.getBoundingClientRect()
      const px = centerX ?? rect.width / 2
      const py = centerY ?? rect.height / 2
      cancelViewAnimation()
      cancelPanStateSync()
      const currentView = viewRef.current ?? { x: 0, y: 0, scale: 1 }
      const nextScale = clamp(currentView.scale * factor, MIN_SCALE, MAX_SCALE)
      const worldX = (px - currentView.x) / currentView.scale
      const worldY = (py - currentView.y) / currentView.scale
      const next = {
        scale: nextScale,
        x: px - worldX * nextScale,
        y: py - worldY * nextScale,
      }
      viewRef.current = next
      setView(next)
    },
    [cancelViewAnimation, cancelPanStateSync],
  )

  /**
   * Pan the shared camera by a wheel/trackpad delta without changing the card
   * scale. Matches the main board: scroll deltas move the content, so camera
   * coordinates move by the opposite amount.
   */
  const panBy = useCallback(
    (dx: number, dy: number) => {
      cancelViewAnimation()
      const currentView = viewRef.current ?? { x: 0, y: 0, scale: 1 }
      const next = {
        ...currentView,
        x: currentView.x - dx,
        y: currentView.y - dy,
      }
      viewRef.current = next
      applyViewToDom(next)
      schedulePanStateSync()
    },
    [cancelViewAnimation, applyViewToDom, schedulePanStateSync],
  )

  const viewScale = view?.scale ?? null

  useEffect(() => {
    if (viewScale === null) return
    storedScaleRef.current = viewScale
    persistStoredScale(viewScale)
  }, [viewScale])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    // First paint restores the remembered scale (falling back to fit);
    // later viewport changes keep the card scale and only re-center the
    // frontier layer.
    const reposition = (initial: boolean) => {
      const rect = stage.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const key = `${Math.round(rect.width)}x${Math.round(rect.height)}`
      if (key === sizeRef.current) return
      sizeRef.current = key
      cancelViewAnimation()
      cancelPanStateSync()
      const layout = sceneLayoutRef.current
      const insets = cameraInsetsForViewport(composerOpenRef.current)
      const current = viewRef.current
      let next: View
      if (initial || !current) {
        const remembered = storedScaleRef.current ?? readStoredScale()
        next =
          remembered !== null
            ? focusPanelScene(layout, activeIdRef.current, remembered, rect, insets)
            : fitLayerScene(layout, rect, insets)
      } else {
        next = focusPanelScene(layout, activeIdRef.current, current.scale, rect, insets)
      }
      viewRef.current = next
      setView(next)
    }
    reposition(true)
    const onResize = () => reposition(false)
    window.addEventListener('resize', onResize)
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null
    observer?.observe(stage)
    return () => {
      window.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }, [cancelViewAnimation, cancelPanStateSync])

  useEffect(() => {
    persistDrawBoardsStore({ version: 1, boards, activeBoardId: activeBoard.id })
  }, [boards, activeBoard.id])

  const showNotice = useCallback((message: string) => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    setNotice(message)
    noticeTimer.current = window.setTimeout(() => {
      noticeTimer.current = null
      setNotice(null)
    }, 4200)
  }, [])

  // Persist only meaningful transitions (queued/running/done/error/stop) so
  // high-frequency activity frames stay in memory without writing localStorage.
  useEffect(() => {
    setBoards((current) => {
      let changed = false
      const next = current.map((board) => {
        if (!board.runs) return board
        let runs: Record<string, DrawNodeRun> | null = null
        for (const [key, stored] of Object.entries(board.runs)) {
          const live = runSnapshots[stored.taskId]
          if (!live) continue
          if (
            live.status === stored.status &&
            live.outcome === stored.outcome &&
            live.error === stored.error &&
            live.todosDone === stored.todosDone &&
            live.todosTotal === stored.todosTotal &&
            (live.completedAt ?? null) === (stored.completedAt ?? null)
          ) {
            continue
          }
          runs ??= { ...board.runs }
          runs[key] = live
        }
        if (!runs) return board
        changed = true
        return { ...board, runs }
      })
      return changed ? next : current
    })
  }, [runSnapshots])

  // Auto-file tasks created in a bound tree into the board's P0/P1/P2 graphs.
  // syncTreeTasksToBoard is idempotent via the board's autoTodos ledger, so
  // re-running on every tree snapshot is cheap and preserves manual edits.
  useEffect(() => {
    if (treeTasks.length === 0) return
    setBoards((current) => {
      let changed = false
      const next = current.map((board) => {
        if (board.archivedAt || !board.boundTreeId) return board
        const tasks = treeTasks.filter((task) => task.sessionId === board.boundTreeId)
        if (tasks.length === 0) return board
        const result = syncTreeTasksToBoard(board, tasks)
        if (!result.changed) return board
        changed = true
        return result.board
      })
      return changed ? next : current
    })
  }, [treeTasks, boundBoardKey])

  // Reload the active graph document when auto-filing (or another state
  // update) replaces its graphs, without resetting camera or expanded layers.
  useEffect(() => {
    if (activeBoard.graphs === loadedGraphsRef.current) return
    loadedGraphsRef.current = activeBoard.graphs
    loadDocument(activeBoard)
    setDocRevision((value) => value + 1)
  }, [activeBoard])

  const clearLiveTimer = (key: string) => {
    const timer = liveTimersRef.current.get(key)
    if (timer !== undefined) {
      window.clearTimeout(timer)
      liveTimersRef.current.delete(key)
    }
  }

  const resetLiveTransitions = () => {
    for (const timer of liveTimersRef.current.values()) window.clearTimeout(timer)
    liveTimersRef.current.clear()
    setLiveNodeMarks({})
    setLiveEdgeMarks({})
    setLiveFeed([])
  }

  const scheduleLiveNodeClear = (
    graphId: string,
    nodeId: string,
    at: number,
    delay: number,
  ) => {
    const key = `node:${graphId}:${nodeId}:${at}`
    clearLiveTimer(key)
    const timer = window.setTimeout(() => {
      liveTimersRef.current.delete(key)
      setLiveNodeMarks((current) => {
        const graphMarks = current[graphId]
        if (!graphMarks || graphMarks[nodeId]?.at !== at) return current
        const nextGraph = { ...graphMarks }
        delete nextGraph[nodeId]
        const next = { ...current }
        if (Object.keys(nextGraph).length > 0) next[graphId] = nextGraph
        else delete next[graphId]
        return next
      })
    }, delay)
    liveTimersRef.current.set(key, timer)
  }

  const scheduleLiveEdgeClear = (
    graphId: string,
    edgeKey: string,
    at: number,
    delay: number,
  ) => {
    const key = `edge:${graphId}:${edgeKey}:${at}`
    clearLiveTimer(key)
    const timer = window.setTimeout(() => {
      liveTimersRef.current.delete(key)
      setLiveEdgeMarks((current) => {
        const graphMarks = current[graphId]
        if (!graphMarks || graphMarks[edgeKey]?.at !== at) return current
        const nextGraph = { ...graphMarks }
        delete nextGraph[edgeKey]
        const next = { ...current }
        if (Object.keys(nextGraph).length > 0) next[graphId] = nextGraph
        else delete next[graphId]
        return next
      })
    }, delay)
    liveTimersRef.current.set(key, timer)
  }

  const scheduleLiveFeedClear = (id: number, delay: number) => {
    const key = `feed:${id}`
    clearLiveTimer(key)
    const timer = window.setTimeout(() => {
      liveTimersRef.current.delete(key)
      setLiveFeed((current) => current.filter((batch) => batch.id !== id))
    }, delay)
    liveTimersRef.current.set(key, timer)
  }

  // Diff every document change of the active board (tree auto-file, graph
  // Agent, cross-tab storage sync) into per-node/edge CRUD transitions.
  useEffect(() => {
    const previous = livePreviousRef.current
    const pendingSource = pendingLiveSourceRef.current
    pendingLiveSourceRef.current = null
    if (previous.id !== activeBoard.id) {
      livePreviousRef.current = activeBoard
      resetLiveTransitions()
      return
    }
    const docChanged =
      previous.graphs !== activeBoard.graphs ||
      previous.title !== activeBoard.title ||
      previous.subtitle !== activeBoard.subtitle ||
      previous.description !== activeBoard.description ||
      previous.startGraph !== activeBoard.startGraph ||
      previous.phases !== activeBoard.phases
    livePreviousRef.current = activeBoard
    if (!docChanged) return
    const source: DrawLiveSource =
      pendingSource ??
      (previous.lastAgent !== activeBoard.lastAgent
        ? 'agent'
        : activeBoard.boundTreeId
          ? 'tree'
          : 'live')
    const diff = diffDrawDocuments(previous, activeBoard, {
      boardId: activeBoard.id,
      source,
    })
    if (diff.total === 0 && diff.documentFields.length === 0) return
    const at = ++liveSeqRef.current

    if (diff.nodeChanges.length > 0) {
      setLiveNodeMarks((current) => {
        const next = { ...current }
        for (const change of diff.nodeChanges) {
          const graphMarks = { ...(next[change.graphId] ?? {}) }
          graphMarks[change.nodeId] = { ...change, at, source }
          next[change.graphId] = graphMarks
        }
        return next
      })
      for (const change of diff.nodeChanges) {
        scheduleLiveNodeClear(
          change.graphId,
          change.nodeId,
          at,
          change.kind === 'delete' ? 680 : 1080,
        )
      }
    }
    if (diff.edgeChanges.length > 0) {
      setLiveEdgeMarks((current) => {
        const next = { ...current }
        for (const change of diff.edgeChanges) {
          const graphMarks = { ...(next[change.graphId] ?? {}) }
          graphMarks[change.edgeKey] = { ...change, at, source }
          next[change.graphId] = graphMarks
        }
        return next
      })
      for (const change of diff.edgeChanges) {
        scheduleLiveEdgeClear(
          change.graphId,
          change.edgeKey,
          at,
          change.kind === 'delete' ? 700 : 1020,
        )
      }
    }
    const rows = liveFeedRowsFromDiff(diff)
    if (rows.length > 0) {
      const batch: DrawLiveFeedBatch = {
        id: at,
        at,
        source,
        counts: diff.counts,
        rows,
        total: rows.length,
      }
      setLiveFeed((current) => [...current.slice(-2), batch])
      scheduleLiveFeedClear(at, 5200)
    }
  }, [activeBoard])

  useEffect(
    () => () => {
      for (const timer of liveTimersRef.current.values()) window.clearTimeout(timer)
      liveTimersRef.current.clear()
    },
    [],
  )

  useEffect(
    () => () => {
      const press = longPressRef.current
      if (!press) return
      window.clearTimeout(press.timer)
      window.removeEventListener('pointerdown', press.onOtherPointerDown, true)
      press.card.classList.remove('is-long-pressing')
      longPressRef.current = null
    },
    [],
  )

  // A right-click menu is transient: dismiss it on scroll, resize or Escape
  // (Escape itself is handled by the menu component) so no stale card action
  // stays floating after the canvas moves.
  useEffect(() => {
    if (!contextMenu) return
    const close = () => setContextMenu(null)
    window.addEventListener('wheel', close, { passive: true })
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('wheel', close)
      window.removeEventListener('resize', close)
    }
  }, [contextMenu])

  useEffect(() => {
    document.title = `Magic Hand — Draw · ${activeBoard.title}`
  }, [activeBoard.title])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('.draw-focus-layer')) {
        return
      }
      event.preventDefault()
      const rect = stage.getBoundingClientRect()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1
      const deltaX = (event.deltaX || 0) * unit
      const deltaY = (event.deltaY || 0) * unit

      // Trackpad pinch arrives as a ctrl/meta + wheel event in Chromium/Firefox.
      // Scale never changes from wheel/pinch gestures: only the zoom buttons and
      // Fit adjust scale, so swallow pinch/Ctrl-wheel without zooming or panning.
      if (event.ctrlKey || event.metaKey) {
        return
      }

      // Two-finger trackpad scrolling (and a plain mouse wheel) pans the
      // canvas like the main board instead of changing the scale.
      let dx = deltaX
      let dy = deltaY
      if (event.shiftKey && Math.abs(dx) < 0.01) {
        dx = dy
        dy = 0
      }
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return
      panBy(dx, dy)
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    // Safari sends gesture* events for trackpad pinch; block them so scale can
    // only be changed with the zoom buttons / Fit.
    const preventGesture = (event: Event) => event.preventDefault()
    const gestureEvents = ['gesturestart', 'gesturechange', 'gestureend']
    for (const type of gestureEvents) {
      stage.addEventListener(type as string, preventGesture, { passive: false })
    }
    return () => {
      stage.removeEventListener('wheel', onWheel)
      for (const type of gestureEvents) {
        stage.removeEventListener(type as string, preventGesture)
      }
    }
  }, [zoomBy, panBy])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    try {
      window.localStorage.setItem('magichand.theme', theme)
    } catch {
      // storage can be unavailable in private mode; the theme still applies to this tab.
    }
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff')
  }, [theme])

  useEffect(() => {
    return () => {
      if (enterTimer.current !== null) window.clearTimeout(enterTimer.current)
      if (focusCloseTimer.current !== null) window.clearTimeout(focusCloseTimer.current)
      if (focusCopyTimer.current !== null) window.clearTimeout(focusCopyTimer.current)
      if (focusRevealFrame.current !== null) cancelAnimationFrame(focusRevealFrame.current)
      if (viewAnimationFrame.current !== null) cancelAnimationFrame(viewAnimationFrame.current)
      if (panSyncTimer.current !== null) window.clearTimeout(panSyncTimer.current)
      if (clickResetTimer.current !== null) window.clearTimeout(clickResetTimer.current)
      if (panInertiaFrame.current !== null) cancelAnimationFrame(panInertiaFrame.current)
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
      for (const frame of focusRafs.current) cancelAnimationFrame(frame)
    }
  }, [])

  // Remember whether focus arrives from the keyboard (Tab / arrows) so mouse
  // clicks never trigger the auto-expand-on-focus path before their click runs.
  useEffect(() => {
    const onPointerDownCapture = () => {
      keyboardNavRef.current = false
    }
    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.key === 'Tab' || event.key.startsWith('Arrow')) {
        keyboardNavRef.current = true
      }
    }
    window.addEventListener('pointerdown', onPointerDownCapture, true)
    window.addEventListener('keydown', onKeyDownCapture, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDownCapture, true)
      window.removeEventListener('keydown', onKeyDownCapture, true)
    }
  }, [])

  /**
   * Camera target for the active branch at a preserved scale. The row layout
   * keeps the active panel itself in view (focusPanelSpan is reserved for
   * keyboard auto-expand where the focused parent and new child stay together).
   */
  const focusViewForLayout = (
    layout: ExpansionTreeLayout,
    _expansionsMap: ExpansionMap,
    targetId: string,
    scale: number,
    rect: DOMRect,
  ) => {
    const insets = cameraInsetsForViewport(composerOpenRef.current)
    return focusPanelScene(layout, targetId, scale, rect, insets)
  }

  const resolveChildModel = (parentModel: GraphModel, node: DrawNode): GraphModel => {
    const hasExplicitGraph = Boolean(node.graph && graphModels[node.graph])
    return node.kind === 'contract'
      ? ensureItemModel(parentModel.id, node)
      : hasExplicitGraph && node.graph
        ? graphModels[node.graph]
        : node.points?.length
          ? ensurePointsModel(parentModel.id, node)
          : ensureDetailModel(parentModel.id, node)
  }

  /** Final leaf cards (items and bullet cards) open Focus directly. */
  const isDirectDetailNode = (node: DrawNode): boolean => node.kind === 'item'

  /**
   * Nudge a camera view only when the given card is outside the safe area.
   * This is the previous focus behavior, with symmetric horizontal margins
   * of at least 20% of the viewport width and symmetric vertical margins of
   * at least 15% of the viewport height (plus room for the focused card's
   * 1.04x hover growth) so edge cases near any edge are never clipped. The
   * top bound still clears the top bar / breadcrumb pill when that is taller
   * than the 15% margin.
   */
  const viewWithNodeInSafeArea = (
    view: View,
    layout: ExpansionTreeLayout,
    expansionId: string,
    nodeId: string,
    rect: DOMRect,
  ): View => {
    const band = layout.bands.find((item) => item.id === expansionId)
    if (!band) return view
    const model = resolveModel(band.graphId) ?? startModel
    const node = model.nodeById.get(nodeId)
    if (!node) return view
    if (rect.width <= 0 || rect.height <= 0) return view
    const scale = view.scale
    const geometry = graphGeometry(model, densityRef.current, cardModeRef.current)
    const cardRect = nodeRect(node, geometry)
    const cardW = cardRect.width * scale
    const cardH = cardRect.height * scale
    const cardLeft =
      rect.left + view.x + (band.offsetX + cardRect.left) * scale
    const cardTop =
      rect.top + view.y + (band.offsetY + cardRect.top) * scale
    const crumbsRect = document.querySelector('.draw-crumbs')?.getBoundingClientRect()
    const topbarRect = document.querySelector('.draw-topbar')?.getBoundingClientRect()
    const hoverGrowX = cardW * 0.025
    const hoverGrowY = cardH * 0.025
    // Symmetric safe margins: 20% of the viewport width on left/right and 15%
    // of the viewport height on top/bottom, always clearing the top bar too.
    const sideMargin = Math.max(12, rect.width * 0.2)
    const verticalMargin = Math.max(12, rect.height * 0.15)
    const topBound = Math.max(
      rect.top + verticalMargin + hoverGrowY,
      (crumbsRect?.bottom ?? 64) + 14,
      topbarRect ? topbarRect.bottom + 10 : 0,
    )
    const bottomBound = rect.bottom - verticalMargin - hoverGrowY
    const leftBound = rect.left + sideMargin + hoverGrowX
    const rightBound = rect.right - sideMargin - hoverGrowX
    let dx = 0
    let dy = 0
    if (cardLeft < leftBound) dx = leftBound - cardLeft
    else if (cardLeft + cardW > rightBound) dx = rightBound - (cardLeft + cardW)
    if (cardTop < topBound) dy = topBound - cardTop
    else if (cardTop + cardH > bottomBound) dy = bottomBound - (cardTop + cardH)
    if (Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5) return view
    return { ...view, x: view.x + dx, y: view.y + dy }
  }

  const applyExpansionChange = (
    nextExpansions: ExpansionMap,
    nextActiveId: string,
    options: {
      enteringIds?: string[] | null
      focusSpan?: { fromId: string; toId: string } | null
      focusTargetId?: string
      revealNode?: { expansionId: string; nodeId: string } | null
      mode?: ExpandMode
    } = {},
  ) => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const layoutMode = options.mode ?? expandMode
    const nextLayout = buildExpansionLayout(
      nextExpansions,
      density,
      layoutMode,
      cardModeRef.current,
    )
    const currentView = viewRef.current
    const baseView = currentView
      ? options.focusSpan
        ? focusPanelSpan(
            nextLayout,
            options.focusSpan.fromId,
            options.focusSpan.toId,
            currentView.scale,
            rect,
            cameraInsetsForViewport(composerOpenRef.current),
          )
        : focusViewForLayout(
            nextLayout,
            nextExpansions,
            options.focusTargetId ?? nextActiveId,
            currentView.scale,
            rect,
          )
      : fitLayerScene(nextLayout, rect, cameraInsetsForViewport(composerOpenRef.current))
    const targetView =
      currentView && options.revealNode
        ? viewWithNodeInSafeArea(
            baseView,
            nextLayout,
            options.revealNode.expansionId,
            options.revealNode.nodeId,
            rect,
          )
        : baseView
    if (currentView) {
      animateViewTo(targetView)
    } else {
      cancelViewAnimation()
      cancelPanStateSync()
      viewRef.current = targetView
      setView(targetView)
    }
    setContextMenu(null)
    hoveredTargetRef.current = null
    setExpansions(nextExpansions)
    setActiveId(nextActiveId)
    markEntering(options.enteringIds ?? null)
    cancelFocusRafs()
    if (focusCloseTimer.current !== null) {
      window.clearTimeout(focusCloseTimer.current)
      focusCloseTimer.current = null
    }
    setSelectedId(null)
    setSelectedOrigin(null)
    setFocusRect(null)
    setFocusPhase('origin')
    setCopied(false)
  }

  /**
   * After keyboard (arrow / Tab) movement, only nudge the camera when the
   * focused card is outside the safe area (keeping the previous focus
   * behavior). Horizontal safe margins are at least 20% of the viewport width
   * and vertical safe margins at least 15% of the viewport height so extreme
   * cases near any edge remain fully visible.
   */
  const ensureFocusedCardVisible = () => {
    const stage = stageRef.current
    const active = document.activeElement
    if (!stage || !(active instanceof HTMLElement) || !active.classList.contains('draw-card')) return
    const expansionId =
      active.closest<HTMLElement>('.draw-layer')?.dataset.expansionId ?? ''
    const nodeId = active.dataset.nodeId ?? ''
    const rect = stage.getBoundingClientRect()
    const current = viewRef.current
    if (!expansionId || !nodeId || rect.width <= 0 || rect.height <= 0 || !current) return
    const target = viewWithNodeInSafeArea(
      current,
      sceneLayoutRef.current,
      expansionId,
      nodeId,
      rect,
    )
    if (Math.abs(target.x - current.x) > 0.5 || Math.abs(target.y - current.y) > 0.5) {
      animateViewTo(target)
    }
  }

  const scheduleEnsureFocusedCardVisible = () => {
    if (focusRevealFrame.current !== null) cancelAnimationFrame(focusRevealFrame.current)
    focusRevealFrame.current = requestAnimationFrame(() => {
      focusRevealFrame.current = requestAnimationFrame(() => {
        focusRevealFrame.current = null
        ensureFocusedCardVisible()
      })
    })
  }

  /**
   * Keyboard focus auto-expands the focused node by adding its child graph to
   * the expansion tree while keeping other expanded branches visible. DOM focus
   * stays on the focused card. Item cards are leaves and only open on Enter.
   */
  const handleCardFocus = (expansionId: string, node: DrawNode) => {
    lastCardRef.current = { expansionId, id: node.id }
    if (!keyboardNavRef.current) return
    if (selectedId) return
    const parentExpansion = expansions[expansionId]
    if (!parentExpansion) return
    if (isDirectDetailNode(node)) {
      if (activeId !== expansionId) setActiveId(expansionId)
      scheduleEnsureFocusedCardVisible()
      return
    }
    const parentModel = resolveModel(parentExpansion.graphId) ?? startModel
    const existing = findChildExpansion(expansions, expansionId, node.id)
    if (existing) {
      if (activeId !== existing.id) {
        const nextExpansions =
          expandMode === 'single'
            ? retainExpansionPath(expansions, existing.id)
            : expansions
        applyExpansionChange(nextExpansions, existing.id, {
          focusSpan: { fromId: expansionId, toId: existing.id },
          revealNode: { expansionId, nodeId: node.id },
        })
      } else {
        scheduleEnsureFocusedCardVisible()
      }
      return
    }
    const childModel = resolveChildModel(parentModel, node)
    const baseExpansions =
      expandMode === 'single'
        ? retainExpansionPath(expansions, expansionId)
        : expansions
    const { expansions: nextExpansions, child } = addChildExpansion(
      baseExpansions,
      parentExpansion,
      node.id,
      childModel.id,
      childModel.title,
    )
    applyExpansionChange(nextExpansions, child.id, {
      enteringIds: [child.id],
      focusSpan: { fromId: expansionId, toId: child.id },
      revealNode: { expansionId, nodeId: node.id },
    })
  }

  const handleCardClick = (expansionId: string, node: DrawNode, rect: Rect) => {
    const parentExpansion = expansions[expansionId]
    if (!parentExpansion) return
    if (isDirectDetailNode(node)) {
      if (activeId !== expansionId) setActiveId(expansionId)
      openDetail(node, rect)
      return
    }
    const parentModel = resolveModel(parentExpansion.graphId) ?? startModel
    const existing = findChildExpansion(expansions, expansionId, node.id)
    if (existing) {
      const { expansions: nextExpansions, removed } = collapseExpansion(expansions, existing.id)
      if (removed.size === 0) return
      const nextActiveId = removed.has(activeId) ? expansionId : activeId
      applyExpansionChange(nextExpansions, nextActiveId, { focusTargetId: nextActiveId })
      return
    }
    const childModel = resolveChildModel(parentModel, node)
    const baseExpansions =
      expandMode === 'single'
        ? retainExpansionPath(expansions, expansionId)
        : expansions
    const { expansions: nextExpansions, child } = addChildExpansion(
      baseExpansions,
      parentExpansion,
      node.id,
      childModel.id,
      childModel.title,
    )
    applyExpansionChange(nextExpansions, child.id, {
      enteringIds: [child.id],
      focusTargetId: child.id,
    })
  }

  const collapseActiveExpansion = () => {
    const current = expansions[activeId]
    if (!current || !current.parentId) return
    const { expansions: nextExpansions, removed } = collapseExpansion(expansions, activeId)
    if (removed.size === 0) return
    applyExpansionChange(nextExpansions, current.parentId, {
      focusTargetId: current.parentId,
    })
  }

  const goBack = () => collapseActiveExpansion()

  const activateCrumb = (index: number) => {
    const target = activePath[index]
    if (!target || target.id === activeId) return
    const nextExpansions =
      expandMode === 'single'
        ? retainExpansionPath(expansions, target.id)
        : expansions
    applyExpansionChange(nextExpansions, target.id, { focusTargetId: target.id })
  }

  const changeExpandMode = (mode: ExpandMode) => {
    if (!MULTI_EXPAND_ENABLED || mode === expandMode) return
    persistExpandMode(mode)
    setExpandMode(mode)
    const nextExpansions =
      mode === 'single' ? retainExpansionPath(expansions, activeId) : expansions
    applyExpansionChange(nextExpansions, activeId, {
      focusTargetId: activeId,
      mode,
    })
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        archivePanelOpenRef.current ||
        bindModalOpenRef.current ||
        contextMenuOpenRef.current
      ) {
        return
      }
      const target = event.target instanceof HTMLElement ? event.target : null
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (
        target?.closest('.draw-graph-composer-wrap') ||
        active?.closest('.draw-graph-composer-wrap')
      ) {
        return
      }
      if (event.key === 'Escape') {
        if (selectedNode) {
          event.preventDefault()
          closeDetail()
          return
        }
        if (activeExpansion.parentId) {
          event.preventDefault()
          collapseActiveExpansion()
        }
        return
      }

      // Inside the detail focus overlay only ← / → switch siblings.
      if (selectedNode) {
        if (focusPhase === 'closing' || selectedNode.order <= 0) return
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        const direction = event.key === 'ArrowRight' ? 1 : -1
        const next = activeModel.sequence[stepIndex + direction]
        if (next) {
          event.preventDefault()
          selectDetailNode(next.id)
        }
        return
      }

      if (
        !event.key.startsWith('Arrow') ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      ) {
        return
      }

      if (
        target?.closest('input, textarea, select, [contenteditable="true"]') ||
        active?.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return
      }

      const stage = stageRef.current
      if (!stage) return
      const cards = [...stage.querySelectorAll<HTMLButtonElement>('.draw-card')]
      if (cards.length === 0) return
      event.preventDefault()
      keyboardNavRef.current = true

      const expansionOf = (card: HTMLButtonElement) =>
        card.closest<HTMLElement>('.draw-layer')?.dataset.expansionId ?? ''
      const layerOf = (card: HTMLButtonElement) =>
        Number(card.closest('.draw-layer')?.getAttribute('data-layer-depth') ?? 0)

      let current = active?.closest<HTMLButtonElement>('.draw-card') ?? null
      if (current && !stage.contains(current)) current = null
      if (!current) {
        const remembered = lastCardRef.current
        current =
          (remembered
            ? cards.find(
                (card) =>
                  card.dataset.nodeId === remembered.id &&
                  expansionOf(card) === remembered.expansionId,
              )
            : undefined) ??
          cards.find((card) => expansionOf(card) === activeExpansion.id) ??
          cards[0]
        current.focus({ preventScroll: true })
        return
      }

      const currentRect = current.getBoundingClientRect()
      if (currentRect.width <= 0 || currentRect.height <= 0) return
      const cur = {
        layer: layerOf(current),
        cx: currentRect.left + currentRect.width / 2,
        cy: currentRect.top + currentRect.height / 2,
      }

      // ArrowUp follows the tree: first a card directly above in the same
      // layer (previous row), otherwise the card that opened this layer.
      if (event.key === 'ArrowUp') {
        let rowAbove: HTMLButtonElement | null = null
        let rowScore = Number.POSITIVE_INFINITY
        for (const card of cards) {
          if (card === current || layerOf(card) !== cur.layer) continue
          const rect = card.getBoundingClientRect()
          if (rect.width <= 0 || rect.height <= 0) continue
          const overlap =
            Math.min(currentRect.right, rect.right) - Math.max(currentRect.left, rect.left)
          const dy = rect.top + rect.height / 2 - cur.cy
          if (overlap <= 0 || dy >= -6) continue
          const score = -dy + Math.abs(rect.left + rect.width / 2 - cur.cx) * 0.8
          if (score < rowScore) {
            rowScore = score
            rowAbove = card
          }
        }
        if (rowAbove) {
          rowAbove.focus({ preventScroll: true })
          return
        }
        if (cur.layer > 1) {
          const expansionId = expansionOf(current)
          const expansion = expansions[expansionId]
          if (expansion?.parentId && expansion.anchorNodeId) {
            const parentCard = cards.find(
              (card) =>
                expansionOf(card) === expansion.parentId &&
                card.dataset.nodeId === expansion.anchorNodeId,
            )
            if (parentCard) {
              parentCard.focus({ preventScroll: true })
              return
            }
          }
        }
      }

      const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
      const sign = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
      let best: HTMLButtonElement | null = null
      let bestScore = Number.POSITIVE_INFINITY

      for (const card of cards) {
        if (card === current) continue
        const rect = card.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) continue
        const cx = rect.left + rect.width / 2
        const cy = rect.top + rect.height / 2
        const dx = cx - cur.cx
        const dy = cy - cur.cy
        const primary = horizontal ? dx * sign : dy * sign
        if (primary <= 6) continue
        let score: number
        if (horizontal) {
          const overlap = Math.min(currentRect.bottom, rect.bottom) - Math.max(currentRect.top, rect.top)
          score = primary + Math.abs(dy) * 1.8
          if (overlap <= 0) score += 600
          if (layerOf(card) !== cur.layer) score += 400
        } else {
          const overlap = Math.min(currentRect.right, rect.right) - Math.max(currentRect.left, rect.left)
          score = primary + Math.abs(dx) * 1.2
          if (overlap <= 0) score += 260
          if (layerOf(card) === cur.layer) score += 80
        }
        if (score < bestScore) {
          bestScore = score
          best = card
        }
      }

      if (best) best.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    selectedNode,
    focusPhase,
    stepIndex,
    activeModel,
    expansions,
    activeExpansion.id,
    activeId,
    expandMode,
    closeDetail,
    selectDetailNode,
  ])

  /** Touch/pen flick: coast the camera with Magic Hand's exponential friction. */
  const startPanInertia = (vx: number, vy: number) => {
    if (panInertiaFrame.current !== null) cancelAnimationFrame(panInertiaFrame.current)
    let last = performance.now()
    let velocityX = vx
    let velocityY = vy
    const step = (now: number) => {
      const current = viewRef.current
      if (!current) {
        panInertiaFrame.current = null
        return
      }
      const dt = clamp((now - last) / 1000, 0.001, 0.032)
      last = now
      const x = decayAxis(current.x, velocityX, dt, PAN_FRICTION)
      const y = decayAxis(current.y, velocityY, dt, PAN_FRICTION)
      velocityX = x.velocity
      velocityY = y.velocity
      const next = { ...current, x: x.position, y: y.position }
      viewRef.current = next
      applyViewToDom(next)
      if (Math.abs(velocityX) < PAN_STOP_SPEED && Math.abs(velocityY) < PAN_STOP_SPEED) {
        panInertiaFrame.current = null
        syncPanStateNow()
        return
      }
      panInertiaFrame.current = requestAnimationFrame(step)
    }
    panInertiaFrame.current = requestAnimationFrame(step)
  }

  const resetSuppressClickSoon = () => {
    if (clickResetTimer.current !== null) window.clearTimeout(clickResetTimer.current)
    clickResetTimer.current = window.setTimeout(() => {
      suppressClickRef.current = false
      clickResetTimer.current = null
    }, 0)
  }

  const cancelLongPress = () => {
    const press = longPressRef.current
    if (!press) return
    window.clearTimeout(press.timer)
    window.removeEventListener('pointerdown', press.onOtherPointerDown, true)
    press.card.classList.remove('is-long-pressing')
    longPressRef.current = null
  }

  const openNodeContextMenu = (
    expansionId: string,
    nodeId: string,
    x: number,
    y: number,
  ) => {
    const expansion = expansionsRef.current[expansionId]
    if (!expansion) return
    const board = activeBoardRef.current
    const node = board.graphs[expansion.graphId]?.nodes.find(
      (item) => item.id === nodeId,
    )
    if (!node) return
    lastCardRef.current = { expansionId, id: node.id }
    hoveredTargetRef.current = {
      expansionId,
      graphId: expansion.graphId,
      nodeId: node.id,
    }
    setContextMenu({
      boardId: board.id,
      graphId: expansion.graphId,
      expansionId,
      nodeId: node.id,
      x,
      y,
    })
  }

  const armLongPress = (
    event: ReactPointerEvent<HTMLDivElement>,
    card: HTMLButtonElement,
  ) => {
    cancelLongPress()
    const pointerType = event.pointerType || 'mouse'
    if (!isLongPressPointer(pointerType)) return
    if (event.button !== 0 || !event.isPrimary) return
    if (card.dataset.liveGhost === 'true') return
    const expansionId =
      card.closest<HTMLElement>('.draw-layer')?.dataset.expansionId ?? ''
    const nodeId = card.dataset.nodeId ?? ''
    if (!expansionId || !nodeId) return
    const state: DrawLongPressState = {
      pointerId: event.pointerId,
      timer: 0,
      x: event.clientX,
      y: event.clientY,
      card,
      expansionId,
      nodeId,
      fired: false,
      onOtherPointerDown: (other: PointerEvent) => {
        // Tapping anywhere else (or a second finger) cancels the pending press.
        if (other.pointerId !== state.pointerId) cancelLongPress()
      },
    }
    state.timer = window.setTimeout(() => {
      if (longPressRef.current !== state) return
      state.fired = true
      card.classList.remove('is-long-pressing')
      // Suppress the click/tap that follows a long press: it should open the
      // node menu, not expand/collapse the card.
      suppressClickRef.current = true
      if (clickResetTimer.current !== null) {
        window.clearTimeout(clickResetTimer.current)
        clickResetTimer.current = null
      }
      try {
        if (typeof navigator.vibrate === 'function') navigator.vibrate(10)
      } catch {
        // Haptic feedback is best-effort.
      }
      // Some mobile browsers fire their own contextmenu around the same time.
      // If it already opened the menu, keep its position instead of reopening.
      if (!contextMenuOpenRef.current) {
        openNodeContextMenu(state.expansionId, state.nodeId, state.x, state.y)
      }
    }, DRAW_LONG_PRESS_MS)
    card.classList.add('is-long-pressing')
    window.addEventListener('pointerdown', state.onOtherPointerDown, true)
    longPressRef.current = state
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pendingPress = longPressRef.current
    if (pendingPress && pendingPress.pointerId !== event.pointerId) cancelLongPress()
    if (event.button !== 0 || !event.isPrimary || dragRef.current) return
    const target = event.target instanceof Element ? event.target : null
    const pointerType = event.pointerType || 'mouse'
    if (
      target?.closest(
        'input, textarea, select, [contenteditable="true"], .draw-focus-layer, .draw-crumbs',
      )
    ) {
      return
    }
    // Text on cards and pills is selectable: mouse drags select it instead of
    // panning, and touch/pen drags on an existing selection adjust the
    // selection first, matching the main Magic Hand canvas.
    if (
      pointerType !== 'mouse' &&
      hasTextSelection() &&
      target?.closest('.draw-card')
    ) {
      return
    }
    // The whole map is draggable with any pointer, including mouse drags that
    // start on a card/pill. A plain click/tap still clicks because panning
    // only engages after the movement slop, and the trailing click is
    // suppressed once a pan actually starts.
    if (pointerType === 'mouse' && target?.closest('a, label')) {
      return
    }
    const stage = stageRef.current
    if (!stage) return
    const hadCameraMotion = panInertiaFrame.current !== null
    cancelViewAnimation()
    const pendingPanSync = panSyncTimer.current !== null
    cancelPanStateSync()
    const dragView = viewRef.current ?? activeView
    viewRef.current = dragView
    if (pendingPanSync || hadCameraMotion) setView(dragView)
    if (clickResetTimer.current !== null) {
      window.clearTimeout(clickResetTimer.current)
      clickResetTimer.current = null
    }
    suppressClickRef.current = false
    dragRef.current = {
      pointerId: event.pointerId,
      pointerType,
      slop: panSlop(pointerType),
      startX: event.clientX,
      startY: event.clientY,
      anchorX: event.clientX,
      anchorY: event.clientY,
      originX: dragView.x,
      originY: dragView.y,
      scale: dragView.scale,
      active: false,
      samples: [{ x: event.clientX, y: event.clientY, t: performance.now() }],
    }
    const card = target?.closest<HTMLButtonElement>('.draw-card')
    if (card) armLongPress(event, card)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const press = longPressRef.current
    if (
      press &&
      press.pointerId === event.pointerId &&
      longPressMoved(press.x, press.y, event.clientX, event.clientY)
    ) {
      cancelLongPress()
    }
    if (drag.pointerType === 'mouse' && event.buttons === 0) {
      endDrag(event)
      return
    }
    const native = event.nativeEvent
    const coalesced =
      typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : []
    const now = performance.now()
    if (coalesced.length > 0) {
      const lastStamp = coalesced[coalesced.length - 1].timeStamp
      const hasStamps = Number.isFinite(lastStamp) && lastStamp > 0
      for (const item of coalesced) {
        const age =
          hasStamps && Number.isFinite(item.timeStamp)
            ? Math.max(0, Math.min(64, lastStamp - item.timeStamp))
            : 0
        pushPanSample(drag, item.clientX, item.clientY, now - age)
      }
    } else {
      pushPanSample(drag, event.clientX, event.clientY, now)
    }

    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.active) {
      const distance = Math.hypot(dx, dy)
      if (distance <= drag.slop) return
      drag.active = true
      cancelLongPress()
      // Start at the slop boundary so the pan eases in instead of jumping.
      const ratio = drag.slop / distance
      drag.anchorX = drag.startX + dx * ratio
      drag.anchorY = drag.startY + dy * ratio
      suppressClickRef.current = true
      setPanning(true)
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Older Safari builds can throw if the pointer already ended.
      }
    }

    const currentView = viewRef.current ?? { x: drag.originX, y: drag.originY, scale: drag.scale }
    const next = {
      ...currentView,
      x: drag.originX + (event.clientX - drag.anchorX),
      y: drag.originY + (event.clientY - drag.anchorY),
    }
    viewRef.current = next
    applyViewToDom(next)
  }

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    const press = longPressRef.current
    const longPressFired = Boolean(
      press && press.pointerId === event.pointerId && press.fired,
    )
    if (press && press.pointerId === event.pointerId) cancelLongPress()
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) {
      if (longPressFired) resetSuppressClickSoon()
      return
    }
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId)
      } catch {
        // The browser may already have released capture on cancel.
      }
    }
    if (!drag.active) {
      if (longPressFired) resetSuppressClickSoon()
      return
    }
    setPanning(false)
    if (clickResetTimer.current !== null) window.clearTimeout(clickResetTimer.current)
    clickResetTimer.current = window.setTimeout(() => {
      suppressClickRef.current = false
      clickResetTimer.current = null
    }, 0)
    const now = performance.now()
    const velocity =
      cancelled || event.type === 'pointercancel'
        ? { x: 0, y: 0 }
        : panVelocity(drag.samples, now)
    if (
      drag.pointerType !== 'mouse' &&
      !prefersReducedMotion() &&
      Math.hypot(velocity.x, velocity.y) >= PAN_MIN_FLING_SPEED
    ) {
      startPanInertia(velocity.x, velocity.y)
      return
    }
    syncPanStateNow()
  }

  const onClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return
    suppressClickRef.current = false
    if (clickResetTimer.current !== null) {
      window.clearTimeout(clickResetTimer.current)
      clickResetTimer.current = null
    }
    event.preventDefault()
    event.stopPropagation()
  }

  const goToStep = (offset: number) => {
    if (stepIndex < 0) return
    const next = activeModel.sequence[stepIndex + offset]
    if (next) selectDetailNode(next.id)
  }

  /** Load a board document into the renderer and restart from its root graph. */
  const syncBoardToCanvas = (board: DrawBoard) => {
    setContextMenu(null)
    hoveredTargetRef.current = null
    loadDocument(board)
    loadedGraphsRef.current = board.graphs
    const rootModel = resolveModel(board.startGraph) ?? startModel
    const nextExpansions = createRootExpansion(board.startGraph, rootModel.title)
    cancelViewAnimation()
    cancelFocusRafs()
    if (focusCloseTimer.current !== null) {
      window.clearTimeout(focusCloseTimer.current)
      focusCloseTimer.current = null
    }
    if (enterTimer.current !== null) {
      window.clearTimeout(enterTimer.current)
      enterTimer.current = null
    }
    setExpansions(nextExpansions)
    setActiveId(ROOT_EXPANSION_ID)
    setEnterIds(new Set())
    setSelectedId(null)
    setSelectedOrigin(null)
    setFocusRect(null)
    setFocusPhase('origin')
    setCopied(false)
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const layout = buildExpansionLayout(
      nextExpansions,
      densityRef.current,
      expandModeRef.current,
      cardModeRef.current,
    )
    const insets = cameraInsetsForViewport(composerOpenRef.current)
    const scale = viewRef.current?.scale ?? storedScaleRef.current ?? readStoredScale()
    cancelPanStateSync()
    const nextView =
      scale !== null
        ? focusPanelScene(layout, ROOT_EXPANSION_ID, scale, rect, insets)
        : fitLayerScene(layout, rect, insets)
    viewRef.current = nextView
    setView(nextView)
  }

  const selectBoard = (boardId: string) => {
    if (boardId === activeBoardIdRef.current) return
    const next = boards.find((board) => board.id === boardId && !board.archivedAt)
    if (!next) return
    activeBoardIdRef.current = next.id
    setActiveBoardId(next.id)
    syncBoardToCanvas(next)
  }

  const createBoard = () => {
    const board = createEmptyDrawBoard(boards)
    setBoards((current) => [...current, board])
    setActiveBoardId(board.id)
    activeBoardIdRef.current = board.id
    composerOpenRef.current = true
    setComposerOpen(true)
    syncBoardToCanvas(board)
    // Mirror Magic Hand's "New tree": open the graph's own agent tree right away.
    void ensureGraphSession(board)
      .then((sessionId) => {
        setBoards((current) =>
          current.map((item) =>
            item.id === board.id ? updateBoardSessionId(item, sessionId) : item,
          ),
        )
      })
      .catch(() => {
        // Offline or signed out: the first prompt will retry and explain the error.
      })
  }

  const archiveBoard = (boardId: string) => {
    const target = boards.find((board) => board.id === boardId)
    if (!target || target.archivedAt) return
    const remaining = boards.filter((board) => board.id !== boardId && !board.archivedAt)
    // Keep at least one active graph so the canvas always has a board to show.
    if (remaining.length === 0) return
    const updated = boards.map((board) =>
      board.id === boardId ? archiveDrawBoard(board) : board,
    )
    setBoards(updated)
    if (boardId === activeBoardIdRef.current) {
      const index = boards.findIndex((board) => board.id === boardId)
      const next =
        remaining.find((board) => boards.indexOf(board) > index) ?? remaining[0]
      activeBoardIdRef.current = next.id
      setActiveBoardId(next.id)
      syncBoardToCanvas(next)
    }
  }

  const restoreBoard = (boardId: string) => {
    setBoards((current) =>
      current.map((board) =>
        board.id === boardId && board.archivedAt ? restoreDrawBoard(board) : board,
      ),
    )
  }

  const handleBoardUpdated = (updated: DrawBoard) => {
    pendingLiveSourceRef.current = 'agent'
    setBoards((current) =>
      current.map((board) => {
        if (board.id !== updated.id) return board
        // Agent replies from before an archive must not silently unarchive it.
        return board.archivedAt ? { ...updated, archivedAt: board.archivedAt } : updated
      }),
    )
    if (updated.id === activeBoardIdRef.current) syncBoardToCanvas(updated)
  }

  const tidyActiveBoard = () => {
    const board = activeBoardRef.current
    const result = tidyBoardLayout(board)
    if (!result.changed) {
      showNotice('当前 Board 已经很整齐了')
      return
    }
    pendingLiveSourceRef.current = 'live'
    setBoards((current) =>
      current.map((item) => (item.id === board.id ? result.board : item)),
    )
  }

  const handleBoardSession = (boardId: string, sessionId: string) => {
    setBoards((current) =>
      current.map((board) =>
        board.id === boardId ? updateBoardSessionId(board, sessionId) : board,
      ),
    )
  }

  const startNodeRunWithBoard = async (board: DrawBoard, graphId: string, nodeId: string) => {
    const node = board.graphs[graphId]?.nodes.find((item) => item.id === nodeId)
    if (!node) {
      showNotice('找不到这个节点。')
      return
    }
    const treeId = board.boundTreeId
    if (!treeId) {
      setContextMenu(null)
      setBindModal({
        mode: 'run',
        boardId: board.id,
        graphId,
        nodeId,
      })
      return
    }
    const key = nodeRunKey(graphId, nodeId)
    const stored = board.runs?.[key]
    const live = stored ? runSnapshotsRef.current[stored.taskId] ?? stored : undefined
    if (live && isDrawRunActive(live.status)) {
      showNotice(`「${node.title}」正在运行中…`)
      return
    }
    try {
      const prompt = buildNodeRunPrompt(board, graphId, node)
      const task = await createDrawNodeRunTask(treeId, prompt)
      const record = drawNodeRunFromTask(task, {
        startedAt: new Date().toISOString(),
      })
      ingestTask(task)
      setBoards((current) =>
        current.map((item) =>
          item.id === board.id ? setBoardNodeRun(item, key, record) : item,
        ),
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      showNotice(`启动 RUN 失败：${message}`)
    }
  }

  const requestRunNode = (boardId: string, graphId: string, nodeId: string) => {
    const board = boardsRef.current.find((item) => item.id === boardId)
    if (!board) return
    setContextMenu(null)
    if (!board.boundTreeId) {
      setBindModal({
        mode: 'run',
        boardId: board.id,
        graphId,
        nodeId,
      })
      return
    }
    void startNodeRunWithBoard(board, graphId, nodeId)
  }

  const closeBindModal = useCallback(() => setBindModal(null), [])
  const closeContextMenu = useCallback(() => setContextMenu(null), [])

  const handleTreeConfirm = (tree: DrawTreeBinding) => {
    const modal = bindModal
    if (!modal) return
    const board = boardsRef.current.find((item) => item.id === modal.boardId)
    if (!board) {
      setBindModal(null)
      return
    }
    const bound = bindDrawBoardTree(board, tree)
    setBoards((current) =>
      current.map((item) => (item.id === board.id ? bindDrawBoardTree(item, tree) : item)),
    )
    setBindModal(null)
    showNotice(`已绑定 Tree：${tree.name}`)
    if (modal.mode === 'run' && modal.graphId && modal.nodeId) {
      void startNodeRunWithBoard(bound, modal.graphId, modal.nodeId)
    }
  }

  const handleTreeUnbind = () => {
    const modal = bindModal
    if (!modal) return
    setBoards((current) =>
      current.map((item) =>
        item.id === modal.boardId ? unbindDrawBoardTree(item) : item,
      ),
    )
    setBindModal(null)
    showNotice('已解除 Tree 绑定')
  }

  // Memoized TopBar/Composer/GraphLayer receive ref-backed action wrappers so
  // hover/camera state changes don't recreate every callback and force those
  // subtrees to re-render.
  const actionsRef = useRef({
    selectBoard,
    createBoard,
    archiveBoard,
    restoreBoard,
    handleBoardUpdated,
    tidyActiveBoard,
    handleBoardSession,
    goBack,
    activateCrumb,
    stepDensity,
    changeCardMode,
    changeExpandMode,
    requestRunNode,
  })
  actionsRef.current = {
    selectBoard,
    createBoard,
    archiveBoard,
    restoreBoard,
    handleBoardUpdated,
    tidyActiveBoard,
    handleBoardSession,
    goBack,
    activateCrumb,
    stepDensity,
    changeCardMode,
    changeExpandMode,
    requestRunNode,
  }
  const stableSelectBoard = useCallback(
    (boardId: string) => actionsRef.current.selectBoard(boardId),
    [],
  )
  const stableCreateBoard = useCallback(() => actionsRef.current.createBoard(), [])
  const stableArchiveBoard = useCallback(
    (boardId: string) => actionsRef.current.archiveBoard(boardId),
    [],
  )
  const stableRestoreBoard = useCallback(
    (boardId: string) => actionsRef.current.restoreBoard(boardId),
    [],
  )
  const openArchivePanel = useCallback(() => setArchivePanelOpen(true), [])
  const closeArchivePanel = useCallback(() => setArchivePanelOpen(false), [])
  const stableBoardUpdated = useCallback(
    (board: DrawBoard) => actionsRef.current.handleBoardUpdated(board),
    [],
  )
  const stableTidyBoard = useCallback(() => actionsRef.current.tidyActiveBoard(), [])
  const stableBoardSession = useCallback(
    (boardId: string, sessionId: string) => actionsRef.current.handleBoardSession(boardId, sessionId),
    [],
  )
  const stableGoBack = useCallback(() => actionsRef.current.goBack(), [])
  const stableCrumb = useCallback(
    (index: number) => actionsRef.current.activateCrumb(index),
    [],
  )
  const stableDensityStep = useCallback(
    (direction: -1 | 1) => actionsRef.current.stepDensity(direction),
    [],
  )
  const stableCardModeChange = useCallback(
    (mode: CardDisplayMode) => actionsRef.current.changeCardMode(mode),
    [],
  )
  const stableExpandModeChange = useCallback(
    (mode: ExpandMode) => actionsRef.current.changeExpandMode(mode),
    [],
  )
  const toggleTheme = useCallback(
    () => setTheme((current) => (current === 'dark' ? 'light' : 'dark')),
    [],
  )
  const toggleGraphComposer = useCallback(() => {
    setComposerOpen((open) => {
      composerOpenRef.current = !open
      return !open
    })
  }, [])

  // GraphLayer/DrawCard are memoized; keep their handlers referentially stable
  // so hover and camera state never invalidate every card in every layer.
  const handleCardClickRef = useRef(handleCardClick)
  handleCardClickRef.current = handleCardClick
  const handleCardFocusRef = useRef(handleCardFocus)
  handleCardFocusRef.current = handleCardFocus
  const stableCardClick = useCallback(
    (expansionId: string, node: DrawNode, rect: Rect) =>
      handleCardClickRef.current(expansionId, node, rect),
    [],
  )
  const stableCardFocus = useCallback(
    (expansionId: string, node: DrawNode) =>
      handleCardFocusRef.current(expansionId, node),
    [],
  )
  const handleCardHoverRef = useRef<(expansionId: string, nodeId: string | null) => void>(
    () => {},
  )
  handleCardHoverRef.current = (expansionId, nodeId) => {
    if (!nodeId) {
      if (hoveredTargetRef.current?.expansionId === expansionId) {
        hoveredTargetRef.current = null
      }
      return
    }
    const expansion = expansionsRef.current[expansionId]
    if (!expansion) return
    hoveredTargetRef.current = {
      expansionId,
      graphId: expansion.graphId,
      nodeId,
    }
  }
  const stableCardHover = useCallback(
    (expansionId: string, nodeId: string | null) =>
      handleCardHoverRef.current(expansionId, nodeId),
    [],
  )
  const handleCardContextMenuRef = useRef(
    (expansionId: string, node: DrawNode, x: number, y: number) => {
      openNodeContextMenu(expansionId, node.id, x, y)
    },
  )
  const stableCardContextMenu = useCallback(
    (expansionId: string, node: DrawNode, x: number, y: number) =>
      handleCardContextMenuRef.current(expansionId, node, x, y),
    [],
  )

  // Cmd/Ctrl + Enter runs the focused/hovered draw node (or the node open in
  // the detail overlay). Cmd+R is intentionally not used because browsers
  // reserve it for reload. If the board has no bound tree, the binding modal opens.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (event.key !== 'Enter' || event.repeat) return
      if (
        archivePanelOpenRef.current ||
        bindModalOpenRef.current ||
        contextMenuOpenRef.current
      ) {
        return
      }
      const targetEl = event.target instanceof HTMLElement ? event.target : null
      const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (
        targetEl?.closest(
          'input, textarea, select, [contenteditable="true"], [role="textbox"]',
        ) ||
        activeEl?.closest(
          '.draw-graph-composer-wrap, input, textarea, select, [contenteditable="true"]',
        )
      ) {
        return
      }
      const board = activeBoardRef.current
      if (!board) return
      const request = (graphId: string, nodeId: string) => {
        event.preventDefault()
        event.stopPropagation()
        actionsRef.current.requestRunNode(board.id, graphId, nodeId)
      }

      if (selectedIdRef.current) {
        const model = activeModelRef.current
        if (model.nodeById.has(selectedIdRef.current)) {
          request(model.id, selectedIdRef.current)
          return
        }
      }

      const resolveCard = (card: HTMLElement) => {
        const nodeId = card.dataset.nodeId
        const expansionId =
          card.closest<HTMLElement>('.draw-layer')?.dataset.expansionId ?? ''
        if (!nodeId || !expansionId) return null
        const expansion = expansionsRef.current[expansionId]
        if (!expansion) return null
        if (!board.graphs[expansion.graphId]?.nodes.some((item) => item.id === nodeId)) {
          return null
        }
        return { graphId: expansion.graphId, nodeId }
      }

      const focusedCard = activeEl?.closest<HTMLElement>('.draw-card') ?? null
      if (focusedCard) {
        const target = resolveCard(focusedCard)
        if (target) {
          request(target.graphId, target.nodeId)
          return
        }
      }

      const hovered = hoveredTargetRef.current
      if (hovered) {
        const expansion = expansionsRef.current[hovered.expansionId]
        if (
          expansion &&
          board.graphs[expansion.graphId]?.nodes.some((item) => item.id === hovered.nodeId)
        ) {
          request(expansion.graphId, hovered.nodeId)
          return
        }
      }

      const last = lastCardRef.current
      if (last) {
        const expansion = expansionsRef.current[last.expansionId]
        if (
          expansion &&
          board.graphs[expansion.graphId]?.nodes.some((item) => item.id === last.id)
        ) {
          request(expansion.graphId, last.id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  // Another tab / agent writing the shared browser store should appear live:
  // merge the incoming boards, keep our active board if it still exists, and
  // let the document diff effect animate the CRUD delta.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== DRAW_BOARDS_STORAGE_KEY || !event.newValue) return
      let incoming: ReturnType<typeof readDrawBoardsStore>
      try {
        incoming = readDrawBoardsStore()
      } catch {
        return
      }
      if (!Array.isArray(incoming.boards) || incoming.boards.length === 0) return
      const localActiveId = activeBoardIdRef.current
      const localActive = boardsRef.current.find(
        (board) => board.id === localActiveId && !board.archivedAt,
      )
      const keepLocal = incoming.boards.some(
        (board) => board.id === localActiveId && !board.archivedAt,
      )
      const activeIncoming = incoming.boards.find((board) => board.id === localActiveId)
      const docKey = (board: DrawBoard) =>
        JSON.stringify({
          title: board.title,
          subtitle: board.subtitle,
          description: board.description ?? '',
          startGraph: board.startGraph,
          phases: board.phases,
          graphs: board.graphs,
        })
      const activeDocChanged = Boolean(
        localActive &&
          activeIncoming &&
          docKey(localActive) !== docKey(activeIncoming),
      )
      if (JSON.stringify(incoming.boards) !== JSON.stringify(boardsRef.current)) {
        if (activeDocChanged) pendingLiveSourceRef.current = 'external'
        setBoards(incoming.boards)
      }
      if (!keepLocal) {
        const replacement =
          incoming.boards.find(
            (board) => board.id === incoming.activeBoardId && !board.archivedAt,
          ) ?? incoming.boards.find((board) => !board.archivedAt)
        if (replacement && replacement.id !== localActiveId) {
          activeBoardIdRef.current = replacement.id
          setActiveBoardId(replacement.id)
          syncBoardToCanvas(replacement)
        }
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
    // Listeners read the latest board/id refs, so one subscription is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const contextMenuNode =
    contextMenu && contextMenu.boardId === activeBoard.id
      ? activeBoard.graphs[contextMenu.graphId]?.nodes.find(
          (item) => item.id === contextMenu.nodeId,
        ) ?? null
      : null
  const contextMenuRun = contextMenu
    ? nodeRunsByGraph[contextMenu.graphId]?.[contextMenu.nodeId]
    : undefined
  const bindModalBoard = bindModal
    ? boards.find((board) => board.id === bindModal.boardId) ?? null
    : null
  const bindPendingNodeTitle =
    bindModal?.graphId && bindModal?.nodeId && bindModalBoard
      ? bindModalBoard.graphs[bindModal.graphId]?.nodes.find(
          (item) => item.id === bindModal.nodeId,
        )?.title
      : undefined

  return (
    <div
      className={`draw-app${panning ? ' is-panning' : ''}${selectedNode ? ' is-focus-open' : ''}${selectedNode && focusPhase === 'closing' ? ' is-focus-closing' : ''}${composerOpen ? ' is-composer-open' : ''}`}
    >
      <DrawTopBar
        stack={stack}
        activeModel={activeModel}
        docSubtitle={activeBoard.subtitle}
        activeView={activeView}
        density={density}
        cardMode={cardMode}
        expandMode={expandMode}
        theme={theme}
        boards={activeBoards}
        archivedCount={archivedBoards.length}
        activeBoard={activeBoard}
        onSelectBoard={stableSelectBoard}
        onCreateBoard={stableCreateBoard}
        onArchiveBoard={stableArchiveBoard}
        onShowArchived={openArchivePanel}
        onBack={stableGoBack}
        onCrumb={stableCrumb}
        onZoomBy={zoomBy}
        onFit={fitCurrent}
        onDensityStep={stableDensityStep}
        onCardModeChange={stableCardModeChange}
        onTidyLayout={stableTidyBoard}
        onExpandModeChange={stableExpandModeChange}
        onToggleTheme={toggleTheme}
        graphComposerOpen={composerOpen}
        onToggleGraphComposer={toggleGraphComposer}
      />

      <div
        ref={stageRef}
        className="draw-stage"
        onClickCapture={onClickCapture}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => endDrag(event)}
        onPointerCancel={(event) => endDrag(event, true)}
        onLostPointerCapture={(event) => endDrag(event, true)}
      >
        {sceneLayout.bands.length > 1 && (
          <DrawTreeLinks
            width={sceneLayout.width}
            height={sceneLayout.height}
            links={sceneLayout.links}
            x={activeView.x}
            y={activeView.y}
            scale={activeView.scale}
          />
        )}

        {sceneLayout.bands.map((band) => {
          const model = resolveModel(band.graphId) ?? startModel
          const isFrontier = band.id === activeId
          const layerSelectedId = band.id === activeId ? selectedId : null
          const expandedIds = expandedCardsByPanel.get(band.id)
          return (
            <GraphLayer
              // Include the board id so switching boards with the same graph id
              // never reuses stale memoized cards/edges from the previous board.
              key={`${activeBoard.id}-layer-${band.id}`}
              model={model}
              depth={band.depth}
              expansionId={band.id}
              expandedIds={expandedIds}
              view={{
                x: activeView.x + band.offsetX * activeView.scale,
                y: activeView.y + band.offsetY * activeView.scale,
                scale: activeView.scale,
              }}
              className={`is-tree-layer${isFrontier ? ' is-frontier' : ' is-ancestor'}${enterIds.has(band.id) ? ' is-tree-entering' : ''}`}
              offsetX={band.offsetX}
              offsetY={band.offsetY}
              activeId={layerSelectedId}
              interactive
              density={density}
              cardMode={cardMode}
              nodeRuns={nodeRunsByGraph[band.graphId]}
              runAggregates={runAggregatesByGraph[band.graphId]}
              liveNodes={liveNodeMarks[band.graphId]}
              liveEdges={liveEdgeMarks[band.graphId]}
              onCardClick={stableCardClick}
              onCardFocus={stableCardFocus}
              onCardHover={stableCardHover}
              onCardContextMenu={stableCardContextMenu}
            />
          )
        })}

        <div className="draw-veil draw-veil--top" aria-hidden="true" />
        <div className="draw-veil draw-veil--bottom" aria-hidden="true" />
        <div className="draw-veil draw-veil--left" aria-hidden="true" />
        <div className="draw-veil draw-veil--right" aria-hidden="true" />

        {activeModel.nodes.length === 0 && (
          <div className="draw-empty-graph">
            <span className="draw-empty-graph__icon" aria-hidden="true">
              <svg viewBox="0 0 20 20">
                <rect x="2.8" y="3.2" width="6" height="4.2" rx="1.1" />
                <rect x="11.2" y="3.2" width="6" height="4.2" rx="1.1" />
                <rect x="7" y="12.6" width="6" height="4.2" rx="1.1" />
                <path d="M5.8 7.4v2.6h8.4V7.4M10 10v2.6" />
              </svg>
            </span>
            <h2>这张图表还是空的</h2>
            <p>
              {composerOpen
                ? '在下方输入 prompt 描述你想创建的图表，Agent 会生成卡片和连线。'
                : '点击顶栏「编辑图表」打开 prompt，描述你想创建的图表，让 Agent 生成卡片和连线。'}
            </p>
          </div>
        )}

      </div>

      <DrawLiveFeed batches={liveFeed} />

      {activeBoard.boundTreeId && (
        <button
          type="button"
          className={`draw-tree-badge${activeRunCount > 0 ? ' is-running' : ''}`}
          data-bound-tree-id={activeBoard.boundTreeId}
          onClick={() => {
            setContextMenu(null)
            setBindModal({ mode: 'manage', boardId: activeBoard.id })
          }}
          aria-label={`已绑定 Tree：${activeBoard.boundTreeName || '未命名 Tree'}，点击更换绑定`}
          title={`已绑定 Tree：${activeBoard.boundTreeName || '未命名 Tree'} · 点击更换绑定`}
        >
          <svg className="draw-tree-badge__icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 14V8.4M8 8.4 4.4 4.8M8 8.4l3.6-3.6M8 8.4V4.2" />
            <circle cx="8" cy="3.2" r="1.3" />
            <circle cx="3.8" cy="4.1" r="1.3" />
            <circle cx="12.2" cy="4.1" r="1.3" />
          </svg>
          <span className="draw-tree-badge__label">TREE</span>
          <span className="draw-tree-badge__name">
            {activeBoard.boundTreeName || '未命名 Tree'}
          </span>
          {activeRunCount > 0 && (
            <span className="draw-tree-badge__live" aria-hidden="true">
              <i />
              {activeRunCount}
            </span>
          )}
        </button>
      )}

      <DrawGraphComposer
        open={composerOpen}
        boards={activeBoards}
        activeBoard={activeBoard}
        onSelectBoard={stableSelectBoard}
        onCreateBoard={stableCreateBoard}
        onBoardUpdated={stableBoardUpdated}
        onBoardSession={stableBoardSession}
      />

      {archivePanelOpen && (
        <DrawArchivePanel
          boards={archivedBoards}
          onClose={closeArchivePanel}
          onRestore={stableRestoreBoard}
        />
      )}

      {notice && (
        <div className="draw-toast" role="status" aria-live="polite">
          {notice}
        </div>
      )}

      {contextMenu && contextMenuNode && contextMenu.boardId === activeBoard.id && (
        <DrawNodeMenu
          node={contextMenuNode}
          run={contextMenuRun}
          boundTreeName={activeBoard.boundTreeName}
          x={contextMenu.x}
          y={contextMenu.y}
          onRun={() => {
            const menu = contextMenu
            setContextMenu(null)
            actionsRef.current.requestRunNode(menu.boardId, menu.graphId, menu.nodeId)
          }}
          onClose={closeContextMenu}
        />
      )}

      {bindModal && bindModalBoard && (
        <DrawTreeBindModal
          board={bindModalBoard}
          mode={bindModal.mode}
          pendingNodeTitle={bindPendingNodeTitle}
          onConfirm={handleTreeConfirm}
          onClose={closeBindModal}
          onUnbind={bindModalBoard.boundTreeId ? handleTreeUnbind : undefined}
        />
      )}

      {selectedNode && focusRect && focusTarget && (
        <DrawFocusOverlay
          selectedNode={selectedNode}
          focusPhase={focusPhase}
          focusRect={focusRect}
          focusTarget={focusTarget}
          focusContextTitle={focusContextTitle}
          activeModel={activeModel}
          stepIndex={stepIndex}
          focusRailItems={focusRailItems}
          focusInfoRef={focusInfoRef}
          copied={copied}
          closeDetail={closeDetail}
          copySelectedDetail={() => void copySelectedDetail()}
          goToStep={goToStep}
          selectDetailNode={selectDetailNode}
        />
      )}
    </div>
  )
}
