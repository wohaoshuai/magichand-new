import { describe, expect, it } from 'vitest'
import {
  SPRING_BLOOM,
  SPRING_BLOOM_FAST,
  SPRING_GROW,
  archiveEase,
  bloomDelay,
  compressBloomRanks,
  skipsBloomEntrance,
  bloomLinkPath,
  cardEntrance,
  cardMass,
  clamp,
  cubicBezier,
  focusTargetRect,
  growForWidth,
  QUICK_BLOOM_START,
  rootLinkPath,
  springAt,
  springSettled,
} from '../src/lib/motion'

describe('archive easing', () => {
  it('starts at 0 and lands at 1', () => {
    expect(archiveEase(0)).toBe(0)
    expect(archiveEase(1)).toBe(1)
  })

  it('is monotonic and front-loaded', () => {
    let previous = 0
    for (let i = 1; i <= 100; i += 1) {
      const value = archiveEase(i / 100)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
    expect(archiveEase(0.25)).toBeGreaterThan(0.6)
    expect(archiveEase(0.5)).toBeGreaterThan(0.85)
  })

  it('can express a linear cubic-bezier', () => {
    const linear = cubicBezier(0, 0, 1, 1)
    for (const t of [0.1, 0.3, 0.72]) {
      expect(linear(t)).toBeCloseTo(t, 6)
    }
  })
})

describe('damped spring oscillator', () => {
  it('satisfies the initial condition exactly', () => {
    expect(springAt(SPRING_BLOOM, 0.2, 1, 0, 0).value).toBe(0.2)
    expect(springAt(SPRING_BLOOM, 0.2, 1, 0, 0).velocity).toBe(0)
  })

  it('settles almost critically for stiffness 64 / damping 15 / mass 1', () => {
    let maximum = 0
    for (let frame = 0; frame <= 300; frame += 1) {
      maximum = Math.max(maximum, springAt(SPRING_BLOOM, 0, 1, 0, frame / 60).value)
    }
    expect(maximum).toBeGreaterThan(1.0001)
    expect(maximum).toBeLessThan(1.01)
    expect(springAt(SPRING_BLOOM, 0, 1, 0, 2).value).toBeCloseTo(1, 3)
    expect(springSettled(SPRING_BLOOM, 0, 1, 0, 2)).toBe(true)
  })

  it('retains velocity when retargeting', () => {
    const moving = springAt(SPRING_BLOOM, 0, 1, 0, 0.2)
    expect(Math.abs(moving.velocity)).toBeGreaterThan(0.05)
    const retargeted = springAt(SPRING_GROW, moving.value, 1.2, moving.velocity, 0)
    expect(retargeted.value).toBe(moving.value)
    expect(retargeted.velocity).toBe(moving.velocity)
  })

  it('gives a critically damped spring no overshoot', () => {
    const critical = { stiffness: 100, damping: 20, mass: 1 }
    for (let t = 0; t < 1.5; t += 0.05) {
      expect(springAt(critical, 0, 1, 0, t).value).toBeLessThanOrEqual(1.000001)
    }
    expect(springSettled(critical, 0, 1, 0, 1.5)).toBe(true)
  })

  it('uses balanced mass growth for card displacement', () => {
    expect(cardMass(100, 60)).toBeCloseTo(0.85, 2)
    expect(cardMass(240, 140)).toBeCloseTo(1.3, 2)
    expect(growForWidth(65)).toBeCloseTo(3.015, 2)
    expect(growForWidth(196)).toBe(1.12)
  })
})

describe('bloom timing and geometry', () => {
  it('staggers by rank and caps at entry 40', () => {
    expect(bloomDelay(0)).toBeCloseTo(0.26, 6)
    expect(bloomDelay(5)).toBeCloseTo(0.38, 6)
    expect(bloomDelay(40)).toBeCloseTo(1.22, 6)
    expect(bloomDelay(100)).toBeCloseTo(1.22, 6)
  })

  it('lets newly added nodes enter faster than the initial bloom', () => {
    expect(bloomDelay(0, true)).toBeCloseTo(0.04, 6)
    expect(bloomDelay(5, true)).toBeCloseTo(0.088, 6)
    expect(bloomDelay(100, true)).toBeCloseTo(0.088, 6)
    expect(bloomDelay(40, true)).toBeLessThan(bloomDelay(0) / 2)

    let settledAt = 0
    for (let t = 0; t <= 2; t += 0.01) {
      if (springSettled(SPRING_BLOOM_FAST, 0, 1, 0, t)) {
        settledAt = t
        break
      }
    }
    expect(settledAt).toBeGreaterThan(0)
    expect(settledAt).toBeLessThan(0.7)
    expect(springAt(SPRING_BLOOM_FAST, 0, 1, 0, 0.25).value).toBeGreaterThan(0.95)
  })

  it('uses a fast bloom entrance for newly added cards and settles direct locates', () => {
    // Initial tree keeps the slow staggered bloom.
    expect(cardEntrance(0)).toEqual({
      from: 0,
      delay: bloomDelay(0),
      immediate: false,
      quick: false,
    })
    expect(cardEntrance(40)).toEqual({
      from: 0,
      delay: bloomDelay(40),
      immediate: false,
      quick: false,
    })

    // Nodes added after mount replay the source-to-slot bloom with a fast
    // spring and no stagger, starting partly bloomed so they never flash blank.
    expect(QUICK_BLOOM_START).toBeGreaterThan(0)
    expect(QUICK_BLOOM_START).toBeLessThan(0.5)
    for (const rank of [0, 12, 100]) {
      expect(cardEntrance(rank, { quickEnter: true })).toEqual({
        from: QUICK_BLOOM_START,
        delay: 0,
        immediate: false,
        quick: true,
      })
    }
    // A direct locate still paints cards settled on their first frame, even
    // when the node itself was created moments before the layer mounted.
    expect(cardEntrance(12, { skipEntrance: true })).toEqual({
      from: 1,
      delay: 0,
      immediate: true,
      quick: false,
    })
    expect(cardEntrance(12, { quickEnter: true, skipEntrance: true })).toEqual({
      from: 1,
      delay: 0,
      immediate: true,
      quick: false,
    })
  })

  it('compresses large-tree stagger ranks so cards do not sit blank for the max delay', () => {
    const ranks = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`n${index}`, index]))
    const compressed = compressBloomRanks(ranks, 500)
    expect(compressed.n0).toBe(0)
    expect(Math.max(...Object.values(compressed))).toBe(12)
    expect(cardEntrance(compressed.n499).delay).toBeLessThanOrEqual(0.56)
    expect(cardEntrance(compressed.n10).delay).toBeLessThan(cardEntrance(compressed.n400).delay)
    // Small trees keep their existing distance-order ranks unchanged.
    expect(compressBloomRanks({ a: 0, b: 3 }, 2)).toEqual({ a: 0, b: 3 })
  })

  it('uses the same initial load bloom for big and small trees', () => {
    expect(skipsBloomEntrance(undefined, 500)).toBe(false)
    expect(skipsBloomEntrance(false, 2000)).toBe(false)
    expect(skipsBloomEntrance(true, 500)).toBe(true)
    expect(cardEntrance(0)).toEqual({
      from: 0,
      delay: 0.26,
      immediate: false,
      quick: false,
    })
    expect(cardEntrance(40).delay).toBeCloseTo(1.22, 6)
    expect(cardEntrance(100).delay).toBeCloseTo(1.22, 6)
    expect(cardEntrance(500, { skipEntrance: skipsBloomEntrance(undefined, 500) })).toMatchObject({
      from: 0,
      delay: 1.22,
      immediate: false,
      quick: false,
    })
    // Newly added cards still use the fast local bloom.
    expect(cardEntrance(12, { quickEnter: true })).toEqual({
      from: QUICK_BLOOM_START,
      delay: 0,
      immediate: false,
      quick: true,
    })
    // Direct locate still skips the load bloom.
    expect(cardEntrance(12, { skipEntrance: true })).toEqual({
      from: 1,
      delay: 0,
      immediate: true,
      quick: false,
    })
  })

  it('re-bends a cubic from source to target with progress', () => {
    const source = { x: 100, y: 100 }
    const target = { x: 500, y: 220 }
    expect(bloomLinkPath(source, target, 0)).toBe(
      'M 100.00 100.00 C 100.00 100.00 100.00 100.00 100.00 100.00',
    )
    expect(bloomLinkPath(source, target, 1)).toBe(
      'M 100.00 100.00 C 308.00 100.00 292.00 220.00 500.00 220.00',
    )
  })

  it('draws root links through the midpoint', () => {
    expect(rootLinkPath({ x: 0, y: 0 }, { x: 100, y: 60 })).toBe(
      'M 0.00 0.00 C 50.00 0.00 50.00 60.00 100.00 60.00',
    )
  })
})

