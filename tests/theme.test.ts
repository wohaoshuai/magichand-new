import { describe, expect, it } from 'vitest'
import { isTheme, resolveTheme, themeColor } from '../src/lib/theme'

describe('theme resolution', () => {
  it('recognises the two supported themes', () => {
    expect(isTheme('light')).toBe(true)
    expect(isTheme('dark')).toBe(true)
    expect(isTheme('sepia')).toBe(false)
    expect(isTheme(null)).toBe(false)
  })

  it('prefers an explicit stored choice over the system preference', () => {
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
  })

  it('follows the system preference on first visit', () => {
    expect(resolveTheme(null, true)).toBe('dark')
    expect(resolveTheme(undefined, false)).toBe('light')
    expect(resolveTheme('bogus', true)).toBe('dark')
  })

  it('matches the browser chrome colour to the canvas', () => {
    expect(themeColor('light')).toBe('#ffffff')
    expect(themeColor('dark')).toBe('#000000')
  })
})
