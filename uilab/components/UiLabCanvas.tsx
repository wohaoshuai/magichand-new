import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  CANVAS_ITEM_HEIGHT,
  CANVAS_ITEM_WIDTH,
  CANVAS_TITLE_HEIGHT,
  hasCanvasPosition,
} from '../layout'
import type { UiBoardItem, UiCatalog, UiLabBoard } from '../types'
import { prefersReducedMotion, type UiTheme } from '../utils'
import {
  PAN_FRICTION,
  PAN_MIN_FLING_SPEED,
  PAN_SAMPLE_RETENTION_MS,
  PAN_STOP_SPEED,
  decayAxis,
  panSlop,
  panVelocity,
  type PointerSample,
} from '../../src/lib/pan'
import { CloseIcon, InfoIcon } from './icons'
import { UiPreviewFrame } from './UiPreviewFrame'

interface UiLabCanvasProps {
  board: UiLabBoard
  catalog: UiCatalog
  theme: UiTheme
  scale: number
  editMode: boolean
  revealItemId: string | null
  onOpenItem: (itemId: string) => void
  onRemoveItem: (itemId: string) => void
  onMoveItem: (itemId: string, x: number, y: number) => void
  onOpenPicker: () => void
  onOpenComposer: () => void
  onExitEdit: () => void
}

interface PanPointer {
  pointerId: number
  pointerType: string
  slop: number
  startX: number
  startY: number
  anchorX: number
  anchorY: number
  originX: number
  originY: number
  active: boolean
  samples: PointerSample[]
}

interface PreviewPan {
  originX: number
  originY: number
  pointerId: number
  pointerType: string
  samples: PointerSample[]
}

/** Keep a short recent pointer-sample window for touch/pen flick velocity. */
function pushPanSample(samples: PointerSample[], x: number, y: number, t: number): void {
  const previous = samples[samples.length - 1]
  const time = previous ? Math.max(previous.t, t) : t
  samples.push({ x, y, t: time })
  const cutoff = time - PAN_SAMPLE_RETENTION_MS
  while (samples.length > 2 && samples[1].t < cutoff) samples.shift()
}

interface ItemDrag {
  pointerId: number
  itemId: string
  startX: number
  startY: number
  originX: number
  originY: number
  latestX: number
  latestY: number
  moved: boolean
  element: HTMLDivElement
  captureTarget: Element | null
}

