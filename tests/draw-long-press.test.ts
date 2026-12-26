import { describe, expect, it } from 'vitest'
import {
  DRAW_LONG_PRESS_MOVE_SLOP,
  DRAW_LONG_PRESS_MS,
  isLongPressPointer,
  longPressMoved,
} from '../draw/long-press'

describe('draw long-press gesture', () => {
  it('uses a mobile-friendly hold duration and small move slop', () => {
    expect(DRAW_LONG_PRESS_MS).toBeGreaterThanOrEqual(400)
    expect(DRAW_LONG_PRESS_MS).toBeLessThanOrEqual(600)
    expect(DRAW_LONG_PRESS_MOVE_SLOP).toBeGreaterThanOrEqual(6)
    expect(DRAW_LONG_PRESS_MOVE_SLOP).toBeLessThanOrEqual(12)
  })

  it('only arms for touch and pen pointers', () => {
    expect(isLongPressPointer('touch')).toBe(true)
    expect(isLongPressPointer('pen')).toBe(true)
    expect(isLongPressPointer('mouse')).toBe(false)
    expect(isLongPressPointer(undefined)).toBe(false)
  })

  it('cancels once the pointer drifts past the slop', () => {
    expect(longPressMoved(100, 100, 103, 104)).toBe(false)
    expect(longPressMoved(100, 100, 100, 100 + DRAW_LONG_PRESS_MOVE_SLOP)).toBe(false)
    expect(longPressMoved(100, 100, 109, 100)).toBe(true)
    expect(longPressMoved(100, 100, 100, 80)).toBe(true)
  })
})
