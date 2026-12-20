import { describe, expect, it } from 'vitest'
import type { TaskNode } from '../shared/types'
import { cardResult, resultLineLimits } from '../src/lib/card-detail'

function task(overrides: Partial<TaskNode> = {}): TaskNode {
  const now = '2026-01-01T00:00:00.000Z'
  return {
    id: 'task_1',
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

describe('card result details', () => {
  it('keeps done cards free of result detail so they show only the todo and timing', () => {
    expect(
      cardResult(
        task({
          summary: '分析问题并给出结论',
          prompt: '分析这个问题',
          outcome: '给出三点结论',
          result: '## 结论\n\n- 第一点\n- 第二点',
        }),
      ),
    ).toBeNull()
  })

  it('keeps stopped cards readable with the response summary as a fallback', () => {
    const result = cardResult(task({ status: 'cancelled', prompt: '一段需求', result: '**已停止**内容' }))
    expect(result).toMatchObject({
      label: 'STOPPED',
      tone: 'stopped',
      intent: 'Task title',
      summary: '已停止内容',
    })
  })

  it('uses error text for failed tasks', () => {
    expect(cardResult(task({ status: 'error', error: 'boom' }))).toMatchObject({
      label: 'ERROR',
      tone: 'error',
      intent: 'Task title',
      summary: 'boom',
    })
  })

  it('keeps running, queued, thought and artifact cards on their own presentation', () => {
    expect(cardResult(task({ status: 'running' }))).toBeNull()
    expect(cardResult(task({ status: 'queued' }))).toBeNull()
    expect(cardResult(task({ kind: 'thought' }))).toBeNull()
    expect(
      cardResult(
        task({
          kind: 'artifact',
          artifact: { kind: 'table', title: 'T', columns: ['a'], rows: [['1']] },
        }),
      ),
    ).toBeNull()
  })
})

describe('result card line budgets', () => {
  it('gives bigger layout slots more lines', () => {
    expect(resultLineLimits(100, 104)).toEqual({ intent: 2, result: 2 })
    expect(resultLineLimits(120, 120)).toEqual({ intent: 2, result: 3 })
    expect(resultLineLimits(152, 134)).toEqual({ intent: 2, result: 4 })
    expect(resultLineLimits(176, 152)).toEqual({ intent: 3, result: 4 })
  })

  it('trims a response line at raised text scales because fonts grow faster than plates', () => {
    expect(resultLineLimits(150, 132, 2)).toEqual({ intent: 2, result: 3 })
    expect(resultLineLimits(100, 104, 2)).toEqual({ intent: 2, result: 2 })
    expect(resultLineLimits(150, 132, 1)).toEqual({ intent: 2, result: 4 })
  })
})
