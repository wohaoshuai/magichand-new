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
    maxPositivePanY,
  })
}