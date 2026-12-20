import { describe, expect, it } from 'vitest'
import type { TaskNode } from '../shared/types'
import { countTasks, latestTask, statusDotClass, taskPreview } from '../src/lib/format'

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
      text: 'bash · npm test',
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

  it('prefers the model outcome over the raw result', () => {
    expect(
      taskPreview(task({ status: 'done', result: 'long raw result', outcome: 'Short outcome' })),
    ).toMatchObject({ text: 'Short outcome', label: 'OUTCOME' })
  })
})
