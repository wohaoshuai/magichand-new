import { describe, expect, it } from 'vitest'
import type { ForestState, SessionRecord, TaskNode } from '../shared/types'
import { deepEqual, reconcileForestState } from '../src/lib/state-sync'

function node(id: string, overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id,
    sessionId: 'session-a',
    parentId: null,
    title: id,
    prompt: id,
    status: 'done',
    result: `result ${id}`,
    error: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    startedAt: null,
    completedAt: null,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [{ content: 'todo', status: 'completed' }],
    activity: [{ id: `${id}-act`, kind: 'step', name: 'step', at: '2026-12-20T00:00:00.000Z' }],
    ...overrides,
  }
}

function session(id: string, overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id,
    dshSessionId: `dsh-${id}`,
    title: id,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...overrides,
  }
}

function snapshot(revision = 1): ForestState {
  return {
    revision,
    sessions: [session('session-a'), session('session-b')],
    nodes: [
      node('a1'),
      node('a2', { parentId: 'a1' }),
      node('b1', { sessionId: 'session-b' }),
    ],
    runtime: {
      mode: 'demo',
      status: 'ready',
      label: 'Demo',
      error: null,
      provider: 'perf',
      model: 'perf',
      cwd: '/tmp',
      pendingApprovals: [],
    },
  }
}

describe('deepEqual', () => {
  it('compares nested arrays and objects by value', () => {
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true)
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false)
    expect(deepEqual([1, 2], [2, 1])).toBe(false)
    expect(deepEqual(null, {})).toBe(false)
  })
})

describe('reconcileForestState', () => {
  it('returns the parsed snapshot unchanged on first load', () => {
    const next = snapshot()
    expect(reconcileForestState(null, next)).toBe(next)
  })

  it('keeps object and array identity when a snapshot is value-identical', () => {
    const previous = snapshot(1)
    const next = snapshot(1)
    const result = reconcileForestState(previous, next)
    expect(result).toBe(previous)
    expect(result.nodes).toBe(previous.nodes)
    expect(result.sessions).toBe(previous.sessions)
    expect(result.nodes[0]).toBe(previous.nodes[0])
  })

  it('replaces only the changed node and preserves the rest of the forest', () => {
    const previous = snapshot(1)
    const next = JSON.parse(JSON.stringify({ ...snapshot(2), revision: 2 })) as ForestState
    next.nodes[1].result = 'updated result'
    next.nodes[1].updatedAt = '2026-12-21T00:00:00.000Z'

    const result = reconcileForestState(previous, next)
    expect(result).not.toBe(previous)
    expect(result.revision).toBe(2)
    expect(result.nodes).not.toBe(previous.nodes)
    expect(result.nodes[0]).toBe(previous.nodes[0])
    expect(result.nodes[1]).not.toBe(previous.nodes[1])
    expect(result.nodes[1].result).toBe('updated result')
    expect(result.nodes[2]).toBe(previous.nodes[2])
    expect(result.sessions).toBe(previous.sessions)
    expect(result.runtime).toBe(previous.runtime)
  })

  it('reconciles session updates and runtime approvals independently', () => {
    const previous = snapshot(1)
    const next = JSON.parse(JSON.stringify(snapshot(2))) as ForestState
    next.sessions[1].title = 'Renamed'
    next.runtime.pendingApprovals = [
      {
        id: 'approval-1',
        sessionId: 'session-a',
        toolName: 'bash',
        reason: 'test',
        createdAt: '2026-12-21T00:00:00.000Z',
      },
    ]

    const result = reconcileForestState(previous, next)
    expect(result.nodes).toBe(previous.nodes)
    expect(result.sessions).not.toBe(previous.sessions)
    expect(result.sessions[0]).toBe(previous.sessions[0])
    expect(result.sessions[1]).not.toBe(previous.sessions[1])
    expect(result.sessions[1].title).toBe('Renamed')
    expect(result.runtime).not.toBe(previous.runtime)
    expect(result.runtime.pendingApprovals).toHaveLength(1)
  })

  it('detects changes inside nested activity and todo arrays', () => {
    const previous = snapshot(1)
    const next = JSON.parse(JSON.stringify(snapshot(2))) as ForestState
    next.nodes[2].todos[0].status = 'in_progress'

    const result = reconcileForestState(previous, next)
    expect(result.nodes[0]).toBe(previous.nodes[0])
    expect(result.nodes[1]).toBe(previous.nodes[1])
    expect(result.nodes[2]).not.toBe(previous.nodes[2])
    expect(result.nodes[2].todos[0].status).toBe('in_progress')
  })

  it('drops removed nodes while still reusing surviving ones', () => {
    const previous = snapshot(1)
    const next = JSON.parse(JSON.stringify(snapshot(2))) as ForestState
    next.nodes = next.nodes.filter((item) => item.id !== 'a2')

    const result = reconcileForestState(previous, next)
    expect(result.nodes.map((item) => item.id)).toEqual(['a1', 'b1'])
    expect(result.nodes[0]).toBe(previous.nodes[0])
    expect(result.nodes[1]).toBe(previous.nodes[2])
  })
})
