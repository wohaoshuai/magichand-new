import { describe, expect, it } from 'vitest'
import { isIOSWebKit, KEYBOARD_MIN_INSET, readKeyboard } from '../src/lib/keyboard'

describe('readKeyboard', () => {
  it('reports the covered bottom of the layout viewport', () => {
    expect(readKeyboard(1024, { height: 640, offsetTop: 0, scale: 1 })).toEqual({
      open: true,
      inset: 384,
    })
    expect(readKeyboard(768, { height: 360, offsetTop: 0, scale: 1 })).toEqual({
      open: true,
      inset: 408,
    })
  })

  it('ignores Safari panning the page to the focused field', () => {
    // iOS 26 probe: layout is 660 tall, visual 257, page panned by 403.
    expect(readKeyboard(660, { height: 257, offsetTop: 403, offsetLeft: 0, scale: 1 })).toEqual({
      open: true,
      inset: 403,
    })
  })

  it('treats small visual viewport changes as browser chrome, not a keyboard', () => {
    expect(readKeyboard(900, { height: 900 - KEYBOARD_MIN_INSET, offsetTop: 0, scale: 1 })).toEqual({
      open: false,
      inset: 0,
    })
    expect(readKeyboard(900, { height: 850, offsetTop: 0, scale: 1 })).toEqual({
      open: false,
      inset: 0,
    })
  })

  it('does not confuse pinch-zoom with a keyboard', () => {
    expect(readKeyboard(900, { height: 420, offsetTop: 0, scale: 1.8 })).toEqual({
      open: false,
      inset: 0,
    })
  })

  it('handles missing visual viewport gracefully', () => {
    expect(readKeyboard(900, null)).toEqual({ open: false, inset: 0 })
    expect(readKeyboard(900, undefined)).toEqual({ open: false, inset: 0 })
    expect(readKeyboard(Number.NaN, { height: 400, offsetTop: 0, scale: 1 })).toEqual({
      open: false,
      inset: 0,
    })
  })
})

describe('isIOSWebKit', () => {
  const IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
  const IPAD =
    'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
  const MAC =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
  const PIXEL =
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'

  it('matches iPhone and iPad Safari', () => {
    expect(isIOSWebKit({ userAgent: IPHONE, platform: 'iPhone', maxTouchPoints: 5 })).toBe(true)
    expect(isIOSWebKit({ userAgent: IPAD, platform: 'iPad', maxTouchPoints: 5 })).toBe(true)
  })

  it('matches iPadOS masquerading as a touch Mac, not a desktop Mac', () => {
    expect(isIOSWebKit({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true)
    expect(isIOSWebKit({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false)
  })

  it('never matches Android or missing navigator info', () => {
    expect(isIOSWebKit({ userAgent: PIXEL, platform: 'Linux armv8l', maxTouchPoints: 5 })).toBe(false)
    expect(isIOSWebKit({})).toBe(false)
  })
})
