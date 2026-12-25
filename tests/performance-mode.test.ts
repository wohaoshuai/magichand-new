import { afterEach, describe, expect, it } from 'vitest'
import {
  applyPerformanceMode,
  isPerformanceMode,
  normalizePerformanceMode,
} from '../src/lib/performance-mode'
import { prefersReducedMotion } from '../src/lib/motion'

afterEach(() => {
  applyPerformanceMode(false)
})

describe('performance mode', () => {
  it('parses stored toggle values safely', () => {
    expect(normalizePerformanceMode('1')).toBe(true)
    expect(normalizePerformanceMode('true')).toBe(true)
    expect(normalizePerformanceMode('on')).toBe(true)
    expect(normalizePerformanceMode(true)).toBe(true)
    expect(normalizePerformanceMode('0')).toBe(false)
    expect(normalizePerformanceMode(null)).toBe(false)
    expect(normalizePerformanceMode('otherwise')).toBe(false)
  })

  it('treats performance mode as reduced motion for JS animations', () => {
    applyPerformanceMode(false)
    expect(isPerformanceMode()).toBe(false)
    expect(prefersReducedMotion()).toBe(false)
    applyPerformanceMode(true)
    expect(isPerformanceMode()).toBe(true)
    expect(prefersReducedMotion()).toBe(true)
  })
})
