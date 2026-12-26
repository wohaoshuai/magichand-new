import type { UiBoardItem } from './types'

/** Canvas world dimensions (base units before the UI scale is applied). */
export const CANVAS_ITEM_WIDTH = 480
export const CANVAS_ITEM_HEIGHT = 300
export const CANVAS_TITLE_HEIGHT = 26
export const CANVAS_COL_PITCH = 560
export const CANVAS_ROW_PITCH = 400
export const CANVAS_COLUMNS = 2
const MAX_COORD = 100_000

export interface CanvasPoint {
  x: number
  y: number
}

export function normalizeCanvasCoord(value: unknown): number | undefined {
  const number = Number(value)
  if (!Number.isFinite(number)) return undefined
  const clamped = Math.min(MAX_COORD, Math.max(-MAX_COORD, number))
  return Math.round(clamped * 100) / 100
}

export function hasCanvasPosition(item: Pick<UiBoardItem, 'x' | 'y'>): boolean {
  return typeof item.x === 'number' && Number.isFinite(item.x) && typeof item.y === 'number' && Number.isFinite(item.y)
}

/** Row-major slot position in the default 2-column showroom layout. */
export function canvasSlotPosition(index: number): CanvasPoint {
  const safeIndex = Math.max(0, Math.floor(index))
  const column = safeIndex % CANVAS_COLUMNS
  const row = Math.floor(safeIndex / CANVAS_COLUMNS)
  return { x: column * CANVAS_COL_PITCH, y: row * CANVAS_ROW_PITCH }
}

/** First free slot scanning the 2-column grid, skipping positions occupied by moved items. */
export function nextCanvasPosition(items: Array<Pick<UiBoardItem, 'x' | 'y'>>): CanvasPoint {
  const occupied = items.filter((item) => hasCanvasPosition(item))
  for (let index = 0; index < 900; index += 1) {
    const point = canvasSlotPosition(index)
    const collides = occupied.some(
      (item) => Math.abs((item.x ?? 0) - point.x) < CANVAS_ITEM_WIDTH * 0.75 && Math.abs((item.y ?? 0) - point.y) < CANVAS_ITEM_HEIGHT * 0.75,
    )
    if (!collides) return point
  }
  return canvasSlotPosition(occupied.length)
}
