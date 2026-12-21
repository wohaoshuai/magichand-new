import { describe, expect, it } from 'vitest'
import {
  isTheme,
  isThemePreference,
  normalizeThemePreference,
  resolveTheme,
  resolveThemePreference,
  themeColor,
} from '../src/lib/theme'

describe('theme resolution', () => {
  it('recognises the two supported themes', () => {
    expect(isTheme('light')).toBe(true)
    expect(isTheme('dark')).toBe(true)
    expect(isTheme('system')).toBe(false)
    expect(isTheme('sepia')).toBe(false)
    expect(isTheme(null)).toBe(false)
  })

  it('recognises system and explicit theme preferences', () => {
    expect(isThemePreference('system')).toBe(true)
    expect(isThemePreference('light')).toBe(true)
    expect(isThemePreference('dark')).toBe(true)
    expect(isThemePreference('sepia')).toBe(false)
    expect(isThemePreference(null)).toBe(false)
  })

  it('normalises missing or legacy values to follow the system', () => {
    expect(normalizeThemePreference('system')).toBe('system')
    expect(normalizeThemePreference('dark')).toBe('dark')
    expect(normalizeThemePreference(null)).toBe('system')
    expect(normalizeThemePreference(undefined)).toBe('system')
    expect(normalizeThemePreference('bogus')).toBe('system')
  })

  it('resolves the system preference to the current OS theme', () => {
    expect(resolveThemePreference('system', true)).toBe('dark')
    expect(resolveThemePreference('system', false)).toBe('light')
  })

  it('prefers an explicit stored choice over the system preference', () => {
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveThemePreference('dark', false)).toBe('dark')
    expect(resolveThemePreference('light', true)).toBe('light')
  })

  it('follows the system preference for system, missing, or legacy values', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme(null, true)).toBe('dark')
    expect(resolveTheme(undefined, false)).toBe('light')
    expect(resolveTheme('bogus', true)).toBe('dark')
  })

  it('matches the browser chrome colour to the canvas', () => {
    expect(themeColor('light')).toBe('#ffffff')
    expect(themeColor('dark')).toBe('#000000')
  })
})
