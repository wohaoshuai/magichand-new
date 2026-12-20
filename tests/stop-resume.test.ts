import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeInfo, SessionRecord, TaskNode } from '../shared/types'
import { DemoRuntime } from '../server/demo-runtime'
import { ForestStore, HttpError } from '../server/store'
import { buildNodePrompt } from '../server/tree-context'
import { canResumeTask, canStopTask, isStoppedNode } from '../src/lib/node-edit'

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

let directory: string
const stores: ForestStore[] = []

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'magichand-stop-resume-'))
})

afterEach(() => {
  vi.useRealTimers()
  for (const forest of stores.splice(0)) {
    try {
      forest.persist()
    } catch {
      // The test may already have removed the directory.
    }
  }
  fs.rmSync(directory, { recursive: true, force: true })
})

function store(): ForestStore {
  const forest = new ForestStore(path.join(directory, 'state.json'), runtime)
  stores.push(forest)
  return forest
}

function node(overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id: 'task_1',
    sessionId: 'session_1',
    parentId: null,
    title: 'Task',
    prompt: 'Do the thing',
    status: 'running',
    result: '',
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:00.000Z',
    completedAt: null,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
    ...overrides,
  }
}

function expectStatus(fn: () => unknown, status: number, pattern: RegExp): void {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(HttpError)
    expect((error as HttpError).status).toBe(status)
    expect((error as HttpError).message).toMatch(pattern)
    return
  }
  throw new Error(`Expected HttpError ${status}`)
}

describe('stop and resume helpers', () => {
  it('offers Stop only for queued or running task and note nodes', () => {
    expect(canStopTask(node({ status: 'running' }))).toBe(true)
    expect(canStopTask(node({ status: 'queued', kind: 'note' }))).toBe(true)
    expect(canStopTask(node({ status: 'done' }))).toBe(false)
    expect(canStopTask(node({ status: 'error' }))).toBe(false)
    expect(canStopTask(node({ status: 'cancelled' }))).toBe(false)
    expect(canStopTask(node({ status: 'running', kind: 'thought' }))).toBe(false)
    expect(canStopTask(node({ status: 'running', kind: 'artifact' }))).toBe(false)
  })

  it('offers Resume only for tasks the user stopped', () => {
    expect(canResumeTask(node({ status: 'cancelled', finishReason: 'stopped' }))).toBe(true)
    expect(canResumeTask(node({ status: 'cancelled', kind: 'note', finishReason: 'stopped' }))).toBe(true)
    expect(canResumeTask(node({ status: 'cancelled', finishReason: 'interrupted' }))).toBe(false)
    expect(canResumeTask(node({ status: 'error' }))).toBe(false)
    expect(canResumeTask(node({ status: 'cancelled', finishReason: 'stopped', kind: 'thought' }))).toBe(false)
    expect(canResumeTask(node({ status: 'cancelled', finishReason: 'stopped', kind: 'artifact' }))).toBe(false)
    expect(isStoppedNode(node({ status: 'cancelled', finishReason: 'stopped' }))).toBe(true)
    expect(isStoppedNode(node({ status: 'cancelled', finishReason: 'interrupted' }))).toBe(false)
  })
})

