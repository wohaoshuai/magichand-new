import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Response } from 'express'
import type { ForestState, RuntimeInfo, TaskNode } from '../shared/types'
import { SseBroadcaster, SseDeltaBroadcaster } from '../server/sse-broadcast'

class FakeResponse extends EventEmitter {
  chunks: string[] = []
  writable = true
  ended = false
  write(chunk: string): boolean {
    this.chunks.push(chunk)
    return this.writable
  }
  end(): void {
    this.ended = true
  }
}

function asResponse(fake: FakeResponse): Response {
  return fake as unknown as Response
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SseBroadcaster', () => {
  it('coalesces rapid state changes into one latest snapshot', () => {
    let version = 0
    const broadcaster = new SseBroadcaster(() => `data:${version}`, 100)
    const client = new FakeResponse()
    broadcaster.add(asResponse(client))
    expect(client.chunks).toEqual(['data:0'])

    version = 1
    broadcaster.schedule()
    version = 2
    broadcaster.schedule()
    version = 3
    broadcaster.schedule()
    expect(client.chunks).toHaveLength(1)

    vi.advanceTimersByTime(100)
    expect(client.chunks).toEqual(['data:0', 'data:3'])
  })

  it('pauses a backpressured client and only sends the latest state after drain', () => {
    let version = 0
    const broadcaster = new SseBroadcaster(() => `data:${version}`, 100)
    const client = new FakeResponse()
    client.writable = false
    broadcaster.add(asResponse(client))
    expect(client.chunks).toEqual(['data:0'])

    version = 1
    broadcaster.schedule()
    vi.advanceTimersByTime(100)
    version = 2
    broadcaster.schedule()
    vi.advanceTimersByTime(100)
    expect(client.chunks).toHaveLength(1)

    client.writable = true
    client.emit('drain')
    vi.advanceTimersByTime(100)
    expect(client.chunks).toEqual(['data:0', 'data:2'])
  })

  it('removes closed clients and ends remaining responses on closeAll', () => {
    let version = 0
    const broadcaster = new SseBroadcaster(() => `data:${version}`, 100)
    const first = new FakeResponse()
    const second = new FakeResponse()
    broadcaster.add(asResponse(first))
    broadcaster.add(asResponse(second))
    broadcaster.remove(asResponse(first))

    version = 1
    broadcaster.schedule()
    vi.advanceTimersByTime(100)
    expect(first.chunks).toEqual(['data:0'])
    expect(second.chunks).toEqual(['data:0', 'data:1'])

    broadcaster.closeAll()
    expect(second.ended).toBe(true)
    expect(broadcaster.size).toBe(0)
  })
})

describe('SseDeltaBroadcaster', () => {
  const runtime: RuntimeInfo = {
    mode: 'demo',
    status: 'ready',
    label: 'Demo',
    error: null,
    provider: 'p',
    model: 'm',
    cwd: '/tmp',
    pendingApprovals: [],
  }
  const makeNode = (id: string, status: TaskNode['status'] = 'done'): TaskNode => ({
    id,
    sessionId: 'sess_a',
    parentId: null,
    title: id,
    prompt: id,
    kind: 'task',
    author: 'human',
    status,
    result: '',
    error: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    startedAt: null,
    completedAt: null,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
  })

  it('sends a full initial state then small deltas for changed nodes only', () => {
    let state: ForestState = {
      revision: 1,
      sessions: [{ id: 'sess_a', dshSessionId: 'dsh', title: 'A', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z' }],
      nodes: [makeNode('task_a'), makeNode('task_b')],
      runtime,
    }
    const broadcaster = new SseDeltaBroadcaster(() => state, 100)
    const client = new FakeResponse()
    broadcaster.add(asResponse(client))
    expect(client.chunks[0]).toContain('event: state')
    expect(client.chunks[0]).toContain('task_b')

    state = {
      ...state,
      revision: 2,
      nodes: [state.nodes[0], makeNode('task_b', 'running')],
    }
    broadcaster.schedule()
    vi.advanceTimersByTime(100)
    expect(client.chunks).toHaveLength(2)
    const deltaChunk = client.chunks[1]
    expect(deltaChunk).toContain('event: delta')
    expect(deltaChunk).toContain('"id":"task_b"')
    expect(deltaChunk).not.toContain('"id":"task_a"')
    expect(deltaChunk).not.toContain('"event"')
    const delta = JSON.parse(deltaChunk.split('data: ')[1]) as {
      revision: number
      nodes?: TaskNode[]
    }
    expect(delta.revision).toBe(2)
    expect(delta.nodes?.map((node) => node.id)).toEqual(['task_b'])

    // An unchanged revision produces no redundant delta.
    broadcaster.schedule()
    vi.advanceTimersByTime(100)
    expect(client.chunks).toHaveLength(2)
  })

  it('includes removed ids and node order when nodes are deleted or reordered', () => {
    let state: ForestState = {
      revision: 1,
      sessions: [],
      nodes: [makeNode('task_a'), makeNode('task_b')],
      runtime,
    }
    const broadcaster = new SseDeltaBroadcaster(() => state, 100)
    const client = new FakeResponse()
    broadcaster.add(asResponse(client))
    state = { ...state, revision: 2, nodes: [state.nodes[1]] }
    broadcaster.schedule()
    vi.advanceTimersByTime(100)
    const delta = JSON.parse(client.chunks[1].split('data: ')[1]) as {
      nodeOrder?: string[]
      removedNodeIds?: string[]
    }
    expect(delta.nodeOrder).toEqual(['task_b'])
    expect(delta.removedNodeIds).toEqual(['task_a'])
  })
})
