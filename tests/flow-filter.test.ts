import { describe, expect, it } from 'vitest'
import type { TaskNode } from '../shared/types'
import {
  filterActiveAndNewNodes,
  isActiveFlowNode,
  isActiveOrNewFlowNode,
  isNewFlowNode,
  readFlowFilter,
} from '../src/lib/flow-filter'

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

describe('Flow active and new filter', () => {
  it('treats running and queued tasks as active', () => {
    expect(isActiveFlowNode(node('running', { status: 'running' }))).toBe(true)
    expect(isActiveFlowNode(node('queued', { status: 'queued' }))).toBe(true)
    expect(isActiveFlowNode(node('done', { status: 'done' }))).toBe(false)
    expect(isActiveFlowNode(node('failed', { status: 'error' }))).toBe(false)
    expect(isActiveFlowNode(node('stopped', { status: 'cancelled' }))).toBe(false)
  })

  it('treats only unread results with the NEW marker as new', () => {
    expect(isNewFlowNode(node('unread', { resultReadAt: null }))).toBe(true)
    expect(isNewFlowNode(node('read'))).toBe(false)
    expect(isNewFlowNode(node('legacy'))).toBe(false)
    expect(isNewFlowNode(node('empty', { result: '', outcome: '', resultReadAt: null }))).toBe(false)
    expect(isNewFlowNode(node('thought', { kind: 'thought', resultReadAt: null }))).toBe(false)
    expect(
      isNewFlowNode(
        node('artifact', {
          kind: 'artifact',
          artifact: { kind: 'table', title: 'Table', columns: ['A'], rows: [['1']] },
          resultReadAt: null,
        }),
      ),
    ).toBe(true)
  })

  it('keeps only active or new nodes in creation order', () => {
    const nodes = [
      node('read-done'),
      node('running', { status: 'running', resultReadAt: undefined, result: '' }),
      node('unread', { resultReadAt: null }),
      node('failed', { status: 'error', finishReason: 'error', resultReadAt: null }),
      node('queued', { status: 'queued', resultReadAt: undefined, result: '' }),
      node('stopped', { status: 'cancelled', finishReason: 'interrupted' }),
    ]
    expect(nodes.map(isActiveOrNewFlowNode)).toEqual([false, true, true, false, true, false])
    expect(filterActiveAndNewNodes(nodes).map((item) => item.id)).toEqual([
      'running',
      'unread',
      'queued',
    ])
  })

  it('reads the persisted toggle value', () => {
    expect(readFlowFilter('active-new')).toBe(true)
    expect(readFlowFilter('off')).toBe(false)
    expect(readFlowFilter(null)).toBe(false)
    expect(readFlowFilter('true')).toBe(false)
  })
})
