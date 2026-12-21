import { describe, expect, it } from 'vitest'
import {
  CARD_NAV_PAN_BEZIER,
  CARD_NAV_PAN_EASE,
  CARD_NAV_PAN_MAX_MS,
  CARD_NAV_PAN_MIN_MS,
  cardNavPanDistance,
  cardNavPanDuration,
  parseCssTranslate,
} from '../src/lib/card-nav-motion'
import { cubicBezier } from '../src/lib/motion'

describe('card navigation camera motion', () => {
  it('uses a fast-starting, soft-landing curve', () => {
    expect(CARD_NAV_PAN_EASE).toBe('cubic-bezier(0.24, 0.74, 0.24, 1)')
    const curve = cubicBezier(...CARD_NAV_PAN_BEZIER)
    expect(curve(0)).toBe(0)
    expect(curve(1)).toBe(1)
    let previous = 0
    for (let step = 1; step <= 100; step += 1) {
      const value = curve(step / 100)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
    // Most of the move lands early, but the tail still eases the last few pixels.
    expect(curve(0.5)).toBeGreaterThan(0.9)
    expect(curve(0.9)).toBeLessThan(1)
  })

  it('scales pan duration with distance within tight bounds', () => {
    expect(cardNavPanDuration(0)).toBe(CARD_NAV_PAN_MIN_MS)
    expect(cardNavPanDuration(-50)).toBe(CARD_NAV_PAN_MIN_MS)
    expect(cardNavPanDuration(100)).toBe(225)
    expect(cardNavPanDuration(400)).toBe(270)
    expect(cardNavPanDuration(900)).toBe(315)
    expect(cardNavPanDuration(100_000)).toBe(CARD_NAV_PAN_MAX_MS)
    expect(cardNavPanDuration(Number.NaN)).toBe(290)
    for (const distance of [50, 250, 600, 1500]) {
      expect(cardNavPanDuration(distance)).toBeGreaterThanOrEqual(CARD_NAV_PAN_MIN_MS)
      expect(cardNavPanDuration(distance)).toBeLessThanOrEqual(CARD_NAV_PAN_MAX_MS)
    }
  })

  it('parses computed matrices and inline translates', () => {
    expect(parseCssTranslate('none')).toEqual({ x: 0, y: 0 })
    expect(parseCssTranslate('translate3d(-120px, 45.5px, 0px)')).toEqual({
      x: -120,
      y: 45.5,
    })
    expect(parseCssTranslate('translate(18px)')).toEqual({ x: 18, y: 0 })
    expect(parseCssTranslate('matrix(1, 0, 0, 1, -304, 200)')).toEqual({
      x: -304,
      y: 200,
    })
    expect(
      parseCssTranslate(
        'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 12, -34, 0, 1)',
      ),
    ).toEqual({ x: 12, y: -34 })
    expect(parseCssTranslate('scale(2)')).toBeNull()
    expect(parseCssTranslate('')).toBeNull()
  })

  it('measures travel from the painted transform to the new target', () => {
    expect(
      cardNavPanDistance(
        'matrix(1, 0, 0, 1, -100, 20)',
        'translate3d(-400px, -180px, 0)',
      ),
    ).toBeCloseTo(360.555, 2)
    expect(cardNavPanDistance('none', 'translate3d(30px, 40px, 0)')).toBe(50)
    expect(cardNavPanDistance('none', 'translate3d(0px, 0px, 0)')).toBe(0)
    // Unreadable targets fall back to a sensible mid-range duration.
    expect(cardNavPanDistance('none', 'bogus')).toBe(600)
  })
})
