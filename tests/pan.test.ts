import { describe, expect, it } from 'vitest'
import { layoutBloomNodes, sessionPillY, treeCameraY } from '../src/lib/layout'
import {
  PAN_MAX_FLING_SPEED,
  PAN_MAX_POSITIVE,
  PAN_MIN_FLING_SPEED,
  PAN_RUBBER_BAND,
  advancePanAxis,
  bandDerivative,
  bandPanAxis,
  decayAxis,
  idlePanAxis,
  panSlop,
  panVelocity,
  releasePanAxis,
  topRevealPanLimit,
} from '../src/lib/pan'

describe('rubber-band bounds', () => {
  it('leaves positions inside the range untouched', () => {
    expect(bandPanAxis(0, -100, 600)).toBe(0)
    expect(bandPanAxis(-100, -100, 600)).toBe(-100)
    expect(bandPanAxis(600, -100, 600)).toBe(600)
    expect(bandDerivative(0, -100, 600)).toBe(1)
  })

  it('compresses overscroll and reports the reduced gain', () => {
    expect(bandPanAxis(-200, -100, 600)).toBeCloseTo(-100 - 100 * PAN_RUBBER_BAND, 6)
    expect(bandPanAxis(700, -100, 600)).toBeCloseTo(600 + 100 * PAN_RUBBER_BAND, 6)
    expect(bandDerivative(-200, -100, 600)).toBe(PAN_RUBBER_BAND)
    expect(bandDerivative(700, -100, 600)).toBe(PAN_RUBBER_BAND)
  })
})

describe('release velocity', () => {
  it('measures px/s across the recent window and caps extreme flicks', () => {
    const samples = [
      { x: 0, y: 0, t: 1000 },
      { x: 40, y: -20, t: 1020 },
      { x: 80, y: -40, t: 1040 },
    ]
    const velocity = panVelocity(samples, 1045)
    expect(velocity.x).toBeCloseTo(2000, 3)
    expect(velocity.y).toBeCloseTo(-1000, 3)

    const extreme = panVelocity(
      [
        { x: 0, y: 0, t: 0 },
        { x: 500, y: 0, t: 10 },
      ],
      10,
    )
    expect(Math.hypot(extreme.x, extreme.y)).toBeCloseTo(PAN_MAX_FLING_SPEED, 3)
  })

  it('does not fling when the finger paused before lifting', () => {
    const samples = [
      { x: 0, y: 0, t: 1000 },
      { x: 120, y: 0, t: 1020 },
    ]
    expect(panVelocity(samples, 1200)).toEqual({ x: 0, y: 0 })
  })

  it('ignores too-short or single-sample histories', () => {
    expect(panVelocity([], 0)).toEqual({ x: 0, y: 0 })
    expect(panVelocity([{ x: 0, y: 0, t: 1000 }], 1000)).toEqual({ x: 0, y: 0 })
    expect(
      panVelocity(
        [
          { x: 0, y: 0, t: 1000 },
          { x: 30, y: 0, t: 1004 },
        ],
        1004,
      ),
    ).toEqual({ x: 0, y: 0 })
  })
})

describe('coasting and edge spring', () => {
  it('matches the closed-form exponential decay', () => {
    const first = decayAxis(0, 1000, 0.5)
    expect(first.velocity).toBeCloseTo(1000 * Math.exp(-1.7), 6)
    expect(first.position).toBeCloseTo((1000 * (1 - Math.exp(-1.7))) / 3.4, 6)
    expect(decayAxis(10, 100, 0)).toEqual({ position: 10, velocity: 100 })
  })

  it('starts inertia only for fast releases when enabled', () => {
    const base = { position: 0, velocity: 900, min: -1000, max: PAN_MAX_POSITIVE, now: 10 }
    expect(releasePanAxis({ ...base, inertia: true }).mode).toBe('inertia')
    expect(releasePanAxis({ ...base, inertia: false }).mode).toBe('idle')
    expect(
      releasePanAxis({
        ...base,
        velocity: PAN_MIN_FLING_SPEED - 1,
        inertia: true,
      }).mode,
    ).toBe('idle')
  })

  it('springs back from overscroll toward the nearest bound', () => {
    const axis = releasePanAxis({
      position: 760,
      velocity: 200,
      min: -100,
      max: PAN_MAX_POSITIVE,
      now: 1000,
      inertia: true,
    })
    expect(axis.mode).toBe('spring')
    expect(axis.target).toBe(PAN_MAX_POSITIVE)
    expect(axis.origin).toBe(760)
  })

  it('coasts, enters the edge spring and settles without crossing the bound', () => {
    let axis = releasePanAxis({
      position: 580,
      velocity: 2000,
      min: 0,
      max: 600,
      now: 0,
      inertia: true,
    })
    let now = 0
    let sawSpring = false
    let minimumBeyond = 0
    for (let frame = 0; frame < 240 && axis.mode !== 'idle'; frame += 1) {
      now += 1000 / 60
      axis = advancePanAxis(axis, 0, 600, 1 / 60, now)
      if (axis.mode === 'spring') sawSpring = true
      minimumBeyond = Math.max(minimumBeyond, axis.position - 600)
      expect(axis.position).toBeGreaterThanOrEqual(600 - 0.001)
      expect(axis.position).toBeLessThan(680)
    }
    expect(sawSpring).toBe(true)
    expect(axis.mode).toBe('idle')
    expect(axis.position).toBe(600)
    // Overdamped return: overscroll shrinks monotonically after entering spring.
    expect(minimumBeyond).toBeLessThan(80)
  })

  it('keeps idle axes exactly where they are', () => {
    const idle = idlePanAxis(42)
    expect(advancePanAxis(idle, 0, 600, 1 / 60, 100)).toBe(idle)
  })

  it('uses a larger dead zone for fingers than for a mouse', () => {
    expect(panSlop('touch')).toBeGreaterThan(panSlop('mouse'))
    expect(panSlop('pen')).toBe(panSlop('touch'))
  })
})


describe('top reveal pan limit', () => {
  it('keeps the normal allowance when the bloom already clears the top bar', () => {
    expect(topRevealPanLimit({ cameraY: 430, minY: -300, topInset: 74 })).toBe(PAN_MAX_POSITIVE)
  })

  it('grows so the topmost card can be dragged below the top bar', () => {
    const limit = topRevealPanLimit({
      cameraY: 430,
      minY: -1050,
      topInset: 110,
      margin: 16,
    })
    expect(limit).toBe(110 + 16 + (1050 - 430))
    // Panning to the limit puts the top card's top edge at the top margin.
    expect(430 + limit - 1050).toBeGreaterThanOrEqual(110 + 16)
  })
})

describe('top reveal with a tree origin offset', () => {
  it('accounts for the session pill offset when clearing the top bar', () => {
    const nodes = Array.from({ length: 20 }, (_, index) => ({
      id: `n${index}`,
      parentId: index === 0 ? null : `n${index - 1}`,
    }))
    const scale = 1.4
    const topInset = 104
    const sessionY = sessionPillY(1, scale)
    const { bounds } = layoutBloomNodes(nodes)
    const cameraY = treeCameraY(768, topInset, sessionY)
    const limit = topRevealPanLimit({
      cameraY,
      minY: sessionY + bounds.minY * scale,
      topInset,
    })
    expect(cameraY + limit + sessionY + bounds.minY * scale).toBeGreaterThanOrEqual(
      topInset + 16,
    )
  })
})
