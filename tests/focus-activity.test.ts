import { describe, expect, it } from 'vitest'
import type { TaskActivity } from '../shared/types'
import { focusActivityLog } from '../src/lib/focus-activity'

let sequence = 0

function entry(overrides: Partial<TaskActivity> = {}): TaskActivity {
  sequence += 1
  return {
    id: `a_${sequence}`,
    kind: 'tool',
    name: 'bash',
    detail: 'ls -la',
    at: new Date(2026, 0, 1, 0, 0, sequence).toISOString(),
    ...overrides,
  }
}

describe('focus activity log', () => {
  it('turns raw shell commands into readable newest-first actions', () => {
    const log = focusActivityLog([
      entry({ detail: 'cd magichand-new && npm test' }),
      entry({ name: 'read', detail: '/repo/src/FocusOverlay.tsx' }),
      entry({ detail: 'cat > src/lib/focus-activity.ts <<\'EOF\'\nexport {}\nEOF' }),
      entry({ detail: 'npm run typecheck && npm run build' }),
    ])
    expect(log.map((item) => item.label)).toEqual([
      'Type-checking the code',
      'Writing · focus-activity.ts',
      'Reading · FocusOverlay.tsx',
      'Running tests',
    ])
    expect(log[0].count).toBe(1)
  })

  it('collapses consecutive identical steps into one row with a count', () => {
    const log = focusActivityLog([
      entry({ detail: 'npm test' }),
      entry({ detail: 'npm test' }),
      entry({ detail: 'npm test' }),
      entry({ detail: 'git status' }),
    ])
    expect(log).toHaveLength(2)
    expect(log[0]).toMatchObject({ action: 'Reviewing git changes', count: 1 })
    expect(log[1]).toMatchObject({ action: 'Running tests', count: 3 })
  })

  it('keeps only the latest steps up to the limit and includes the newest', () => {
    const activity = [
      entry({ detail: 'npm test' }),
      entry({ detail: 'ls -la' }),
      entry({ detail: 'node probe.mjs' }),
      entry({ detail: 'git status' }),
      entry({ detail: 'curl http://127.0.0.1:4333/api/state' }),
    ]
    const log = focusActivityLog(activity, 2)
    expect(log.map((item) => item.label)).toEqual([
      'Checking a web endpoint · 127.0.0.1:4333',
      'Reviewing git changes',
    ])
    expect(focusActivityLog(activity, 0)).toEqual([])
  })

  it('translates non-shell tools and keeps the step timestamp', () => {
    const first = entry({
      kind: 'step',
      name: 'runtime',
      detail: 'Task started',
    })
    const second = entry({
      name: 'ask_user_question',
      detail: '{"questions":[{"header":"Confirm scope","question":"Which page?"}]}',
    })
    const log = focusActivityLog([first, second])
    expect(log[0]).toMatchObject({
      label: 'Waiting for your answer · Confirm scope',
      at: second.at,
    })
    expect(log[1]).toMatchObject({ label: 'Starting the task' })
  })
})

describe('focus activity reasons', () => {
  it('keeps the agent reasoning as the why field', () => {
    const reason = 'The server rejected stale SSE writes, so I will inspect the broadcaster.'
    const log = focusActivityLog([
      {
        id: 'r1',
        kind: 'tool',
        name: 'read',
        detail: '/repo/server/index.ts',
        reason,
        at: '2026-01-01T00:00:00.000Z',
      },
    ])
    expect(log[0]).toMatchObject({
      action: 'Reading',
      target: 'index.ts',
      reason,
    })
  })

  it('keeps tool output, errors and distinct thinking steps', () => {
    const log = focusActivityLog([
      {
        id: 'r1',
        kind: 'step',
        name: 'reasoning',
        detail: 'first idea',
        reason: 'first idea',
        at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'r2',
        kind: 'step',
        name: 'reasoning',
        detail: 'second idea',
        reason: 'second idea',
        at: '2026-01-01T00:00:01.000Z',
      },
      {
        id: 'call_1',
        kind: 'tool',
        name: 'bash',
        detail: 'npm test',
        reason: 'second idea',
        output: '3 tests failed',
        failed: true,
        at: '2026-01-01T00:00:02.000Z',
      },
    ])
    expect(log.map((item) => item.action)).toEqual(['Running tests', 'Thinking', 'Thinking'])
    expect(log[0]).toMatchObject({ output: '3 tests failed', failed: true, reason: 'second idea' })
    expect(log[1].reason).toBeUndefined()
    expect(log[2]).toMatchObject({ reason: 'first idea' })
    expect(log.filter((item) => item.action === 'Thinking')).toHaveLength(2)
  })
})
