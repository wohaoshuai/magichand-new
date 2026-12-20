import { describe, expect, it } from 'vitest'
import { BLOOM_SLOTS, slotFor } from '../src/lib/layout'

function overlaps(a: ReturnType<typeof slotFor>, b: ReturnType<typeof slotFor>): boolean {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2
  )
}

describe('extra bloom slots', () => {
  it('keeps large trees collision-free and away from the hidden pill column', () => {
    const slots = Array.from({ length: 60 }, (_, index) => slotFor(index))
    for (let index = 0; index < slots.length; index += 1) {
      if (index >= BLOOM_SLOTS.length) {
        expect(slots[index].x - slots[index].w / 2).toBeGreaterThan(BLOOM_SLOTS[0].x - 200)
      }
      for (let other = index + 1; other < slots.length; other += 1) {
        expect(
          overlaps(slots[index], slots[other]),
          `${index} overlaps ${other}`,
        ).toBe(false)
      }
    }
  })

  it('stays deterministic past the fixed cloud', () => {
    expect(slotFor(20)).toEqual(slotFor(20))
    expect(slotFor(20)).not.toEqual(BLOOM_SLOTS[20 % BLOOM_SLOTS.length])
    expect(slotFor(20)).not.toEqual(slotFor(21))
  })
})
