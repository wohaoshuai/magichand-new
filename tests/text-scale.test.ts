import { describe, expect, it } from 'vitest'
import { TEXT_SCALE_MAX, TEXT_SCALE_MIN, clampTextScale } from '../src/hooks/useTextScale'

describe('text and UI scale', () => {
  it('covers a wide 70%-200% range', () => {
    expect(TEXT_SCALE_MIN).toBe(0.7)
    expect(TEXT_SCALE_MAX).toBe(2)
    expect(clampTextScale(0.5)).toBe(0.7)
    expect(clampTextScale(3)).toBe(2)
    expect(clampTextScale(1.25)).toBe(1.25)
    expect(clampTextScale(1.234)).toBe(1.23)
    expect(clampTextScale(Number.NaN)).toBe(1)
  })
})
