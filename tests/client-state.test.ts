import { describe, expect, it } from 'vitest'
import type { ForestState, TaskNode } from '../shared/types'
import { CLIENT_ACTIVITY_LIMIT, slimStateForClient } from '../server/client-state'

function node(id: string, count: number): TaskNode {
  return {
    id,
    sessionId: 'sess_1',
    parentId: null,
    title: id,
    prompt: id,
    status: 'done',
    result: '',
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    completedAt: null,
    dshMessageId: null,
    finishReason: 'completed',
    durationMs: null,
    todos: [],
    activity: Array.from({ length: count }, (_, index) => ({
      id: `${id}-${index}`,
      kind: 'step' as const,
      name: 'step',
      at: '2026-01-01T00:00:00.000Z',
    })),
  }
}

function state(nodes: TaskNode[]): ForestState {
  return {
    sessions: [],
    nodes,
    runtime: {
      mode: 'live',
      status: 'ready',
      label: 'x',
      error: null,
      provider: 'x',
      model: 'x',
      cwd: '/tmp',
      pendingApprovals: [],
    },
    revision: 7,
  }
}

describe('slimStateForClient', () => {
  it('keeps recent activity and flags truncated nodes without mutating state', () => {
    const small = node('small', 2)
    const big = node('big', CLIENT_ACTIVITY_LIMIT + 3)
    const original = state([small, big])
    const slim = slimStateForClient(original)
    expect(slim.revision).toBe(7)
    expect(slim.nodes[0]).toBe(small)
    expect(slim.nodes[1].activity).toHaveLength(CLIENT_ACTIVITY_LIMIT)
    expect(slim.nodes[1].activity[0].id).toBe(`${big.id}-3`)
    expect(slim.nodes[1].activityTruncated).toBe(true)
    expect(big.activity).toHaveLength(CLIENT_ACTIVITY_LIMIT + 3)
    expect(big.activityTruncated).toBeUndefined()
  })

  it('returns the original state when no node needs trimming', () => {
    const original = state([node('a', 1), node('b', CLIENT_ACTIVITY_LIMIT)])
    expect(slimStateForClient(original)).toBe(original)
  })
})
