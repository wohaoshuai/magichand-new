import { clamp } from './motion'

/** A request to bring one node into view without opening its detail overlay. */
export interface LocateRequest {
  nodeId: string
  sessionId: string
  token: number
}

export interface LocatePanInput {
  /** Target node center in world-pan coordinates. */
  targetX: number
  targetY: number
  /** World-camera base translation for the active view. */
  cameraX: number
  cameraY: number
  viewportWidth: number
  viewportHeight: number
  panLimitX: number
  panLimitY: number
  maxPositivePan?: number
  maxPositivePanY?: number
}

export interface PanOffset {
  x: number
  y: number
}

export interface RevealTargetPanInput extends LocatePanInput {
  /** Card size in world-pan coordinates (already scaled). */
  cardWidth: number
  cardHeight: number
  /** Current pan offset; the camera stays put while the card is fully visible. */
  currentPan: PanOffset
  /** Height of the fixed top bar covering the top of the canvas. */
  topInset: number
  /** Height covered at the bottom by the composer / on-screen keyboard. */
  bottomInset?: number
  /** Comfortable gap kept between the card and the safe-area edges. */
  margin?: number
}

/**
 * Minimal camera pan that brings a keyboard-focused card fully into the usable
 * area below the top bar and above the composer. Unlike center-on-target, this
 * only moves when the card would otherwise be clipped, so stepping through
 * nearby cards does not make the whole map jump on every key press.
 */
export function panToRevealTarget(input: RevealTargetPanInput): PanOffset {
  const {
    targetX,
    targetY,
    cardWidth,
    cardHeight,
    currentPan,
    cameraX,
    cameraY,
    viewportWidth,
    viewportHeight,
    topInset,
    bottomInset = 0,
    margin = 28,
    panLimitX,
    panLimitY,
    maxPositivePan = 600,
    maxPositivePanY = maxPositivePan,
  } = input

  const safeLeft = margin
  const safeRight = viewportWidth - margin
  const safeTop = topInset + margin
  const safeBottom = viewportHeight - bottomInset - margin

  const centerX = cameraX + currentPan.x + targetX
  const centerY = cameraY + currentPan.y + targetY
  const left = centerX - cardWidth / 2
  const right = centerX + cardWidth / 2
  const top = centerY - cardHeight / 2
  const bottom = centerY + cardHeight / 2

  let dx = 0
  if (safeRight > safeLeft) {
    if (right - left > safeRight - safeLeft) {
      dx = (safeLeft + safeRight) / 2 - (left + right) / 2
    } else if (left < safeLeft) {
      dx = safeLeft - left
    } else if (right > safeRight) {
      dx = safeRight - right
    }
  }

  let dy = 0
  if (safeBottom > safeTop) {
    if (bottom - top > safeBottom - safeTop) {
      dy = (safeTop + safeBottom) / 2 - (top + bottom) / 2
    } else if (top < safeTop) {
      dy = safeTop - top
    } else if (bottom > safeBottom) {
      dy = safeBottom - bottom
    }
  }

  return {
    x: clamp(currentPan.x + dx, -panLimitX, maxPositivePan),
    y: clamp(currentPan.y + dy, -panLimitY, maxPositivePanY),
  }
}

/**
 * Pan offset that centers a node in the viewport, respecting the same bounds
 * as drag and wheel panning.
 */
export function panToLocateTarget(input: LocatePanInput): PanOffset {
  const {
    targetX,
    targetY,
    cameraX,
    cameraY,
    viewportWidth,
    viewportHeight,
    panLimitX,
    panLimitY,
    maxPositivePan = 600,
    maxPositivePanY = maxPositivePan,
  } = input
  return {
    x: clamp(viewportWidth / 2 - cameraX - targetX, -panLimitX, maxPositivePan),
    y: clamp(viewportHeight / 2 - cameraY - targetY, -panLimitY, maxPositivePanY),
  }
}

