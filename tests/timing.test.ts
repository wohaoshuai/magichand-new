import { describe, expect, it } from 'vitest'
import type { TaskNode } from '../shared/types'
import {
  completedDurationMs,
  completionAgeMs,
  completionMs,
  completionTitle,
  formatClockTime,
  formatResponseAge,
  formatWorkingTime,
  latestResponseAgeMs,
  latestResponseMs,
  timingTitle,
  workingElapsedMs,
  workingStartedAt,
} from '../src/lib/timing'

function node(patch: Partial<TaskNode> = {}): TaskNode {
  return {
    id: 'task_1',
    sessionId: 'sess_1',
    parentId: null,
    title: 'Task',
    prompt: 'Do the work',
    status: 'running',
    result: '',
    error: null,
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:05.000Z',
    startedAt: '2026-01-01T10:00:02.000Z',
    completedAt: null,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
    ...patch,
  }
}

describe('working time and latest response', () => {
  it('computes elapsed working time only while a node is running', () => {
    const running = node()
    const started = Date.parse(running.startedAt as string)
    expect(workingStartedAt(running)).toBe(started)
    expect(workingElapsedMs(running, started + 134_000)).toBe(134_000)
    expect(workingElapsedMs(node({ status: 'done' }), started + 134_000)).toBeNull()
  })

  it('prefers the explicit last response marker, then activity, then run start', () => {
    const explicit = node({
      lastResponseAt: '2026-01-01T10:01:00.000Z',
      activity: [
        {
          id: 'a1',
          kind: 'tool',
          name: 'bash',
          at: '2026-01-01T10:00:30.000Z',
        },
      ],
    })
    expect(latestResponseMs(explicit)).toBe(Date.parse('2026-01-01T10:01:00.000Z'))
    expect(latestResponseAgeMs(explicit, Date.parse('2026-01-01T10:01:08.000Z'))).toBe(8_000)

    const fromActivity = node({
      activity: [
        { id: 'a1', kind: 'tool', name: 'bash', at: '2026-01-01T10:00:30.000Z' },
        { id: 'a2', kind: 'step', name: 'assistant/message', at: '2026-01-01T10:00:50.000Z' },
      ],
    })
    expect(latestResponseMs(fromActivity)).toBe(Date.parse('2026-01-01T10:00:50.000Z'))

    const fromStart = node({ updatedAt: '2026-01-01T10:00:02.000Z' })
    expect(latestResponseMs(fromStart)).toBe(Date.parse('2026-01-01T10:00:02.000Z'))
  })

  it('formats working time compactly and ticks seconds', () => {
    expect(formatWorkingTime(null)).toBe('—')
    expect(formatWorkingTime(0)).toBe('0s')
    expect(formatWorkingTime(7_400)).toBe('7s')
    expect(formatWorkingTime(134_000)).toBe('2m 14s')
    expect(formatWorkingTime(3_725_000)).toBe('1h 02m')
  })

  it('formats the age of the latest response', () => {
    expect(formatResponseAge(null)).toBe('—')
    expect(formatResponseAge(0)).toBe('just now')
    expect(formatResponseAge(2_999)).toBe('just now')
    expect(formatResponseAge(8_000)).toBe('8s ago')
    expect(formatResponseAge(125_000)).toBe('2m ago')
    expect(formatResponseAge(7_200_000)).toBe('2h ago')
  })

  it('derives completion time and duration for done cards', () => {
    const done = node({
      status: 'done',
      startedAt: '2026-01-01T10:00:02.000Z',
      completedAt: '2026-01-01T10:02:30.000Z',
      updatedAt: '2026-01-01T10:02:30.000Z',
      durationMs: 148_000,
    })
    const now = Date.parse('2026-01-01T10:05:30.000Z')
    expect(completionMs(done)).toBe(Date.parse('2026-01-01T10:02:30.000Z'))
    expect(completionAgeMs(done, now)).toBe(180_000)
    expect(completedDurationMs(done)).toBe(148_000)
    const title = completionTitle(done, now)
    expect(title).toContain('Completed 2026-01-01 10:02:30 (3m ago)')
    expect(title).toContain('Duration 2m 28s')
  })

  it('falls back to timestamps when duration is missing and to updatedAt without completedAt', () => {
    const legacy = node({
      status: 'done',
      startedAt: '2026-01-01T10:00:00.000Z',
      completedAt: null,
      updatedAt: '2026-01-01T10:01:05.000Z',
      durationMs: null,
    })
    expect(completionMs(legacy)).toBe(Date.parse('2026-01-01T10:01:05.000Z'))
    expect(completedDurationMs(legacy)).toBe(65_000)
    expect(completedDurationMs(node({ status: 'done', startedAt: null, completedAt: null, durationMs: null }))).toBe(
      Math.max(0, Date.parse('2026-01-01T10:00:05.000Z') - Date.parse('2026-01-01T10:00:00.000Z')),
    )
  })

  it('builds tooltip text with both clock times', () => {
    const current = node({
      startedAt: new Date(2026, 0, 1, 10, 0, 2).toISOString(),
      lastResponseAt: new Date(2026, 0, 1, 10, 0, 50).toISOString(),
    })
    const title = timingTitle(current, Date.parse('2026-01-01T10:01:00.000Z'))
    expect(title).toContain('Working since 10:00:02')
    expect(title).toContain('Last response 10:00:50 (10s ago)')
    expect(formatClockTime(null)).toBe('—')
  })
})
