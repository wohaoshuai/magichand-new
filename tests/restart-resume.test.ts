import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RuntimeInfo, SessionRecord, TaskNode } from '../shared/types'
import { ForestStore, HttpError } from '../server/store'
import { planExecution } from '../server/dispatch-plan'
import { buildNodePrompt } from '../server/tree-context'
import { taskPreview } from '../src/lib/format'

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

const now = '2026-01-01T00:00:00.000Z'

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

const session: SessionRecord = {
  id: 'sess_1',
  dshSessionId: 'session-main',
  title: 'Restart project',
  createdAt: now,
  updatedAt: now,
}

let directory: string
const stores: ForestStore[] = []

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'magichand-resume-'))
})

afterEach(() => {
  for (const forest of stores.splice(0)) {
    try {
      forest.persist()
    } catch {
      // The temp directory may already be gone.
    }
  }
  fs.rmSync(directory, { recursive: true, force: true })
})

function store(): ForestStore {
  const forest = new ForestStore(path.join(directory, 'state.json'), runtime)
  stores.push(forest)
  return forest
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

describe('restart-safe task continuation', () => {
  it('keeps running tasks as queued continuations across a graceful shutdown', () => {
    const forest = store()
    const { node: task, session: tree } = forest.createTask({ prompt: 'Long task', mode: 'new' })
    forest.updateNode(task.id, {
      status: 'running',
      startedAt: now,
      result: 'Halfway there',
      todos: [{ content: 'Finish step two', status: 'in_progress' }],
      activity: [{ id: 'a1', kind: 'tool', name: 'bash', detail: 'npm test', at: now }],
      execDshSessionId: 'session-fork-1',
      forked: true,
    })
    const queued = forest.createTask({
      prompt: 'Queued follow-up',
      mode: 'inherit',
      sessionId: tree.id,
    })

    forest.markInterrupted()
    forest.persist()

    const reloaded = new ForestStore(path.join(directory, 'state.json'), runtime)
    stores.push(reloaded)
    const continued = reloaded.nodeById(task.id)
    expect(continued).toMatchObject({
      status: 'queued',
      resumeRequested: true,
      error: null,
      finishReason: null,
      startedAt: null,
      result: 'Halfway there',
      execDshSessionId: 'session-fork-1',
      forked: true,
    })
    expect(continued?.activity).toHaveLength(1)
    expect(continued?.todos).toHaveLength(1)
    expect(reloaded.nodeById(queued.node.id)).toMatchObject({
      status: 'queued',
      error: null,
      finishReason: null,
    })
    expect(reloaded.nodeById(queued.node.id)?.resumeRequested).toBeUndefined()
  })

  it('keeps interrupted work in archived trees queued and paused until restore', () => {
    const forest = store()
    const { node: task, session: tree } = forest.createTask({ prompt: 'Archived task', mode: 'new' })
    forest.updateNode(task.id, {
      status: 'running',
      startedAt: now,
      execDshSessionId: 'session-fork-1',
      forked: true,
    })
    forest.archiveSession(tree.id)
    forest.markInterrupted()
    forest.persist()

    const reloaded = new ForestStore(path.join(directory, 'state.json'), runtime)
    stores.push(reloaded)
    expect(reloaded.nodeById(task.id)).toMatchObject({
      status: 'queued',
      resumeRequested: true,
    })
    reloaded.restoreSession(tree.id)
    expect(reloaded.nodeById(task.id)).toMatchObject({
      status: 'queued',
      resumeRequested: true,
    })
  })

  it('lets a person continue an interrupted node without wiping its progress', () => {
    const forest = store()
    const { node: task } = forest.createTask({ prompt: 'Interrupted task', mode: 'new' })
    forest.updateNode(task.id, {
      status: 'cancelled',
      finishReason: 'interrupted',
      error: 'Interrupted when the local server stopped before this task finished.',
      result: 'Saved partial result',
      summary: 'Saved summary',
      outcome: 'Saved outcome',
      startedAt: now,
      completedAt: now,
      durationMs: 5000,
      dshMessageId: 'old-message',
      todos: [{ content: 'Remaining step', status: 'in_progress' }],
      activity: [{ id: 'a1', kind: 'tool', name: 'bash', detail: 'ls', at: now }],
      execDshSessionId: 'session-fork-1',
      forked: true,
      resumeRequested: undefined,
    })

    const continued = forest.continueInterruptedNode(task.id)
    expect(continued.node).toMatchObject({
      status: 'queued',
      resumeRequested: true,
      error: null,
      finishReason: null,
      startedAt: null,
      completedAt: null,
      durationMs: null,
      dshMessageId: null,
      result: 'Saved partial result',
      summary: 'Saved summary',
      outcome: 'Saved outcome',
      execDshSessionId: 'session-fork-1',
      forked: true,
    })
    expect(continued.node.todos).toHaveLength(1)
    expect(continued.node.activity).toHaveLength(1)

    expectStatus(
      () => forest.continueInterruptedNode(task.id),
      409,
      /Only interrupted nodes/,
    )
    const fresh = forest.createTask({ prompt: 'Fresh', mode: 'new' })
    expectStatus(() => forest.continueInterruptedNode(fresh.node.id), 409, /Only interrupted/)
    forest.archiveSession(continued.session.id)
    forest.updateNode(task.id, { status: 'cancelled', finishReason: 'interrupted' })
    expectStatus(
      () => forest.continueInterruptedNode(task.id),
      409,
      /archived/,
    )
  })

  it('prefers the node’s own DSH session when continuing, and falls back when unavailable', () => {
    const resumed = node('resumed', {
      status: 'queued',
      resumeRequested: true,
      execDshSessionId: 'session-fork-1',
      forked: true,
      parentId: 'root',
    })
    const root = node('root', { status: 'done', execDshSessionId: 'session-main' })
    const base = {
      node: resumed,
      session,
      sessionNodes: [root, resumed],
      busyDshSessionIds: new Set<string>(),
      newSessionId: () => 'session-fallback',
    }

    expect(
      planExecution({ ...base, unavailableDshSessionIds: new Set() }),
    ).toMatchObject({ dshSessionId: 'session-fork-1', forked: true })

    expect(
      planExecution({ ...base, unavailableDshSessionIds: new Set(['session-fork-1']) }),
    ).toMatchObject({ dshSessionId: 'session-fallback', forked: true })

    // Fresh nodes keep inheriting from their parent rather than reusing an old
    // execution session left on the node from a previous evaluation.
    const fresh = node('fresh', {
      status: 'queued',
      parentId: 'root',
      execDshSessionId: 'session-old',
    })
    expect(
      planExecution({
        ...base,
        node: fresh,
        sessionNodes: [root, fresh],
        unavailableDshSessionIds: new Set(),
      }),
    ).toMatchObject({ dshSessionId: 'session-main', forked: false })
  })

  it('builds a continuation prompt with preserved progress and tree context', () => {
    const root = node('root', { prompt: 'Build the thing' })
    const running = node('resumed', {
      kind: 'task',
      parentId: 'root',
      status: 'queued',
      prompt: 'Finish the parser',
      resumeRequested: true,
      result: 'Parser skeleton is in src/parser.ts',
      todos: [{ content: 'Add edge case tests', status: 'in_progress' }],
      activity: [
        { id: 'a1', kind: 'tool', name: 'bash', detail: 'npm test', at: now },
      ],
      execDshSessionId: 'session-fork-1',
      forked: true,
    })

    const reused = buildNodePrompt(running, session, [root, running], {
      forked: true,
      resume: true,
      reusedSession: true,
      activeNodes: [],
    })
    expect(reused).toContain('[Magic Hand project map — continuation after restart · parallel session]')
    expect(reused).toContain('Its DSH session was resumed')
    expect(reused).toContain('Preserved partial output from the interrupted run:')
    expect(reused).toContain('Parser skeleton is in src/parser.ts')
    expect(reused).toContain('Recent activity before the interruption:')
    expect(reused).toContain('- bash: npm test')
    expect(reused).toContain('Todo state before the interruption:')
    expect(reused).toContain('[in_progress] Add edge case tests')
    expect(reused).toContain('Tree: "Restart project"')
    expect(reused).toContain('--- USER TASK ---')
    expect(reused).toContain('Finish the parser')

    const fallback = buildNodePrompt(running, session, [root, running], {
      forked: true,
      resume: true,
      reusedSession: false,
      activeNodes: [node('other', { status: 'running', parentId: 'root', prompt: 'Other work' })],
    })
    expect(fallback).toContain('could not be reused')
    expect(fallback).toContain('Active tasks in this project right now')
    expect(fallback).toContain('Other work')
  })

  it('marks queued continuations clearly in card previews', () => {
    const resumed = node('resumed', { status: 'queued', resumeRequested: true })
    expect(taskPreview(resumed)).toMatchObject({
      label: 'RESUME',
      tone: 'queued',
    })
    expect(taskPreview(resumed).text).toMatch(/Continuing after restart/)
  })
})
