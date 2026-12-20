import { describe, expect, it } from 'vitest'
import { isHoverPointer } from '../src/lib/pointer'

describe('hover pointer classification', () => {
  it('lets a mouse hover grow cards', () => {
    expect(isHoverPointer({ pointerType: 'mouse', buttons: 0, pressure: 0 })).toBe(true)
    expect(isHoverPointer({})).toBe(true)
  })

  it('keeps fingers from triggering hover growth', () => {
    expect(isHoverPointer({ pointerType: 'touch', buttons: 1, pressure: 0.5 })).toBe(false)
    expect(isHoverPointer({ pointerType: 'touch', buttons: 0, pressure: 0 })).toBe(false)
  })

  it('allows pen hover but ignores a pen that is touching the glass', () => {
    expect(isHoverPointer({ pointerType: 'pen', buttons: 0, pressure: 0 })).toBe(true)
    expect(isHoverPointer({ pointerType: 'pen', buttons: 1, pressure: 0 })).toBe(false)
    expect(isHoverPointer({ pointerType: 'pen', buttons: 0, pressure: 0.4 })).toBe(false)
  })
})
