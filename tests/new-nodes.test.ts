import { describe, expect, it } from 'vitest'
import { NEW_NODE_ENTRANCE_WINDOW_MS, createNewNodeTracker } from '../src/lib/new-nodes'

describe('new node tracker', () => {
  it('treats the initial snapshot as existing and later nodes as new', () => {
    const tracker = createNewNodeTracker()
    expect([...tracker.update([{ id: 'a' }, { id: 'b' }])]).toEqual([])
    expect([...tracker.update([{ id: 'a' }, { id: 'b' }, { id: 'c' }])]).toEqual(['c'])
    expect([...tracker.update([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }])]).toEqual([
      'c',
      'd',
    ])
  })

  it('keeps nodes created in an initially empty tree new', () => {
    const tracker = createNewNodeTracker()
    expect([...tracker.update([])]).toEqual([])
    expect([...tracker.update([{ id: 'first' }])]).toEqual(['first'])
    expect([...tracker.update([{ id: 'first' }, { id: 'second' }])]).toEqual(['first', 'second'])
  })

  it('does not mark initial nodes as new when the list is reordered', () => {
    const tracker = createNewNodeTracker()
    tracker.update([{ id: 'a' }, { id: 'b' }])
    expect([...tracker.update([{ id: 'b' }, { id: 'a' }])]).toEqual([])
  })

  it('treats a node created just before mount as new (new tree layer)', () => {
    const now = Date.parse('2026-12-21T00:00:10.000Z')
    const tracker = createNewNodeTracker({ now })
    const fresh = tracker.update([
      { id: 'old', createdAt: '2026-12-20T23:00:00.000Z' },
      { id: 'just-made', createdAt: '2026-12-21T00:00:09.500Z' },
    ])
    expect([...fresh]).toEqual(['just-made'])
  })

  it('does not treat older nodes as new on mount', () => {
    const now = Date.parse('2026-12-21T00:00:10.000Z')
    const tracker = createNewNodeTracker({ now })
    const fresh = tracker.update([
      {
        id: 'old',
        createdAt: new Date(now - NEW_NODE_ENTRANCE_WINDOW_MS - 1).toISOString(),
      },
    ])
    expect([...fresh]).toEqual([])
  })

  it('ignores missing or invalid timestamps', () => {
    const now = Date.parse('2026-12-21T00:00:10.000Z')
    const tracker = createNewNodeTracker({ now })
    const fresh = tracker.update([{ id: 'a' }, { id: 'b', createdAt: 'not-a-date' }])
    expect([...fresh]).toEqual([])
  })
})
