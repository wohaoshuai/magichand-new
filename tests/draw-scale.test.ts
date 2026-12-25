import { describe, expect, it } from 'vitest'
import { MAX_SCALE, MIN_SCALE } from '../draw/graph-model'
import {
  SCENE_SCALE_STORAGE_KEY,
  normalizeSceneScale,
  parseStoredScale,
  persistStoredScale,
  readStoredScale,
} from '../draw/scale'

function installStorage() {
  const store = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value))
    },
  }
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: { localStorage },
  })
  return {
    store,
    restore: () => {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
      else delete (globalThis as { window?: unknown }).window
    },
  }
}

describe('draw scale persistence', () => {
  it('normalizes and clamps scale values', () => {
    expect(normalizeSceneScale(0.828721)).toBe(0.8287)
    expect(normalizeSceneScale(10)).toBe(MAX_SCALE)
    expect(normalizeSceneScale(0.01)).toBe(MIN_SCALE)
  })

  it('parses only valid positive scales and clamps the range', () => {
    expect(parseStoredScale(null)).toBeNull()
    expect(parseStoredScale('')).toBeNull()
    expect(parseStoredScale('not-a-number')).toBeNull()
    expect(parseStoredScale('0')).toBeNull()
    expect(parseStoredScale('-1.2')).toBeNull()
    expect(parseStoredScale('1.25')).toBe(1.25)
    expect(parseStoredScale('9')).toBe(MAX_SCALE)
    expect(parseStoredScale('0.01')).toBe(MIN_SCALE)
  })

  it('round-trips the last opened scale through localStorage', () => {
    const storage = installStorage()
    try {
      expect(readStoredScale()).toBeNull()
      persistStoredScale(1.35)
      expect(storage.store.get(SCENE_SCALE_STORAGE_KEY)).toBe('1.35')
      expect(readStoredScale()).toBe(1.35)

      persistStoredScale(9)
      expect(readStoredScale()).toBe(MAX_SCALE)

      persistStoredScale(Number.NaN)
      persistStoredScale(0)
      expect(readStoredScale()).toBe(MAX_SCALE)
    } finally {
      storage.restore()
    }
  })

  it('falls back to null when storage is unavailable', () => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        localStorage: {
          getItem: () => {
            throw new Error('blocked')
          },
          setItem: () => {
            throw new Error('blocked')
          },
        },
      },
    })
    try {
      expect(readStoredScale()).toBeNull()
      expect(() => persistStoredScale(1.2)).not.toThrow()
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
      else delete (globalThis as { window?: unknown }).window
    }
  })
})
