import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { edgePathBetween, graphGeometry, nodeRect } from '../draw/graph-model'
import type { DrawNode } from '../draw/types'

function makeNode(col: number, row = 0, id = `n-${col}`): DrawNode {
  return {
    id,
    order: col + 1,
    kicker: 'FEATURE',
    phase: 'build',
    title: '功能',
    summary: '',
    col,
    row,
  }
}

describe('draw edge routing', () => {
  it('keeps same-row skip-column edges as straight horizontal lines', () => {
    const category = makeNode(1, 0, 'category')
    const first = makeNode(2, 0, 'first')
    const second = makeNode(3, 0, 'second')
    const third = makeNode(4, 0, 'third')
    const nodes = [category, first, second, third]
    const density = 3
    const geometry = graphGeometry({ nodes, cols: 5, rows: 1 }, density, 'ultra')

    const adjacent = edgePathBetween(category, first, density, 'ultra', geometry)
    const jump = edgePathBetween(category, second, density, 'ultra', geometry)
    const farthest = edgePathBetween(category, third, density, 'ultra', geometry)

    for (const d of [adjacent, jump, farthest]) {
      // Plain cubic S-curve only — no orthogonal detour elbows below the row.
      expect(d).toMatch(/^M [-\d.]+ [-\d.]+ C [-\d.]+ [-\d.]+, [-\d.]+ [-\d.]+, [-\d.]+ [-\d.]+$/)
      expect(d).not.toContain(' Q ')
      expect(d).not.toContain(' L ')
    }

    const fromRect = nodeRect(category, geometry)
    const toRect = nodeRect(second, geometry)
    const startY = fromRect.top + fromRect.height / 2
    const endY = toRect.top + toRect.height / 2
    const numbers = (jump.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
    expect(numbers[1]).toBeCloseTo(startY, 5)
    expect(numbers[3]).toBeCloseTo(startY, 5)
    expect(numbers[5]).toBeCloseTo(endY, 5)
    expect(numbers[7]).toBeCloseTo(endY, 5)
    // Same-row edges stay on one horizontal line, straight through the row.
    expect(startY).toBeCloseTo(endY, 5)
    expect(jump).toBe(edgePathBetween(category, second, density, 'ultra', geometry))
  })

  it('masks straight lines behind ultra labels with an opaque paper background', () => {
    const css = fs.readFileSync(new URL('../draw/styles/cards.css', import.meta.url), 'utf8')
    const block = css.match(/\.draw-card\.is-ultra\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(block).toContain('background: var(--paper)')
    expect(block).not.toContain('background: transparent')
    // Cards paint above the edge SVG, so the background hides the line.
    expect(css).not.toMatch(/\.draw-card\.is-ultra[^{]*\{[^}]*z-index:\s*-/)
  })
})