describe('stopping and resuming tasks in the store', () => {
  it('stops a queued task before it starts and resumes it into the queue cleanly', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Later task', mode: 'new' })
    const stopped = forest.stopNode(root.node.id)
    expect(stopped.node).toMatchObject({
      status: 'cancelled',
      finishReason: 'stopped',
      error: null,
      startedAt: null,
      durationMs: null,
      resumeRequested: undefined,
    })
    expect(stopped.node.completedAt).not.toBeNull()

    const resumed = forest.resumeNode(root.node.id)
    expect(resumed.node).toMatchObject({
      id: root.node.id,
      status: 'queued',
      finishReason: null,
      error: null,
      completedAt: null,
      startedAt: null,
      durationMs: null,
      needsReevaluation: false,
    })
    expect(resumed.node.resumeRequested).toBeUndefined()
    expect(resumed.node.resumeReason).toBeUndefined()
    expect(forest.state.nodes).toHaveLength(1)
  })

  it('keeps partial progress and the execution session when stopping a running task', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Long running task', mode: 'new' })
    forest.updateNode(root.node.id, {
      status: 'running',
      startedAt: '2026-01-01T00:00:00.000Z',
      result: 'Halfway result',
      summary: 'Halfway summary',
      outcome: 'Halfway outcome',
      execDshSessionId: 'dsh-fork-1',
      forked: true,
      todos: [{ content: 'Finish step two', status: 'in_progress' }],
      activity: [{ id: 'a1', kind: 'tool', name: 'bash', detail: 'npm test', at: '2026-01-01T00:00:10.000Z' }],
    })

    const stopped = forest.stopNode(root.node.id)
    expect(stopped.node).toMatchObject({
      status: 'cancelled',
      finishReason: 'stopped',
      error: null,
      result: 'Halfway result',
      summary: 'Halfway summary',
      outcome: 'Halfway outcome',
      execDshSessionId: 'dsh-fork-1',
      forked: true,
      resumeRequested: undefined,
    })
    expect(stopped.node.todos).toHaveLength(1)
    expect(stopped.node.activity).toHaveLength(1)
    expect(stopped.node.durationMs).not.toBeNull()
    expect(stopped.node.completedAt).not.toBeNull()

    const resumed = forest.resumeNode(root.node.id)
    expect(resumed.node).toMatchObject({
      id: root.node.id,
      status: 'queued',
      resumeRequested: true,
      resumeReason: 'stopped',
      error: null,
      finishReason: null,
      completedAt: null,
      startedAt: null,
      durationMs: null,
      result: 'Halfway result',
      summary: 'Halfway summary',
      outcome: 'Halfway outcome',
      execDshSessionId: 'dsh-fork-1',
      forked: true,
    })
    expect(resumed.node.todos).toHaveLength(1)
    expect(resumed.node.activity).toHaveLength(1)
    expect(forest.state.nodes).toHaveLength(1)
  })

  it('delegates interrupted nodes to the existing continuation path', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Interrupted task', mode: 'new' })
    forest.updateNode(root.node.id, {
      status: 'cancelled',
      finishReason: 'interrupted',
      error: 'Interrupted when the local server stopped before this task finished.',
      result: 'Saved partial result',
      execDshSessionId: 'dsh-fork-1',
      forked: true,
    })
    const resumed = forest.resumeNode(root.node.id)
    expect(resumed.node).toMatchObject({
      status: 'queued',
      resumeRequested: true,
      resumeReason: 'restart',
      finishReason: null,
      error: null,
      result: 'Saved partial result',
    })
  })

  it('rejects stopping or resuming nodes that are not in a valid state', () => {
    const forest = store()
    const root = forest.createTask({ prompt: 'Original ask', mode: 'new' })
    forest.updateNode(root.node.id, { status: 'done', result: 'ok' })
    expectStatus(() => forest.stopNode(root.node.id), 409, /queued or running/)
    expectStatus(() => forest.resumeNode(root.node.id), 409, /stopped or interrupted/)

    const thought = forest.createThought({
      sessionId: root.session.id,
      parentId: root.node.id,
      content: 'An idea',
    })
    expectStatus(() => forest.stopNode(thought.node.id), 409, /thought/)
    expectStatus(() => forest.resumeNode(thought.node.id), 409, /thought/)

    const [table] = forest.addArtifacts(root.node.id, [
      { kind: 'table', title: 'Facts', columns: ['A'], rows: [['1']] },
    ])
    expectStatus(() => forest.stopNode(table.id), 409, /table/)
    expectStatus(() => forest.resumeNode(table.id), 409, /table/)
    expectStatus(() => forest.stopNode('missing'), 404, /Node not found/)
    expectStatus(() => forest.resumeNode('missing'), 404, /Node not found/)

    forest.updateNode(root.node.id, { status: 'cancelled', finishReason: 'stopped' })
    forest.archiveSession(root.session.id)
    expectStatus(() => forest.resumeNode(root.node.id), 409, /archived/)
  })
})

describe('continuation prompt after a user stop', () => {
  it('explains that the user stopped and resumed the task without claiming a server restart', () => {
    const session: SessionRecord = {
      id: 'session_1',
      dshSessionId: 'dsh-main',
      title: 'Stopped tree',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    const stopped = node({
      status: 'queued',
      resumeRequested: true,
      resumeReason: 'stopped',
      result: 'Partial output',
      activity: [{ id: 'a1', kind: 'tool', name: 'bash', detail: 'npm test', at: '2026-01-01T00:00:10.000Z' }],
      todos: [{ content: 'Remaining step', status: 'in_progress' }],
    })
    const prompt = buildNodePrompt(stopped, session, [stopped], {
      resume: true,
      reusedSession: false,
    })
    expect(prompt).toContain('The user stopped this task and has now resumed it.')
    expect(prompt).toContain('Preserved partial output from before the stop:')
    expect(prompt).toContain('Recent activity before the stop:')
    expect(prompt).toContain('Todo state before the stop:')
    expect(prompt).not.toContain('server restarted')
  })
})

describe('demo runtime stop and resume', () => {
  it('cancels pending timers on Stop and runs a fresh continuation on Resume', () => {
    vi.useFakeTimers()
    const forest = store()
    const root = forest.createTask({ prompt: 'Long demo task', mode: 'new' })
    const demo = new DemoRuntime(forest)

    demo.run(root.node, false, null)
    expect(forest.nodeById(root.node.id)?.status).toBe('running')
    vi.advanceTimersByTime(900)
    const beforeStop = forest.nodeById(root.node.id)
    expect(beforeStop?.activity.length).toBeGreaterThan(1)

    forest.stopNode(root.node.id)
    demo.stop(root.node.id)
    expect(forest.nodeById(root.node.id)).toMatchObject({
      status: 'cancelled',
      finishReason: 'stopped',
    })
    const activityAfterStop = forest.nodeById(root.node.id)?.activity.length

    // Late timers from the stopped run must not complete or mutate the node.
    vi.advanceTimersByTime(5_000)
    expect(forest.nodeById(root.node.id)).toMatchObject({
      status: 'cancelled',
      finishReason: 'stopped',
    })
    expect(forest.nodeById(root.node.id)?.activity.length).toBe(activityAfterStop)

    const resumed = forest.resumeNode(root.node.id)
    expect(resumed.node).toMatchObject({
      status: 'queued',
      resumeRequested: true,
      resumeReason: 'stopped',
    })
    demo.run(resumed.node, false, null)
    expect(forest.nodeById(root.node.id)?.status).toBe('running')
    vi.advanceTimersByTime(3_000)
    expect(forest.nodeById(root.node.id)).toMatchObject({
      status: 'done',
      finishReason: 'completed',
    })
    expect(forest.nodeById(root.node.id)?.resumeRequested).toBeUndefined()
    demo.dispose()
  })
})