export function UiLabCanvas({
  board,
  catalog,
  theme,
  scale,
  editMode,
  revealItemId,
  onOpenItem,
  onRemoveItem,
  onMoveItem,
  onOpenPicker,
  onOpenComposer,
  onExitEdit,
}: UiLabCanvasProps) {
  const canvasRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef(new Map<string, HTMLDivElement>())
  const panRef = useRef({ x: 0, y: 0 })
  const panPointerRef = useRef<PanPointer | null>(null)
  const previewPanRef = useRef<PreviewPan | null>(null)
  const panInertiaFrameRef = useRef<number | null>(null)
  const wheelPanTimerRef = useRef<number | null>(null)
  const itemDragRef = useRef<ItemDrag | null>(null)
  const hasInteractedRef = useRef(false)
  const prevScaleRef = useRef(scale)
  const lastRevealRef = useRef<string | null>(null)
  const boardRef = useRef(board)
  boardRef.current = board
  const scaleRef = useRef(scale)
  scaleRef.current = scale
  const onMoveItemRef = useRef(onMoveItem)
  onMoveItemRef.current = onMoveItem
  const [panning, setPanning] = useState(false)
  const [metaDrag, setMetaDrag] = useState(false)
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null)

  const applyPan = useCallback(() => {
    const world = worldRef.current
    const canvas = canvasRef.current
    if (world) {
      world.style.transform = `translate3d(${panRef.current.x}px, ${panRef.current.y}px, 0)`
    }
    if (canvas) {
      canvas.style.backgroundPosition = `${panRef.current.x}px ${panRef.current.y}px`
    }
  }, [])

  const cancelPanInertia = useCallback(() => {
    if (panInertiaFrameRef.current !== null) {
      cancelAnimationFrame(panInertiaFrameRef.current)
      panInertiaFrameRef.current = null
    }
  }, [])

  const cancelWheelPanTimer = useCallback(() => {
    if (wheelPanTimerRef.current !== null) {
      window.clearTimeout(wheelPanTimerRef.current)
      wheelPanTimerRef.current = null
    }
  }, [])

  /** Touch/pen flick: coast the canvas with the shared Magic Hand pan friction. */
  const startPanInertia = useCallback(
    (vx: number, vy: number) => {
      cancelPanInertia()
      let last = performance.now()
      let velocityX = vx
      let velocityY = vy
      setPanning(true)
      const step = (now: number) => {
        panInertiaFrameRef.current = null
        const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000))
        last = now
        const x = decayAxis(panRef.current.x, velocityX, dt, PAN_FRICTION)
        const y = decayAxis(panRef.current.y, velocityY, dt, PAN_FRICTION)
        velocityX = x.velocity
        velocityY = y.velocity
        panRef.current = { x: x.position, y: y.position }
        applyPan()
        if (Math.abs(velocityX) < PAN_STOP_SPEED && Math.abs(velocityY) < PAN_STOP_SPEED) {
          panInertiaFrameRef.current = null
          setPanning(false)
          return
        }
        panInertiaFrameRef.current = requestAnimationFrame(step)
      }
      panInertiaFrameRef.current = requestAnimationFrame(step)
    },
    [applyPan, cancelPanInertia],
  )

  /**
   * Wheel/trackpad pan shared by direct canvas wheel events and wheel events
   * forwarded from a preview iframe. Ctrl/meta+wheel (pinch) is not panning
   * and must not zoom; shift+wheel maps vertical to horizontal like Draw.
   */
  const applyWheelPan = useCallback(
    (input: { deltaX: number; deltaY: number; deltaMode: number; shiftKey: boolean }) => {
      if (panPointerRef.current || previewPanRef.current || itemDragRef.current) return
      cancelPanInertia()
      cancelWheelPanTimer()
      const canvas = canvasRef.current
      const unit =
        input.deltaMode === 1
          ? 16
          : input.deltaMode === 2
            ? canvas?.getBoundingClientRect().height || 1
            : 1
      let dx = (input.deltaX || 0) * unit
      let dy = (input.deltaY || 0) * unit
      if (input.shiftKey && Math.abs(dx) < 0.01) {
        dx = dy
        dy = 0
      }
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return
      hasInteractedRef.current = true
      panRef.current = {
        x: panRef.current.x - dx,
        y: panRef.current.y - dy,
      }
      applyPan()
      setPanning(true)
      wheelPanTimerRef.current = window.setTimeout(() => {
        wheelPanTimerRef.current = null
        if (
          !panPointerRef.current &&
          !previewPanRef.current &&
          panInertiaFrameRef.current === null
        ) {
          setPanning(false)
        }
      }, 140)
    },
    [applyPan, cancelPanInertia, cancelWheelPanTimer],
  )

  const fitView = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height)) return
    if (board.items.length === 0) {
      panRef.current = { x: 0, y: 0 }
      applyPan()
      return
    }
    const itemWidth = CANVAS_ITEM_WIDTH * scale
    const itemHeight = (CANVAS_ITEM_HEIGHT + CANVAS_TITLE_HEIGHT) * scale
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const item of board.items) {
      const x = (hasCanvasPosition(item) ? item.x ?? 0 : 0) * scale
      const y = (hasCanvasPosition(item) ? item.y ?? 0 : 0) * scale
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x + itemWidth)
      maxY = Math.max(maxY, y + itemHeight)
    }
    const padX = 28 * scale
    const topPad = 92 * scale
    const bottomPad = 32 * scale
    const contentWidth = maxX - minX
    const contentHeight = maxY - minY
    const availableWidth = rect.width - padX * 2
    const offsetX = contentWidth <= availableWidth
      ? padX + (availableWidth - contentWidth) / 2
      : padX
    const offsetY = contentHeight + topPad + bottomPad <= rect.height
      ? topPad + (rect.height - topPad - bottomPad - contentHeight) / 2
      : topPad
    panRef.current = { x: offsetX - minX, y: offsetY - minY }
    applyPan()
  }, [applyPan, board.items, scale])

  const fitViewRef = useRef(fitView)
  fitViewRef.current = fitView

  // Fit only when switching boards. Item edits/moves (including drag release,
  // undo/redo, add/remove) must not reset the user's current canvas pan.
  useLayoutEffect(() => {
    cancelPanInertia()
    cancelWheelPanTimer()
    setPanning(false)
    hasInteractedRef.current = false
    lastRevealRef.current = null
    fitViewRef.current()
  }, [board.id, cancelPanInertia, cancelWheelPanTimer])

  useLayoutEffect(() => {
    const previous = prevScaleRef.current
    if (previous === scale) return
    const rect = canvasRef.current?.getBoundingClientRect()
    if (rect && rect.width > 0 && hasInteractedRef.current) {
      const centerX = rect.width / 2
      const centerY = rect.height / 2
      const worldX = (centerX - panRef.current.x) / previous
      const worldY = (centerY - panRef.current.y) / previous
      panRef.current = { x: centerX - worldX * scale, y: centerY - worldY * scale }
      applyPan()
    } else {
      fitView()
    }
    prevScaleRef.current = scale
  }, [applyPan, fitView, scale])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!hasInteractedRef.current) fitView()
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [fitView])

  useEffect(() => {
    if (!revealItemId) {
      lastRevealRef.current = null
      return
    }
    // Reveal each request once; later item moves/edits must not pan the board
    // back to the previously added item.
    if (lastRevealRef.current === revealItemId) return
    const item = board.items.find((entry) => entry.id === revealItemId)
    const canvas = canvasRef.current
    if (!item || !canvas) return
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const x = hasCanvasPosition(item) ? item.x ?? 0 : 0
    const y = hasCanvasPosition(item) ? item.y ?? 0 : 0
    const centerX = (x + CANVAS_ITEM_WIDTH / 2) * scale
    const centerY = (y + (CANVAS_ITEM_HEIGHT + CANVAS_TITLE_HEIGHT) / 2) * scale
    lastRevealRef.current = revealItemId
    hasInteractedRef.current = true
    panRef.current = { x: rect.width / 2 - centerX, y: rect.height / 2 - centerY }
    applyPan()
  }, [applyPan, board.items, revealItemId, scale])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      // Trackpad pinch arrives as ctrl/meta + wheel; swallow it without
      // zooming or panning (scale only changes via Settings / Fit).
      if (event.ctrlKey || event.metaKey) return
      applyWheelPan({
        deltaX: event.deltaX || 0,
        deltaY: event.deltaY || 0,
        deltaMode: event.deltaMode || 0,
        shiftKey: event.shiftKey,
      })
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    // Safari sends gesture* events for trackpad pinch; block them like Draw.
    const preventGesture = (event: Event) => event.preventDefault()
    const gestureEvents = ['gesturestart', 'gesturechange', 'gestureend']
    for (const type of gestureEvents) {
      canvas.addEventListener(type, preventGesture, { passive: false })
    }
    return () => {
      canvas.removeEventListener('wheel', onWheel)
      for (const type of gestureEvents) canvas.removeEventListener(type, preventGesture)
    }
  }, [applyWheelPan])

  useEffect(
    () => () => {
      cancelPanInertia()
      cancelWheelPanTimer()
    },
    [cancelPanInertia, cancelWheelPanTimer],
  )

  useEffect(() => {
    if (!editMode) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (document.querySelector('.uilab-focus, .uilab-picker, .uilab-settings')) return
      onExitEdit()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editMode, onExitEdit])

  const onCanvasPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return
    const target = event.target
    if (target instanceof Element && target.closest('button, a, input, textarea, .uilab-canvas-empty, .uilab-editbar')) {
      return
    }
    const canvas = canvasRef.current
    if (!canvas) return
    if (panPointerRef.current || itemDragRef.current || previewPanRef.current) return
    event.preventDefault()
    cancelPanInertia()
    cancelWheelPanTimer()
    setPanning(false)
    const pointerType = event.pointerType || 'mouse'
    panPointerRef.current = {
      pointerId: event.pointerId,
      pointerType,
      slop: panSlop(pointerType),
      startX: event.clientX,
      startY: event.clientY,
      anchorX: event.clientX,
      anchorY: event.clientY,
      originX: panRef.current.x,
      originY: panRef.current.y,
      active: false,
      samples: [{ x: event.clientX, y: event.clientY, t: performance.now() }],
    }
    try {
      canvas.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture may be unavailable in synthetic tests.
    }
  }

  const onCanvasPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = panPointerRef.current
    if (!pointer || pointer.pointerId !== event.pointerId) return
    if (pointer.pointerType === 'mouse' && event.buttons === 0) {
      endCanvasPan(event, false)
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
        pushPanSample(pointer.samples, item.clientX, item.clientY, now - age)
      }
    } else {
      pushPanSample(pointer.samples, event.clientX, event.clientY, now)
    }
    const dx = event.clientX - pointer.startX
    const dy = event.clientY - pointer.startY
    if (!pointer.active) {
      const distance = Math.hypot(dx, dy)
      if (distance <= pointer.slop) return
      pointer.active = true
      // Start from the point where the gesture crossed the slop so panning
      // eases in instead of jumping by the dead zone (same as main app / Draw).
      const ratio = pointer.slop / distance
      pointer.anchorX = pointer.startX + dx * ratio
      pointer.anchorY = pointer.startY + dy * ratio
      pointer.originX = panRef.current.x
      pointer.originY = panRef.current.y
      hasInteractedRef.current = true
      setPanning(true)
    }
    panRef.current = {
      x: pointer.originX + (event.clientX - pointer.anchorX),
      y: pointer.originY + (event.clientY - pointer.anchorY),
    }
    applyPan()
  }

  const endCanvasPan = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    const pointer = panPointerRef.current
    if (!pointer || pointer.pointerId !== event.pointerId) return
    panPointerRef.current = null
    try {
      canvasRef.current?.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore stale capture.
    }
    if (!pointer.active) return
    const wasCancelled = cancelled || event.type === 'pointercancel'
    const velocity = wasCancelled ? { x: 0, y: 0 } : panVelocity(pointer.samples, performance.now())
    // Mouse dragging stays direct; touch and pen coast like main app / Draw.
    if (
      pointer.pointerType !== 'mouse' &&
      !prefersReducedMotion() &&
      Math.hypot(velocity.x, velocity.y) >= PAN_MIN_FLING_SPEED
    ) {
      startPanInertia(velocity.x, velocity.y)
      return
    }
    setPanning(false)
  }

  // Cmd (Meta) turns previews into drag surfaces without entering edit mode.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Meta') return
      setMetaDrag(event.type === 'keydown')
    }
    const onBlur = () => setMetaDrag(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  const beginItemDrag = (
    item: UiBoardItem,
    startX: number,
    startY: number,
    pointerId: number,
    captureTarget: Element | null,
  ): ItemDrag | null => {
    const element = itemRefs.current.get(item.id)
    if (!element) return null
    // A component/item drag owns the camera gesture: stop any coasting pan.
    cancelPanInertia()
    cancelWheelPanTimer()
    setPanning(false)
    const originX = hasCanvasPosition(item) ? item.x ?? 0 : 0
    const originY = hasCanvasPosition(item) ? item.y ?? 0 : 0
    const drag: ItemDrag = {
      pointerId,
      itemId: item.id,
      startX,
      startY,
      originX,
      originY,
      latestX: originX,
      latestY: originY,
      moved: false,
      element,
      captureTarget,
    }
    itemDragRef.current = drag
    element.classList.add('is-dragging')
    if (captureTarget && pointerId >= 0) {
      try {
        captureTarget.setPointerCapture(pointerId)
      } catch {
        // Ignore unavailable pointer capture.
      }
    }
    return drag
  }

  const updateItemDrag = (drag: ItemDrag, clientX: number, clientY: number) => {
    const currentScale = scaleRef.current
    const nextX =
      Math.round((drag.originX + (clientX - drag.startX) / currentScale) * 100) / 100
    const nextY =
      Math.round((drag.originY + (clientY - drag.startY) / currentScale) * 100) / 100
    if (Math.abs(nextX - drag.originX) > 1 || Math.abs(nextY - drag.originY) > 1) {
      drag.moved = true
    }
    drag.latestX = nextX
    drag.latestY = nextY
    drag.element.style.left = `${nextX * currentScale}px`
    drag.element.style.top = `${nextY * currentScale}px`
  }

  const endItemDrag = (drag: ItemDrag, commit: boolean) => {
    if (itemDragRef.current === drag) itemDragRef.current = null
    drag.element.classList.remove('is-dragging')
    if (drag.captureTarget && drag.pointerId >= 0) {
      try {
        drag.captureTarget.releasePointerCapture(drag.pointerId)
      } catch {
        // Ignore stale capture.
      }
    }
    if (commit && drag.moved) {
      hasInteractedRef.current = true
      onMoveItemRef.current(drag.itemId, drag.latestX, drag.latestY)
    } else {
      const currentScale = scaleRef.current
      drag.element.style.left = `${drag.originX * currentScale}px`
      drag.element.style.top = `${drag.originY * currentScale}px`
    }
  }

  // Preview iframes forward Cmd state and mobile long-press drags via postMessage.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            source?: string
            type?: string
            itemId?: string
            x?: number
            y?: number
            dx?: number
            dy?: number
            deltaX?: number
            deltaY?: number
            deltaMode?: number
            shiftKey?: boolean
            pointerId?: number
            pointerType?: string
            pressed?: boolean
            cancelled?: boolean
          }
        | null
      if (!data || data.source !== 'uilab-preview') return
      if (data.type === 'meta') {
        setMetaDrag(Boolean(data.pressed))
        return
      }
      const itemId = typeof data.itemId === 'string' ? data.itemId : ''
      const itemElement = itemId ? itemRefs.current.get(itemId) : undefined
      const iframe = itemElement?.querySelector('iframe')
      if (!itemElement || !iframe || event.source !== iframe.contentWindow) return
      const rect = iframe.getBoundingClientRect()
      const ratioX = iframe.clientWidth > 0 ? rect.width / iframe.clientWidth : 1
      const ratioY = iframe.clientHeight > 0 ? rect.height / iframe.clientHeight : 1
      const clientX = rect.left + (Number(data.x) || 0) * ratioX
      const clientY = rect.top + (Number(data.y) || 0) * ratioY
      const pointerId = Number.isFinite(Number(data.pointerId)) ? Number(data.pointerId) : -1
      if (data.type === 'pointer-down') {
        cancelPanInertia()
        cancelWheelPanTimer()
        setPanning(false)
        return
      }
      if (data.type === 'pan-start') {
        cancelPanInertia()
        cancelWheelPanTimer()
        previewPanRef.current = {
          originX: panRef.current.x,
          originY: panRef.current.y,
          pointerId,
          pointerType: typeof data.pointerType === 'string' ? data.pointerType : 'mouse',
          samples: [{ x: panRef.current.x, y: panRef.current.y, t: performance.now() }],
        }
        hasInteractedRef.current = true
        setPanning(true)
        return
      }
      if (data.type === 'pan-move') {
        const pan = previewPanRef.current
        if (!pan || (pointerId >= 0 && pan.pointerId >= 0 && pan.pointerId !== pointerId)) return
        const deltaX = Number(data.dx)
        const deltaY = Number(data.dy)
        if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return
        hasInteractedRef.current = true
        panRef.current = { x: pan.originX + deltaX, y: pan.originY + deltaY }
        pushPanSample(pan.samples, panRef.current.x, panRef.current.y, performance.now())
        applyPan()
        return
      }
      if (data.type === 'pan-end') {
        const pan = previewPanRef.current
        if (!pan) return
        previewPanRef.current = null
        const cancelled = data.cancelled === true
        const velocity = cancelled
          ? { x: 0, y: 0 }
          : panVelocity(pan.samples, performance.now())
        if (
          pan.pointerType !== 'mouse' &&
          !prefersReducedMotion() &&
          Math.hypot(velocity.x, velocity.y) >= PAN_MIN_FLING_SPEED
        ) {
          startPanInertia(velocity.x, velocity.y)
          return
        }
        setPanning(false)
        return
      }
      if (data.type === 'wheel') {
        const deltaX = Number(data.deltaX)
        const deltaY = Number(data.deltaY)
        if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return
        applyWheelPan({
          deltaX,
          deltaY,
          deltaMode: Number(data.deltaMode) || 0,
          shiftKey: Boolean(data.shiftKey),
        })
        return
      }
      if (data.type === 'drag-start') {
        const item = boardRef.current.items.find((entry) => entry.id === itemId)
        if (!item) return
        const existing = itemDragRef.current
        if (existing) endItemDrag(existing, false)
        beginItemDrag(item, clientX, clientY, -1, null)
      } else if (data.type === 'drag-move') {
        const drag = itemDragRef.current
        if (drag && drag.itemId === itemId && drag.pointerId === -1) {
          const deltaX = Number(data.dx)
          const deltaY = Number(data.dy)
          if (Number.isFinite(deltaX) && Number.isFinite(deltaY)) {
            // Deltas are measured in screen space independent of the moving iframe.
            updateItemDrag(drag, drag.startX + deltaX, drag.startY + deltaY)
          } else {
            updateItemDrag(drag, clientX, clientY)
          }
        }
      } else if (data.type === 'drag-end') {
        const drag = itemDragRef.current
        if (drag && drag.itemId === itemId && drag.pointerId === -1) {
          endItemDrag(drag, data.cancelled !== true)
        }
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [
    applyPan,
    applyWheelPan,
    cancelPanInertia,
    cancelWheelPanTimer,
    startPanInertia,
  ])

  const startItemDrag = (event: ReactPointerEvent<HTMLDivElement>, item: UiBoardItem) => {
    if (!(editMode || metaDrag) || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const drag = beginItemDrag(item, event.clientX, event.clientY, event.pointerId, event.currentTarget)
    if (drag) setDraggingItemId(item.id)
  }

  const onItemDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = itemDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    updateItemDrag(drag, event.clientX, event.clientY)
  }

  const finishItemDrag = (event: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = itemDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    endItemDrag(drag, commit)
    setDraggingItemId(null)
  }

  const previewWidth = CANVAS_ITEM_WIDTH * scale
  const previewHeight = CANVAS_ITEM_HEIGHT * scale

  return (
    <div
      ref={canvasRef}
      className={`uilab-canvas${panning ? ' is-panning' : ''}${editMode ? ' is-editing' : ''}`}
      data-testid="uilab-canvas"
      aria-label="Infinite component canvas"
      onPointerDown={onCanvasPointerDown}
      onPointerMove={onCanvasPointerMove}
      onPointerUp={(event) => endCanvasPan(event, false)}
      onPointerCancel={(event) => endCanvasPan(event, true)}
    >
      <div className="uilab-canvas__world" ref={worldRef}>
        {board.items.map((item) => {
          const x = hasCanvasPosition(item) ? item.x ?? 0 : 0
          const y = hasCanvasPosition(item) ? item.y ?? 0 : 0
          return (
            <div
              key={item.id}
              ref={(element) => {
                if (element) itemRefs.current.set(item.id, element)
                else itemRefs.current.delete(item.id)
              }}
              className={`uilab-canvas-item${editMode ? ' is-editing' : ''}`}
              style={{
                left: `${x * scale}px`,
                top: `${y * scale}px`,
                width: `${previewWidth}px`,
                '--canvas-scale': scale,
              } as CSSProperties}
              data-testid="canvas-item"
              data-item-id={item.id}
            >
              <div
                className="uilab-canvas-item__preview"
                style={{ height: `${previewHeight}px` }}
              >
                <UiPreviewFrame
                  item={item}
                  catalog={catalog}
                  theme={theme}
                  scale={scale}
                  title={`${item.title} interactive preview`}
                  interactive={!editMode}
                  gestureBridge
                />
              </div>
              {(editMode || metaDrag || draggingItemId === item.id) && (
                <div
                  className="uilab-canvas-item__drag"
                  style={{ height: `${previewHeight}px` }}
                  aria-label={`拖动 ${item.title}`}
                  onPointerDown={(event) => startItemDrag(event, item)}
                  onPointerMove={onItemDragMove}
                  onPointerUp={(event) => finishItemDrag(event, true)}
                  onPointerCancel={(event) => finishItemDrag(event, false)}
                />
              )}
              <div className="uilab-canvas-item__bar">
                <button
                  type="button"
                  className="uilab-canvas-item__title"
                  onClick={() => onOpenItem(item.id)}
                  onPointerDown={(event) => event.stopPropagation()}
                  title={`查看 ${item.title} 详情`}
                  data-testid="canvas-title"
                >
                  {item.title}
                </button>
                <button
                  type="button"
                  className="uilab-canvas-item__info"
                  aria-label={`查看 ${item.title} 详情`}
                  title="详情"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => onOpenItem(item.id)}
                  data-testid="canvas-info"
                >
                  <InfoIcon size={12} />
                </button>
                {editMode && (
                  <button
                    type="button"
                    className="uilab-canvas-item__remove"
                    aria-label={`从 Board 移除 ${item.title}`}
                    title="移除"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => onRemoveItem(item.id)}
                    data-testid="canvas-remove"
                  >
                    <CloseIcon size={12} />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {board.items.length === 0 && (
        <div className="uilab-canvas-empty" data-testid="empty-board">
          <div className="uilab-empty__mark" aria-hidden="true">✦</div>
          <h2>空的 Board</h2>
          <div className="uilab-empty__actions">
            <button type="button" className="uilab-primary-btn" onClick={onOpenPicker}>
              添加组件
            </button>
            <button type="button" className="uilab-glass-btn" onClick={onOpenComposer}>
              让 Agent 创作
            </button>
          </div>
        </div>
      )}

      {editMode && board.items.length > 0 && (
        <div className="uilab-editbar" role="status">
          <span>拖动组件移动位置</span>
          <button type="button" onClick={onExitEdit}>完成</button>
        </div>
      )}
    </div>
  )
}