export interface FocusPanBoundsInput {
  /** Center points of every node the camera may focus, in world-pan coordinates. */
  targets: readonly { x: number; y: number }[]
  cameraX: number
  cameraY: number
  viewportWidth: number
  viewportHeight: number
  panLimitX: number
  panLimitY: number
  maxPositivePanX?: number
  maxPositivePanY?: number
}

export interface PanBounds {
  panLimitX: number
  panLimitY: number
  maxPositivePanX: number
  maxPositivePanY: number
}

/**
 * Expands the drag/pan bounds just enough that panToLocateTarget can put every
 * focusable node at the exact center of the viewport. Earlier bounds only
 * guaranteed that the outermost cards were visible or reached the edge, so
 * focusing a top card at large text scale, a left card on a wide monitor, or a
 * far card in a perspective board clamped the camera short of the center.
 */
export function panBoundsToCenterTargets(input: FocusPanBoundsInput): PanBounds {
  const {
    targets,
    cameraX,
    cameraY,
    viewportWidth,
    viewportHeight,
    panLimitX,
    panLimitY,
    maxPositivePanX = 600,
    maxPositivePanY = maxPositivePanX,
  } = input
  const centerX = viewportWidth / 2
  const centerY = viewportHeight / 2
  let minPanX = 0
  let maxPanX = 0
  let minPanY = 0
  let maxPanY = 0
  for (const target of targets) {
    const panX = centerX - cameraX - target.x
    const panY = centerY - cameraY - target.y
    minPanX = Math.min(minPanX, panX)
    maxPanX = Math.max(maxPanX, panX)
    minPanY = Math.min(minPanY, panY)
    maxPanY = Math.max(maxPanY, panY)
  }
  return {
    panLimitX: Math.max(panLimitX, minPanX < 0 ? Math.ceil(-minPanX) : 0),
    panLimitY: Math.max(panLimitY, minPanY < 0 ? Math.ceil(-minPanY) : 0),
    maxPositivePanX: Math.max(maxPositivePanX, maxPanX > 0 ? Math.ceil(maxPanX) : 0),
    maxPositivePanY: Math.max(maxPositivePanY, maxPanY > 0 ? Math.ceil(maxPanY) : 0),
  }
}

export interface FilteredContentPanInput {
  /** Scaled bounds of the nodes currently visible under the filter. */
  bounds: { minX: number; maxX: number; minY: number; maxY: number } | null
  /** Tree origin Y in world-pan coordinates. */
  sessionY: number
  cameraX: number
  cameraY: number
  viewportWidth: number
  viewportHeight: number
  panLimitX: number
  panLimitY: number
  maxPositivePanX?: number
  maxPositivePanY?: number
}

/**
 * Camera offset that brings the filtered card cloud back into view. Changing
 * the filter re-packs the remaining cards near the tree origin; without this
 * reset, a camera parked on a far-away node by Activity focus can leave the
 * filtered layout completely off-screen.
 */
export function panToFilteredContent(input: FilteredContentPanInput): PanOffset {
  const {
    bounds,
    sessionY,
    cameraX,
    cameraY,
    viewportWidth,
    viewportHeight,
    panLimitX,
    panLimitY,
    maxPositivePanX,
    maxPositivePanY,
  } = input
  if (!bounds) {
    return panToLocateTarget({
      targetX: 0,
      targetY: 0,
      cameraX,
      cameraY,
      viewportWidth,
      viewportHeight,
      panLimitX,
      panLimitY,
      maxPositivePan: maxPositivePanX,
      maxPositivePanY,
    })
  }
  return panToLocateTarget({
    targetX: (bounds.minX + bounds.maxX) / 2,
    targetY: sessionY + (bounds.minY + bounds.maxY) / 2,
    cameraX,
    cameraY,
    viewportWidth,
    viewportHeight,
    panLimitX,
    panLimitY,
    maxPositivePan: maxPositivePanX,
    maxPositivePanY,
  })
}