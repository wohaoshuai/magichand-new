import { describe, expect, it } from 'vitest'
import { panToFilteredContent, panToLocateTarget } from '../src/lib/locate'

const base = {
  targetX: 0,
  targetY: 0,
  cameraX: 0,
  cameraY: 0,
  viewportWidth: 1440,
  viewportHeight: 900,
  panLimitX: 2000,
  panLimitY: 2000,
}

describe('focus node camera target', () => {
  it('centers a node in the viewport', () => {
    const pan = panToLocateTarget({
      ...base,
      targetX: 1200,
      targetY: 800,
    })
    expect(pan).toEqual({ x: 720 - 1200, y: 450 - 800 })
    // The node center maps to the viewport center once panned.
    expect(pan.x + 1200).toBe(720)
    expect(pan.y + 800).toBe(450)
  })

  it('accounts for the flow tree camera shift', () => {
    const pan = panToLocateTarget({
      ...base,
      cameraX: -304,
      targetX: 900,
      cameraY: 0,
      targetY: 0,
    })
    expect(pan.x).toBe(720 + 304 - 900)
  })

  it('respects the pan limits in both directions', () => {
    const pan = panToLocateTarget({
      ...base,
      targetX: 100,
      targetY: -5000,
      panLimitX: 120,
      panLimitY: 300,
    })
    expect(pan).toEqual({ x: 600, y: 600 })
    const opposite = panToLocateTarget({
      ...base,
      targetX: 5000,
      targetY: 5000,
      panLimitX: 800,
      panLimitY: 900,
    })
    expect(opposite).toEqual({ x: -800, y: -900 })
  })
})


describe('focus node top bound', () => {
  it('honours a larger positive Y allowance for tall scaled trees', () => {
    const pan = panToLocateTarget({
      ...base,
      targetY: -1500,
      maxPositivePanY: 1200,
    })
    expect(pan.y).toBe(1200)
    expect(panToLocateTarget({ ...base, targetX: -1500 }).x).toBe(600)
  })
})


describe('pan back to filtered content', () => {
  it('centers the filtered cloud even when the camera was parked far away', () => {
    const pan = panToFilteredContent({
      ...base,
      bounds: { minX: 480, maxX: 900, minY: -100, maxY: 220 },
      sessionY: 58,
      cameraX: -304,
      cameraY: 441,
      maxPositivePanY: 800,
    })
    // Cloud center in world coordinates, accounting for the session offset.
    const targetX = (480 + 900) / 2
    const targetY = 58 + (-100 + 220) / 2
    expect(pan.x + (-304) + targetX).toBe(720)
    expect(pan.y + 441 + targetY).toBe(450)
  })

  it('falls back to the tree origin when no nodes match', () => {
    const pan = panToFilteredContent({
      ...base,
      bounds: null,
      sessionY: 0,
      cameraX: -304,
      cameraY: 200,
    })
    expect(pan).toEqual(panToLocateTarget({ ...base, cameraX: -304, cameraY: 200 }))
  })
})
