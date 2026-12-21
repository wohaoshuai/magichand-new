import { describe, expect, it } from 'vitest'
import type { TaskNode } from '../shared/types'
import {
  ACTIVE_NEW_QUICK_FILTER,
  EMPTY_NODE_FILTER,
  filterNodes,
  isActiveNewQuickFilter,
  toggleActiveNewQuickFilter,
  type NodeFilterState,
} from '../src/lib/node-filter'

function node(id: string, overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id,
    sessionId: 'session_1',
    parentId: null,
    title: `Task ${id}`,
    prompt: 'Do the thing',
    status: 'done',
    result: 'A finished result',
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    completedAt: '2026-01-01T00:00:00.000Z',
    dshMessageId: null,
    finishReason: 'completed',
    durationMs: null,
    todos: [],
    activity: [],
    resultReadAt: '2026-01-01T00:01:00.000Z',
    ...overrides,
  }
}

const running = node('running', { status: 'running', result: '', resultReadAt: undefined })
const queued = node('queued', { status: 'queued', result: '', resultReadAt: undefined })
const unread = node('unread', { resultReadAt: null })
const readDone = node('read-done')
const note = node('note', { kind: 'note', result: '', resultReadAt: undefined })

describe('Active & new quick toggle', () => {
  it('matches running, queued and unread-result nodes only', () => {
    const nodes = [running, queued, unread, readDone, note]
    expect(filterNodes(nodes, ACTIVE_NEW_QUICK_FILTER).map((item) => item.id)).toEqual([
      'running',
      'queued',
      'unread',
    ])
  })

  it('recognises only the exact preset as active', () => {
    expect(isActiveNewQuickFilter(EMPTY_NODE_FILTER)).toBe(false)
    expect(isActiveNewQuickFilter(ACTIVE_NEW_QUICK_FILTER)).toBe(true)
    expect(isActiveNewQuickFilter({ statuses: ['new', 'active'], kinds: [], timeRange: 'all' })).toBe(true)
    expect(isActiveNewQuickFilter({ statuses: ['active'], kinds: [], timeRange: 'all' })).toBe(false)
    expect(isActiveNewQuickFilter({ statuses: ['active', 'new', 'done'], kinds: [], timeRange: 'all' })).toBe(false)
    expect(isActiveNewQuickFilter({ statuses: ['active', 'new'], kinds: ['task'], timeRange: 'all' })).toBe(false)
  })

  it('toggles between the preset and no filter from any other filter state', () => {
    expect(toggleActiveNewQuickFilter(EMPTY_NODE_FILTER)).toEqual(ACTIVE_NEW_QUICK_FILTER)
    expect(toggleActiveNewQuickFilter(ACTIVE_NEW_QUICK_FILTER)).toEqual(EMPTY_NODE_FILTER)

    const custom: NodeFilterState = { statuses: ['failed'], kinds: ['note'], timeRange: 'all' }
    expect(toggleActiveNewQuickFilter(custom)).toEqual(ACTIVE_NEW_QUICK_FILTER)
    expect(toggleActiveNewQuickFilter({ statuses: ['active', 'new'], kinds: ['result'], timeRange: 'all' })).toEqual(
      ACTIVE_NEW_QUICK_FILTER,
    )
  })
})
