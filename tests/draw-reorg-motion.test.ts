import { describe, expect, it } from 'vitest'
import {
  DRAW_REORG_EASE,
  DRAW_REORG_MS,
  cubicBezierY,
  easeValue,
  reorgEase,
} from '../draw/reorg-motion'

describe('draw reorg motion easing', () => {
  it('matches CSS endpoints and is ease-out', () => {
    expect(DRAW_REORG_MS).toBeGreaterThanOrEqual(400)
    expect(DRAW_REORG_MS).toBeLessThanOrEqual(800)
    expect(DRAW_REORG_EASE).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
    expect(cubicBezierY(0)).toBe(0)
    expect(cubicBezierY(1)).toBe(1)
    expect(cubicBezierY(0.5)).toBeGreaterThan(0.7)
    expect(reorgEase(0.25)).toBeGreaterThan(0.25)
    expect(reorgEase(-1)).toBe(0)
    expect(reorgEase(2)).toBe(1)
  })

  it('interpolates positions smoothly', () => {
    expect(easeValue(0, 100, 0)).toBe(0)
    expect(easeValue(0, 100, 0.5)).toBe(50)
    expect(easeValue(20, -20, 1)).toBe(-20)
  })
})
