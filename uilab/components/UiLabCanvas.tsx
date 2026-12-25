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
import type { UiTheme } from '../utils'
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
  startX: number
  startY: number
  originX: number
  originY: number
  moved: boolean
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
  const previewPanRef = useRef<{ originX: number; originY: number; pointerId: number } | null>(
    null,
  )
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
    hasInteractedRef.current = false
    lastRevealRef.current = null
    fitViewRef.current()
  }, [board.id])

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
      if (event.ctrlKey || event.metaKey) return
      hasInteractedRef.current = true
      panRef.current = {
        x: panRef.current.x - event.deltaX,
        y: panRef.current.y - event.deltaY,
      }
      applyPan()
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [applyPan])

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
    if (event.button !== 0 && event.button !== 1) return
    const target = event.target
    if (target instanceof Element && target.closest('button, a, input, textarea, .uilab-canvas-empty, .uilab-editbar')) {
      return
    }
    const canvas = canvasRef.current
    if (!canvas) return
    event.preventDefault()
    panPointerRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: panRef.current.x,
      originY: panRef.current.y,
      moved: false,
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
    const dx = event.clientX - pointer.startX
    const dy = event.clientY - pointer.startY
    if (!pointer.moved) {
      if (Math.hypot(dx, dy) <= 4) return
      pointer.moved = true
      setPanning(true)
    }
    hasInteractedRef.current = true
    panRef.current = {
      x: pointer.originX + dx,
      y: pointer.originY + dy,
    }
    applyPan()
  }

  const endCanvasPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = panPointerRef.current
    if (!pointer || pointer.pointerId !== event.pointerId) return
    panPointerRef.current = null
    setPanning(false)
    try {
      canvasRef.current?.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore stale capture.
    }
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
            pointerId?: number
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
      if (data.type === 'pan-start') {
        previewPanRef.current = {
          originX: panRef.current.x,
          originY: panRef.current.y,
          pointerId,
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
        applyPan()
        return
      }
      if (data.type === 'pan-end') {
        if (!previewPanRef.current) return
        previewPanRef.current = null
        setPanning(false)
        return
      }
      if (data.type === 'wheel') {
        const deltaX = Number(data.deltaX)
        const deltaY = Number(data.deltaY)
        if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return
        hasInteractedRef.current = true
        panRef.current = {
          x: panRef.current.x - deltaX,
          y: panRef.current.y - deltaY,
        }
        applyPan()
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
  }, [applyPan])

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
      onPointerUp={endCanvasPan}
      onPointerCancel={endCanvasPan}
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
