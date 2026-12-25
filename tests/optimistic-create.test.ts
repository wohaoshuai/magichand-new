import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ForestState, RuntimeInfo, SessionRecord, TaskNode } from '../shared/types'
import { ForestStore } from '../server/store'
import {
  applyOptimisticTask,
  confirmOptimisticTask,
  prepareOptimisticTask,
  rollbackOptimisticTask,
} from '../src/lib/optimistic-create'
import { applyForestDelta } from '../src/lib/state-sync'

const runtime: RuntimeInfo = {
  mode: 'demo',
  status: 'ready',
  label: 'Test runtime',
  error: null,
  provider: 'test-provider',
  model: 'test-model',
  cwd: '/tmp',
  pendingApprovals: [],
}

function node(id: string, sessionId: string, overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id,
    sessionId,
    parentId: null,
    title: id,
    prompt: id,
    kind: 'task',
    author: 'human',
    status: 'done',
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

function snapshot(): ForestState {
  return {
    revision: 4,
    sessions: [session('sess_a'), session('sess_b')],
    nodes: [
      node('task_a1', 'sess_a'),
      node('task_b1', 'sess_b'),
      node('task_artifact', 'sess_a', { kind: 'artifact', parentId: 'task_a1' }),
    ],
    runtime,
  }
}

describe('optimistic task creation', () => {
  it('previews Queue under the pending task even with a newer completed sibling', () => {
    const state = snapshot()
    state.nodes[0].status = 'running'
    state.nodes.push(node('done', 'sess_a'), node('other', 'sess_b', { status: 'queued' }))
    const prepared = prepareOptimisticTask(state, { mode: 'queue', sessionId: 'sess_a', prompt: 'next' })
    expect(prepared?.node).toMatchObject({ parentId: 'task_a1', queueAfterId: 'task_a1' })
  })

  it('builds a stable client id and attaches under the latest non-artifact node', () => {
    const prepared = prepareOptimisticTask(snapshot(), {
      prompt: '  Fix submit   lag  ',
      mode: 'inherit',
      sessionId: 'sess_a',
    })
    expect(prepared).not.toBeNull()
    expect(prepared!.node.optimistic).toBe(true)
    expect(prepared!.node.status).toBe('queued')
    expect(prepared!.node.parentId).toBe('task_a1')
    expect(prepared!.node.prompt).toBe('Fix submit   lag')
    expect(prepared!.node.id).toMatch(/^task_[A-Za-z0-9-]+$/)
    expect(prepared!.request.nodeId).toBe(prepared!.node.id)
    expect(prepared!.newSession).toBe(false)
  })

  it('creates a provisional new tree and rolls it back on error', () => {
    const previous = snapshot()
    const prepared = prepareOptimisticTask(previous, {
      prompt: 'New tree task',
      mode: 'new',
    })!
    expect(prepared.newSession).toBe(true)
    expect(prepared.session.id).toMatch(/^sess_/)
    expect(prepared.request.clientSessionId).toBe(prepared.session.id)
    const optimistic = applyOptimisticTask(previous, prepared)
    expect(optimistic.sessions.at(-1)?.id).toBe(prepared.session.id)
    expect(optimistic.nodes.at(-1)?.id).toBe(prepared.node.id)
    expect(optimistic.revision).toBe(previous.revision)
    const rolledBack = rollbackOptimisticTask(
      optimistic,
      prepared.node.id,
      prepared.session.id,
    )
    expect(rolledBack.nodes).toEqual(previous.nodes)
    expect(rolledBack.sessions).toEqual(previous.sessions)
  })

  it('confirms the optimistic node in place without touching other nodes', () => {
    const previous = snapshot()
    const prepared = prepareOptimisticTask(previous, {
      prompt: 'Confirm me',
      mode: 'inherit',
      sessionId: 'sess_a',
    })!
    const optimistic = applyOptimisticTask(previous, prepared)
    const confirmedNode = { ...prepared.node, optimistic: undefined, status: 'running' as const }
    const confirmedSession = { ...prepared.session }
    const confirmed = confirmOptimisticTask(optimistic, confirmedSession, confirmedNode, 5)
    expect(confirmed.nodes.at(-1)?.status).toBe('running')
    expect(confirmed.nodes.at(-1)?.optimistic).toBeUndefined()
    expect(confirmed.nodes[0]).toBe(previous.nodes[0])
    expect(confirmed.revision).toBe(5)
  })

  it('does not roll back a node that the server already confirmed', () => {
    const previous = snapshot()
    const prepared = prepareOptimisticTask(previous, {
      prompt: 'Already confirmed',
      mode: 'inherit',
      sessionId: 'sess_a',
    })!
    const confirmed = confirmOptimisticTask(
      applyOptimisticTask(previous, prepared),
      prepared.session,
      { ...prepared.node, optimistic: undefined },
      5,
    )
    expect(rollbackOptimisticTask(confirmed, prepared.node.id, null)).toBe(confirmed)
  })
})

describe('applyForestDelta', () => {
  it('merges changed nodes and removals while preserving untouched identities', () => {
    const previous = snapshot()
    const changed = node('task_a1', 'sess_a', { status: 'running' })
    const next = applyForestDelta(previous, {
      revision: 5,
      runtime,
      nodes: [changed],
      nodeOrder: ['task_b1', 'task_a1'],
      removedNodeIds: ['task_artifact'],
    })
    expect(next.nodes.map((item) => item.id)).toEqual(['task_b1', 'task_a1'])
    expect(next.nodes[0]).toBe(previous.nodes[1])
    expect(next.nodes[1]).toBe(changed)
    expect(next.sessions).toBe(previous.sessions)
    expect(next.runtime).toBe(previous.runtime)
    expect(next.revision).toBe(5)
  })

  it('replaces an optimistic node when the server confirms it and keeps pending ones', () => {
    const previous = snapshot()
    const prepared = prepareOptimisticTask(previous, {
      prompt: 'Pending',
      mode: 'inherit',
      sessionId: 'sess_a',
    })!
    const optimistic = applyOptimisticTask(previous, prepared)
    const confirmed = { ...prepared.node, optimistic: undefined, status: 'running' as const }
    const confirmedState = applyForestDelta(optimistic, {
      revision: 5,
      runtime,
      nodes: [confirmed],
      nodeOrder: [...previous.nodes.map((item) => item.id), prepared.node.id],
    })
    expect(confirmedState.nodes.at(-1)).toBe(confirmed)
    expect(confirmedState.nodes.at(-1)?.optimistic).toBeUndefined()
    // A delta from another tree that does not mention the pending optimistic node keeps it.
    const unrelated = applyForestDelta(optimistic, {
      revision: 5,
      runtime,
      nodeOrder: previous.nodes.map((item) => item.id),
    })
    expect(unrelated.nodes.at(-1)?.id).toBe(prepared.node.id)
  })
})

describe('server client-generated ids', () => {
  let directory: string
  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'magichand-optimistic-'))
  })
  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true })
  })

  it('uses the supplied node and new-tree ids and rejects duplicates', () => {
    const store = new ForestStore(path.join(directory, 'state.json'), runtime)
    const first = store.createTask({
      prompt: 'First',
      mode: 'new',
      nodeId: 'task_sharedid1',
      clientSessionId: 'sess_sharedid1',
    })
    expect(first.node.id).toBe('task_sharedid1')
    expect(first.session.id).toBe('sess_sharedid1')
    expect(() =>
      store.createTask({ prompt: 'Again', mode: 'new', nodeId: 'task_sharedid1' }),
    ).toThrow(/Node id already exists/)
    expect(() =>
      store.createTask({
        prompt: 'Duplicate tree',
        mode: 'new',
        clientSessionId: 'sess_sharedid1',
      }),
    ).toThrow(/Tree id already exists/)
    expect(() =>
      store.createTask({ prompt: 'Bad id', mode: 'new', nodeId: 'bad id' }),
    ).toThrow(/Invalid client node id/)
  })
})
