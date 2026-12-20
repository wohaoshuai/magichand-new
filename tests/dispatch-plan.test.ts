import { describe, expect, it } from 'vitest'
import type { SessionRecord, TaskNode } from '../shared/types'
import { findPreferredDshSessionId, planExecution } from '../server/dispatch-plan'

const now = '2026-01-01T00:00:00.000Z'
const session: SessionRecord = {
  id: 'sess_1',
  dshSessionId: 'session-main',
  title: 'Project',
  createdAt: now,
  updatedAt: now,
}

function node(id: string, overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id,
    sessionId: 'sess_1',
    parentId: null,
    title: id,
    prompt: id,
    status: 'done',
    result: '',
    error: null,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    completedAt: now,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
    kind: 'task',
    ...overrides,
  }
}

describe('execution session planning', () => {
  it('uses the main DSH session when it is idle', () => {
    const root = node('root')
    const next = node('next', { parentId: 'root', status: 'queued' })
    const plan = planExecution({
      node: next,
      session,
      sessionNodes: [root, next],
      busyDshSessionIds: new Set(),
      unavailableDshSessionIds: new Set(),
    })
    expect(plan).toMatchObject({
      dshSessionId: 'session-main',
      forked: false,
      preferredDshSessionId: 'session-main',
    })
    expect(plan.activeNodes).toHaveLength(0)
  })

  it('forks a new inherited session when the main session is busy', () => {
    const running = node('running', { status: 'running' })
    const next = node('next', { parentId: 'running', status: 'queued' })
    const plan = planExecution({
      node: next,
      session,
      sessionNodes: [running, next],
      busyDshSessionIds: new Set(['session-main']),
      unavailableDshSessionIds: new Set(),
      newSessionId: () => 'session-fork-1',
    })
    expect(plan.dshSessionId).toBe('session-fork-1')
    expect(plan.forked).toBe(true)
    expect(plan.activeNodes.map((item) => item.id)).toEqual(['running'])
  })

  it('reuses a parent fork session when it is idle, and forks again when busy', () => {
    const running = node('running', { status: 'running' })
    const parentFork = node('forked', {
      status: 'done',
      execDshSessionId: 'session-fork-1',
      forked: true,
    })
    const next = node('next', { parentId: 'forked', status: 'queued' })
    const idle = planExecution({
      node: next,
      session,
      sessionNodes: [running, parentFork, next],
      busyDshSessionIds: new Set(['session-main']),
      unavailableDshSessionIds: new Set(),
      newSessionId: () => 'session-fork-2',
    })
    expect(idle.dshSessionId).toBe('session-fork-1')
    expect(idle.forked).toBe(true)

    const busy = planExecution({
      node: next,
      session,
      sessionNodes: [running, parentFork, next],
      busyDshSessionIds: new Set(['session-main', 'session-fork-1']),
      unavailableDshSessionIds: new Set(),
      newSessionId: () => 'session-fork-2',
    })
    expect(busy.dshSessionId).toBe('session-fork-2')
    expect(busy.forked).toBe(true)
  })

  it('finds the closest ancestor execution session through thoughts', () => {
    const root = node('root', { execDshSessionId: 'session-fork-1', forked: true })
    const thought = node('thought', { kind: 'thought', parentId: 'root', status: 'done' })
    const note = node('note', { kind: 'note', parentId: 'thought', status: 'queued' })
    const nodes = [root, thought, note]
    expect(findPreferredDshSessionId(note, session, new Map(nodes.map((n) => [n.id, n])))).toBe(
      'session-fork-1',
    )
  })

  it('forks instead of failing when the preferred session is unavailable', () => {
    const root = node('root')
    const next = node('next', { parentId: 'root', status: 'queued' })
    const plan = planExecution({
      node: next,
      session,
      sessionNodes: [root, next],
      busyDshSessionIds: new Set(),
      unavailableDshSessionIds: new Set(['session-main']),
      newSessionId: () => 'session-fork-3',
    })
    expect(plan.dshSessionId).toBe('session-fork-3')
    expect(plan.forked).toBe(true)
  })
})
