/** Shared long-press gesture thresholds for /draw touch/pen context menus. */

export const DRAW_LONG_PRESS_MS = 480
export const DRAW_LONG_PRESS_MOVE_SLOP = 8

/** Only touch and pen (mobile/stylus) long-press; mouse keeps click/right-click. */
export function isLongPressPointer(pointerType: string | undefined): boolean {
  return pointerType === 'touch' || pointerType === 'pen'
}

/** True once a held pointer drifts far enough to be a pan instead of a long press. */
export function longPressMoved(
  originX: number,
  originY: number,
  x: number,
  y: number,
  slop = DRAW_LONG_PRESS_MOVE_SLOP,
): boolean {
  return Math.hypot(x - originX, y - originY) > slop
}