describe('focus target rect', () => {
  it('opens a large reading pane at 1440 × 900', () => {
    const rect = focusTargetRect(1440, 900)
    expect(rect.width).toBeGreaterThan(1000)
    expect(rect.width).toBeLessThanOrEqual(1120)
    expect(rect.height).toBeCloseTo(rect.width / 1.55, 0)
    expect(rect.left).toBeCloseTo((1440 - rect.width) / 2, 0)
    expect(rect.top).toBeGreaterThanOrEqual(92)
    expect(rect.top + rect.height).toBeLessThan(900 - 60)
  })

  it('keeps the bottom rail inside short desktop viewports', () => {
    for (const [width, height] of [
      [1440, 800],
      [1280, 720],
      [1024, 768],
    ] as const) {
      const rect = focusTargetRect(width, height)
      const railTop = rect.top + rect.height + 16
      expect(rect.top).toBeGreaterThanOrEqual(92)
      expect(rect.left).toBeGreaterThanOrEqual(0)
      expect(rect.left + rect.width).toBeLessThanOrEqual(width)
      expect(railTop + 66).toBeLessThanOrEqual(height)
    }
    const large = focusTargetRect(1280, 720, 2)
    const railScale = Math.min(2, 1.35)
    const railTop = large.top + large.height + 16 * Math.min(2, 1.25)
    expect(railTop + 66 * railScale).toBeLessThanOrEqual(720)
  })

  it('grows the panel with the UI scale while staying inside the viewport', () => {
    const base = focusTargetRect(1440, 1100)
    const large = focusTargetRect(1440, 1100, 2)
    expect(large.width).toBeGreaterThan(base.width)
    expect(large.height).toBeGreaterThan(base.height)
    expect(large.width).toBeLessThanOrEqual(1440 - 72)
    expect(large.left).toBeGreaterThanOrEqual(0)
    const short = focusTargetRect(1440, 900, 2)
    expect(short.left).toBeGreaterThanOrEqual(0)
    expect(short.left + short.width).toBeLessThanOrEqual(1440)
  })

  it('portraits the panel on phones', () => {
    const rect = focusTargetRect(390, 844)
    expect(rect.left).toBe(12)
    expect(rect.width).toBe(366)
    expect(rect.height).toBeGreaterThan(600)
  })
})

describe('helpers', () => {
  it('clamps values', () => {
    expect(clamp(5, 0, 3)).toBe(3)
    expect(clamp(-1, 0, 3)).toBe(0)
    expect(clamp(2, 0, 3)).toBe(2)
  })
})
