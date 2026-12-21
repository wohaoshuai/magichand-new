import { describe, expect, it } from 'vitest'
import { layoutBloomNodes, treeCameraY } from '../src/lib/layout'
import {
  panBoundsToCenterTargets,
  panToFilteredContent,
  panToLocateTarget,
} from '../src/lib/locate'
import { topRevealPanLimit } from '../src/lib/pan'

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


describe('focus pan bounds', () => {
  it('expands bounds so focus can center cards at the edges of a wide view', () => {
    const viewportWidth = 1920
    const viewportHeight = 1080
    const cameraX = -304
    const cameraY = 500
    const targets = [
      { x: 528, y: -470 },
      { x: 1580, y: 220 },
    ]
    const bounds = panBoundsToCenterTargets({
      targets,
      cameraX,
      cameraY,
      viewportWidth,
      viewportHeight,
      panLimitX: 1500,
      panLimitY: 950,
      maxPositivePanX: 600,
      maxPositivePanY: 600,
    })
    expect(bounds.maxPositivePanX).toBeGreaterThan(600)
    for (const target of targets) {
      const pan = panToLocateTarget({
        targetX: target.x,
        targetY: target.y,
        cameraX,
        cameraY,
        viewportWidth,
        viewportHeight,
        panLimitX: bounds.panLimitX,
        panLimitY: bounds.panLimitY,
        maxPositivePan: bounds.maxPositivePanX,
        maxPositivePanY: bounds.maxPositivePanY,
      })
      expect(pan.x + cameraX + target.x).toBeCloseTo(viewportWidth / 2, 5)
      expect(pan.y + cameraY + target.y).toBeCloseTo(viewportHeight / 2, 5)
    }
  })

  it('expands negative bounds for far-right and far-bottom cards', () => {
    const viewportWidth = 1440
    const viewportHeight = 900
    const targets = [
      { x: 1900, y: 1100 },
      { x: 350, y: 300 },
    ]
    const bounds = panBoundsToCenterTargets({
      targets,
      cameraX: 0,
      cameraY: 0,
      viewportWidth,
      viewportHeight,
      panLimitX: 760,
      panLimitY: 400,
      maxPositivePanX: 600,
      maxPositivePanY: 600,
    })
    expect(bounds.panLimitX).toBe(1180)
    expect(bounds.panLimitY).toBe(650)
    for (const target of targets) {
      const pan = panToLocateTarget({
        targetX: target.x,
        targetY: target.y,
        cameraX: 0,
        cameraY: 0,
        viewportWidth,
        viewportHeight,
        panLimitX: bounds.panLimitX,
        panLimitY: bounds.panLimitY,
        maxPositivePan: bounds.maxPositivePanX,
        maxPositivePanY: bounds.maxPositivePanY,
      })
      expect(pan.x + target.x).toBeCloseTo(viewportWidth / 2, 5)
      expect(pan.y + target.y).toBeCloseTo(viewportHeight / 2, 5)
    }
  })

  it('keeps existing bounds when they already allow centering', () => {
    expect(
      panBoundsToCenterTargets({
        targets: [{ x: 500, y: 400 }],
        cameraX: 0,
        cameraY: 0,
        viewportWidth: 1000,
        viewportHeight: 800,
        panLimitX: 5000,
        panLimitY: 5000,
        maxPositivePanX: 5000,
        maxPositivePanY: 5000,
      }),
    ).toEqual({
      panLimitX: 5000,
      panLimitY: 5000,
      maxPositivePanX: 5000,
      maxPositivePanY: 5000,
    })
  })

  it('centers every flow card even at large text scale and a top reveal-only bound', () => {
    const nodes = Array.from({ length: 20 }, (_, index) => ({
      id: `node-${index}`,
      parentId: null,
    }))
    const layout = layoutBloomNodes(nodes)
    const scale = 2
    const viewportWidth = 1440
    const viewportHeight = 900
    const topInset = 70
    const cameraX = -304
    const cameraY = treeCameraY(viewportHeight, topInset, 0)
    const targets = layout.placements.map((placement) => ({
      x: placement.x * scale,
      y: placement.y * scale,
    }))
    const bounds = panBoundsToCenterTargets({
      targets,
      cameraX,
      cameraY,
      viewportWidth,
      viewportHeight,
      panLimitX: 3000,
      panLimitY: 1900,
      maxPositivePanX: 600,
      maxPositivePanY: topRevealPanLimit({
        cameraY,
        minY: layout.bounds.minY * scale,
        topInset,
      }),
    })
    for (const target of targets) {
      const pan = panToLocateTarget({
        targetX: target.x,
        targetY: target.y,
        cameraX,
        cameraY,
        viewportWidth,
        viewportHeight,
        panLimitX: bounds.panLimitX,
        panLimitY: bounds.panLimitY,
        maxPositivePan: bounds.maxPositivePanX,
        maxPositivePanY: bounds.maxPositivePanY,
      })
      expect(pan.x + cameraX + target.x).toBeCloseTo(viewportWidth / 2, 5)
      expect(pan.y + cameraY + target.y).toBeCloseTo(viewportHeight / 2, 5)
    }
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
