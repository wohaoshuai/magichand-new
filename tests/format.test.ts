import { describe, expect, it } from 'vitest'
import type { TaskNode } from '../shared/types'
import {
  cardTitle,
  countTasks,
  latestTask,
  statusDotClass,
  summarizeTreeStatus,
  taskPreview,
} from '../src/lib/format'

let sequence = 0

function task(overrides: Partial<TaskNode> = {}): TaskNode {
  sequence += 1
  const now = new Date(2026, 0, 1, 0, 0, sequence).toISOString()
  return {
    id: `task_${sequence}`,
    sessionId: 'session_1',
    parentId: null,
    title: 'Task title',
    prompt: 'A prompt',
    status: 'done',
    result: '',
    error: null,
    createdAt: now,
    updatedAt: now,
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

describe('task previews', () => {
  it('shows live activity and todo progress while working', () => {
    const node = task({
      status: 'running',
      activity: [
        {
          id: 'a1',
          kind: 'tool',
          name: 'bash',
          detail: 'npm test',
          at: '2026-01-01T00:00:00.000Z',
        },
      ],
      todos: [
        { content: 'one', status: 'completed' },
        { content: 'two', status: 'in_progress' },
        { content: 'three', status: 'pending' },
        { content: 'four', status: 'pending' },
      ],
    })
    expect(taskPreview(node)).toEqual({
      label: 'LIVE',
      text: 'Running tests',
      tone: 'live',
    })
  })

  it('falls back to a working message before activity exists', () => {
    expect(taskPreview(task({ status: 'running' }))).toEqual({
      label: 'LIVE',
      text: 'DSH is working…',
      tone: 'live',
    })
  })

  it('uses the shared status dot tones', () => {
    expect(statusDotClass('running')).toBe('is-live')
    expect(statusDotClass('queued')).toBe('is-warn')
    expect(statusDotClass('error')).toBe('is-error')
    expect(statusDotClass('done')).toBe('is-done')
    expect(statusDotClass('cancelled')).toBe('')
  })

  it('surfaces queued, done, failed and stopped states', () => {
    expect(taskPreview(task({ status: 'queued' })).tone).toBe('queued')
    expect(taskPreview(task({ status: 'done', result: 'MAGICHAND_OK' }))).toEqual({
      label: 'OUTCOME',
      text: 'MAGICHAND_OK',
      tone: 'result',
    })
    expect(taskPreview(task({ status: 'done' })).text).toBe('Done with no text result.')
    expect(taskPreview(task({ status: 'error', error: 'boom' }))).toEqual({
      label: 'ERROR',
      text: 'boom',
      tone: 'error',
    })
    expect(taskPreview(task({ status: 'cancelled' }))).toEqual({
      label: 'STOPPED',
      text: 'Stopped before completion.',
      tone: 'stopped',
    })
  })
})

describe('forest counts and ordering', () => {
  it('counts every status, including the total', () => {
    const nodes = [
      task({ status: 'running' }),
      task({ status: 'running' }),
      task({ status: 'queued' }),
      task({ status: 'done' }),
      task({ status: 'error' }),
      task({ status: 'cancelled' }),
    ]
    expect(countTasks(nodes)).toEqual({
      total: 6,
      running: 2,
      queued: 1,
      done: 1,
      error: 1,
      cancelled: 1,
    })
  })

  it('summarizes a tree by running count even when the newest node is done', () => {
    const nodes = [
      task({ status: 'running', createdAt: '2026-01-01T00:00:00.000Z' }),
      task({ status: 'running', createdAt: '2026-01-01T00:00:05.000Z' }),
      task({ status: 'running', createdAt: '2026-01-01T00:00:10.000Z' }),
      task({ status: 'done', createdAt: '2026-01-01T00:00:20.000Z' }),
    ]
    expect(summarizeTreeStatus(nodes)).toEqual({
      status: 'running',
      label: '3 working',
      running: 3,
      queued: 0,
    })
  })

  it('reports queued work before falling back to the latest node status', () => {
    const queued = summarizeTreeStatus([
      task({ status: 'queued', createdAt: '2026-01-01T00:00:00.000Z' }),
      task({ status: 'done', createdAt: '2026-01-01T00:00:10.000Z' }),
    ])
    expect(queued).toMatchObject({ status: 'queued', label: '1 queued', queued: 1 })
    const idle = summarizeTreeStatus([
      task({ status: 'error', createdAt: '2026-01-01T00:00:00.000Z' }),
      task({ status: 'done', createdAt: '2026-01-01T00:00:10.000Z' }),
    ])
    expect(idle).toMatchObject({ status: 'done', label: 'Done', running: 0, queued: 0 })
    expect(summarizeTreeStatus([])).toEqual({
      status: null,
      label: '',
      running: 0,
      queued: 0,
    })
  })

  it('finds the latest task by creation time and ignores result nodes', () => {
    const older = task({ createdAt: '2026-01-01T00:00:00.000Z' })
    const newer = task({ createdAt: '2026-01-01T00:00:10.000Z' })
    const result = task({
      createdAt: '2026-01-01T00:00:20.000Z',
      kind: 'artifact',
    })
    expect(latestTask([newer, older])?.id).toBe(newer.id)
    expect(latestTask([newer, older, result])?.id).toBe(newer.id)
    expect(latestTask([])).toBeUndefined()
  })

  it('labels free thoughts as local map nodes', () => {
    expect(taskPreview(task({ kind: 'thought', prompt: 'An idea' }))).toEqual({
      label: 'THOUGHT',
      text: 'Free map node · no agent reply',
      tone: 'result',
    })
  })

  it('prefers the model outcome over the raw result', () => {
    expect(
      taskPreview(task({ status: 'done', result: 'long raw result', outcome: 'Short outcome' })),
    ).toMatchObject({ text: 'Short outcome', label: 'OUTCOME' })
  })

  it('reuses preview and title work for the same immutable node snapshot', () => {
    const node = task({ status: 'done', result: 'Final result.' })
    expect(taskPreview(node)).toBe(taskPreview(node))
    const updated = task({ ...node, result: 'New result.' })
    expect(taskPreview(updated)).not.toBe(taskPreview(node))
    expect(taskPreview(updated).text).toBe('New result.')
  })
})

describe('card titles', () => {
  it('keeps the same full human prompt-derived title on done cards as on working cards', () => {
    const prompt = 'node的title prompt被莫名cutoff了，不需要cut'
    const working = task({
      status: 'running',
      title: 'node的title prompt被莫名cutoff了',
      prompt,
      summary: undefined,
    })
    const done = task({
      status: 'done',
      title: 'node的title prompt被莫名cutoff了',
      prompt,
      summary: '修复节点标题被截断的问题',
    })
    expect(cardTitle(working)).toBe(prompt)
    expect(cardTitle(done)).toBe(prompt)
  })

  it('expands legacy clipped prompt titles without touching the stored title', () => {
    const node = task({
      status: 'done',
      title: '增加一个only show active and new toggle…',
      prompt: '增加一个only show active and new toggle 相当于一个filter的新flow',
    })
    expect(cardTitle(node)).toBe('增加一个only show active and new toggle 相当于一个filter的新flow')
  })

  it('still prefers the agent summary while a task is running', () => {
    const node = task({ status: 'running', title: 'Prompt title', prompt: 'Prompt title', summary: 'Agent intent' })
    expect(cardTitle(node)).toBe('Agent intent')
  })

  it('falls back to the summary when a finished card has no prompt or title', () => {
    const node = task({ status: 'done', title: '', prompt: '', summary: '模型总结' })
    expect(cardTitle(node)).toBe('模型总结')
  })

  it('returns a stable title for the same node and updates for a new snapshot', () => {
    const node = task({ status: 'done', prompt: 'Original prompt' })
    expect(cardTitle(node)).toBe(cardTitle(node))
    expect(cardTitle({ ...node, prompt: 'Revised prompt' })).toBe('Revised prompt')
  })
})
