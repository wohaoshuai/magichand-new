import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  hasTextSelection,
  hasTextSelectionWithin,
  installTextSelectionClickGuard,
} from '../src/lib/selection'

class FakeElement {
  constructor(readonly name: string) {}
}

function asElement(fake: FakeElement): Element {
  return fake as unknown as Element
}

interface FakeSelection {
  isCollapsed: boolean
  rangeCount: number
  text: string
  intersects: boolean
  toString(): string
  getRangeAt(index: number): { intersectsNode(node: Element): boolean }
}

function makeSelection(overrides: Partial<FakeSelection> = {}): FakeSelection {
  const selection: FakeSelection = {
    isCollapsed: false,
    rangeCount: 1,
    text: 'selected copy',
    intersects: true,
    toString: () => selection.text,
    getRangeAt: () => ({ intersectsNode: () => selection.intersects }),
    ...overrides,
  }
  return selection
}

function makeDocument() {
  const listeners = new Map<string, Set<(event: unknown) => void>>()
  const document = {
    addEventListener(type: string, listener: (event: unknown) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(listener)
    },
    removeEventListener(type: string, listener: (event: unknown) => void) {
      listeners.get(type)?.delete(listener)
    },
    dispatch(type: string, event: unknown) {
      for (const listener of listeners.get(type) ?? []) listener(event)
    },
  }
  return document
}

function pointerEvent(overrides: Record<string, unknown> = {}) {
  return {
    button: 0,
    isPrimary: true,
    pointerId: 1,
    clientX: 10,
    clientY: 10,
    ...overrides,
  }
}

function clickEvent(fakeTarget: FakeElement) {
  const event = {
    target: asElement(fakeTarget),
    defaultPrevented: false,
    stopped: false,
    preventDefault() {
      event.defaultPrevented = true
    },
    stopPropagation() {
      event.stopped = true
    },
  }
  return event
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('selection helpers', () => {
  it('reports non-collapsed selections with text', () => {
    vi.stubGlobal('window', { getSelection: () => makeSelection() })
    expect(hasTextSelection()).toBe(true)

    vi.stubGlobal('window', { getSelection: () => makeSelection({ isCollapsed: true }) })
    expect(hasTextSelection()).toBe(false)

    vi.stubGlobal('window', { getSelection: () => makeSelection({ text: '   ' }) })
    expect(hasTextSelection()).toBe(false)
  })

  it('detects whether a selection intersects a target element', () => {
    vi.stubGlobal('Element', FakeElement)
    const target = new FakeElement('button')
    vi.stubGlobal('window', { getSelection: () => makeSelection() })
    expect(hasTextSelectionWithin(asElement(target))).toBe(true)

    vi.stubGlobal('window', { getSelection: () => makeSelection({ intersects: false }) })
    expect(hasTextSelectionWithin(asElement(target))).toBe(false)

    vi.stubGlobal('window', { getSelection: () => makeSelection({ text: '' }) })
    expect(hasTextSelectionWithin(asElement(target))).toBe(false)

    expect(hasTextSelectionWithin(null)).toBe(false)
  })

  it('swallows the click that ends a drag-selection', () => {
    vi.stubGlobal('Element', FakeElement)
    const target = new FakeElement('card')
    const selection = makeSelection({ isCollapsed: true, text: '' })
    vi.stubGlobal('window', { getSelection: () => selection })
    vi.stubGlobal('document', makeDocument())
    const dispose = installTextSelectionClickGuard()
    const doc = (globalThis as unknown as { document: ReturnType<typeof makeDocument> }).document

    doc.dispatch('pointerdown', pointerEvent())
    doc.dispatch('pointermove', pointerEvent({ clientX: 90 }))
    selection.isCollapsed = false
    selection.text = 'copied text'
    doc.dispatch('pointerup', pointerEvent({ clientX: 90 }))

    const click = clickEvent(target)
    doc.dispatch('click', click)
    expect(click.defaultPrevented).toBe(true)
    expect(click.stopped).toBe(true)
    dispose()
  })

  it('lets a plain click through after an existing selection', () => {
    vi.stubGlobal('Element', FakeElement)
    const target = new FakeElement('card')
    vi.stubGlobal('window', { getSelection: () => makeSelection() })
    vi.stubGlobal('document', makeDocument())
    const dispose = installTextSelectionClickGuard()
    const doc = (globalThis as unknown as { document: ReturnType<typeof makeDocument> }).document

    doc.dispatch('pointerdown', pointerEvent())
    doc.dispatch('pointerup', pointerEvent())
    const click = clickEvent(target)
    doc.dispatch('click', click)
    expect(click.defaultPrevented).toBe(false)
    expect(click.stopped).toBe(false)
    dispose()
  })

  it('swallows a click when a long press creates a selection without moving', () => {
    vi.stubGlobal('Element', FakeElement)
    const target = new FakeElement('card')
    const selection = makeSelection({ isCollapsed: true, text: '' })
    vi.stubGlobal('window', { getSelection: () => selection })
    vi.stubGlobal('document', makeDocument())
    const dispose = installTextSelectionClickGuard()
    const doc = (globalThis as unknown as { document: ReturnType<typeof makeDocument> }).document

    doc.dispatch('pointerdown', pointerEvent())
    selection.isCollapsed = false
    selection.text = 'long press copy'
    doc.dispatch('pointerup', pointerEvent())
    const click = clickEvent(target)
    doc.dispatch('click', click)
    expect(click.defaultPrevented).toBe(true)
    dispose()
  })

  it('leaves clicks untouched when no text is selected', () => {
    vi.stubGlobal('Element', FakeElement)
    const target = new FakeElement('card')
    const selection = makeSelection({ isCollapsed: true, text: '' })
    vi.stubGlobal('window', { getSelection: () => selection })
    vi.stubGlobal('document', makeDocument())
    const dispose = installTextSelectionClickGuard()
    const doc = (globalThis as unknown as { document: ReturnType<typeof makeDocument> }).document

    doc.dispatch('pointerdown', pointerEvent())
    doc.dispatch('pointermove', pointerEvent({ clientX: 90 }))
    doc.dispatch('pointerup', pointerEvent({ clientX: 90 }))
    const click = clickEvent(target)
    doc.dispatch('click', click)
    expect(click.defaultPrevented).toBe(false)
    dispose()
  })
})
