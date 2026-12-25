import { describe, expect, it } from 'vitest'
import type { TaskActivity, TaskNode } from '../shared/types'
import {
  activityLabel,
  activityTrail,
  describeActivity,
  forestOverview,
  overviewSegmentPercent,
  taskProgress,
} from '../src/lib/activity'

let sequence = 0

function activity(overrides: Partial<TaskActivity> = {}): TaskActivity {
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

function node(overrides: Partial<TaskNode> = {}): TaskNode {
  sequence += 1
  const now = new Date(2026, 0, 1, 0, 0, sequence).toISOString()
  return {
    id: `task_${sequence}`,
    sessionId: 'session_1',
    parentId: null,
    title: 'Task',
    prompt: 'Prompt',
    status: 'running',
    result: '',
    error: null,
    createdAt: now,
    updatedAt: now,
    startedAt: now,
    completedAt: null,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
    ...overrides,
  }
}

describe('readable activity summaries', () => {
  it('explains shell commands instead of dumping them', () => {
    expect(
      activityLabel(
        describeActivity(
          activity({
            detail:
              "cd /workspace && node -e \"const { chromium } = require('playwright');\"",
          }),
        ),
      ),
    ).toBe('Checking the app in a browser')
    expect(
      activityLabel(describeActivity(activity({ detail: 'cd app && npm test 2>&1 | tail -20' }))),
    ).toBe('Running tests')
    expect(
      activityLabel(describeActivity(activity({ detail: 'npm run typecheck && npm run build' }))),
    ).toBe('Type-checking the code')
    expect(
      activityLabel(describeActivity(activity({ detail: 'cd app && npm run build' }))),
    ).toBe('Building the app')
    expect(
      activityLabel(
        describeActivity(activity({ detail: 'curl -s http://127.0.0.1:4333/api/state | head' })),
      ),
    ).toBe('Checking a web endpoint · 127.0.0.1:4333')
    expect(
      activityLabel(describeActivity(activity({ detail: 'git status --short && git diff' }))),
    ).toBe('Reviewing git changes')
    expect(
      activityLabel(
        describeActivity(
          activity({ detail: "sed -n '1,160p' src/components/FocusOverlay.tsx && grep -n x y" }),
        ),
      ),
    ).toBe('Searching the code · FocusOverlay.tsx')
    expect(
      activityLabel(
        describeActivity(activity({ detail: 'ls -la /workspace | head -80' })),
      ),
    ).toBe('Listing project files')
    expect(
      activityLabel(
        describeActivity(
          activity({ detail: "cat > server/tree-context.ts <<'EOF'\\nexport {}\\nEOF" }),
        ),
      ),
    ).toBe('Writing · tree-context.ts')
    expect(
      activityLabel(
        describeActivity(activity({ detail: 'node .tmp-view/mh-ipad-probe.mjs --check' })),
      ),
    ).toBe('Running a script · mh-ipad-probe.mjs')
    expect(activityLabel(describeActivity(activity({ detail: 'echo hello' })))).toBe(
      'Running a command',
    )
    expect(
      activityLabel(
        describeActivity(activity({ detail: 'node .tmp-view/probe.mjs > /dev/null 2>&1 &' })),
      ),
    ).toBe('Running a script · probe.mjs')
    expect(
      activityLabel(
        describeActivity(activity({ detail: 'kill 12345 > /dev/null 2>&1' })),
      ),
    ).toBe('Stopping a background process')
    expect(
      activityLabel(
        describeActivity(
          activity({
            detail:
              "ls -d /workspace/node_modules/playwright; ls -la | head -20",
          }),
        ),
      ),
    ).toBe('Listing project files')
    expect(
      activityLabel(
        describeActivity(
          activity({
            detail:
              "cd app && cat > .tmp-view/probe.mjs <<'EOF'\nimport { chromium } from 'playwright'\nEOF",
          }),
        ),
      ),
    ).toBe('Writing · probe.mjs')
    expect(
      activityLabel(
        describeActivity(activity({ detail: "cd app && python3 - <<'PY'\nPath('src/a.ts')\nPY" })),
      ),
    ).toBe('Running a script')
    expect(
      activityLabel(
        describeActivity(activity({ detail: "cat > src/new-file.ts <<'EOF'\nconst node = 1\nEOF" })),
      ),
    ).toBe('Writing · new-file.ts')
  })

  it('turns file and interaction tools into readable actions', () => {
    expect(
      describeActivity(
        activity({ name: 'read', detail: '/workspace/magichand-new/README.md' }),
      ),
    ).toEqual({ action: 'Reading', target: 'README.md' })
    expect(
      describeActivity(
        activity({ name: 'edit', detail: '/tmp/mh-ipad-probe.mjs' }),
      ),
    ).toEqual({ action: 'Editing', target: 'mh-ipad-probe.mjs' })
    expect(
      describeActivity(
        activity({ name: 'read_image', detail: '/tmp/screens/activity-check.png' }),
      ),
    ).toEqual({ action: 'Reviewing screenshot', target: 'activity-check.png' })
    expect(
      describeActivity(
        activity({ name: 'glob', detail: '{"pattern": "src/**/*.tsx"}' }),
      ),
    ).toEqual({ action: 'Finding files', target: 'src/**/*.tsx' })
    expect(
      describeActivity(
        activity({ name: 'grep', detail: '{"pattern": "activity-row", "path": "src"}' }),
      ),
    ).toEqual({ action: 'Searching for', target: 'activity-row' })
    expect(
      describeActivity(
        activity({
          name: 'present',
          detail: '{"files": [{"path": "/tmp/mh-ipad-probe.png", "description": "probe"}]}',
        }),
      ),
    ).toEqual({ action: 'Sharing', target: 'mh-ipad-probe.png' })
    expect(
      describeActivity(
        activity({
          name: 'ask_user_question',
          detail: '{"questions": [{"header": "Confirm scope", "question": "Which page?"}]}',
        }),
      ),
    ).toEqual({ action: 'Waiting for your answer', target: 'Confirm scope' })
  })

  it('explains runtime steps and keeps unknown tools harmless', () => {
    expect(
      describeActivity(activity({ kind: 'step', name: 'assistant/message', detail: 'Composing' })),
    ).toEqual({ action: 'Writing the response', target: 'Composing' })
    expect(
      describeActivity(activity({ kind: 'step', name: 'reasoning', detail: 'Inspecting' })),
    ).toEqual({ action: 'Thinking' })
    expect(
      describeActivity(activity({ kind: 'step', name: 'runtime', detail: 'Demo task admitted' })),
    ).toEqual({ action: 'Starting the task' })
    expect(
      describeActivity(
        activity({ kind: 'status', name: 'approval/request', detail: 'bash: needs approval' }),
      ),
    ).toEqual({ action: 'Waiting for your approval' })
    expect(
      describeActivity(
        activity({ kind: 'tool', name: 'custom_tool', detail: '{"path": "/tmp/notes.md"}' }),
      ),
    ).toEqual({ action: 'Custom tool', target: 'notes.md' })
  })
})

describe('activity trail', () => {
  it('lists recent readable steps newest first without consecutive duplicates', () => {
    const entries = [
      activity({ detail: 'npm test' }),
      activity({ detail: 'npm test' }),
      activity({ detail: 'ls -la' }),
      activity({ detail: 'node probe.mjs' }),
      activity({ detail: 'git status' }),
    ]
    const trail = activityTrail(entries, { limit: 3 })
    expect(trail.map((item) => item.action)).toEqual([
      'Running a script',
      'Listing project files',
      'Running tests',
    ])
    expect(trail[0].target).toBe('probe.mjs')
  })

  it('does not repeat the current action in the previous-steps trail', () => {
    const entries = [
      activity({ detail: 'ls -la' }),
      activity({ detail: 'npm test' }),
      activity({ detail: 'npm test' }),
    ]
    expect(activityTrail(entries).map((item) => item.action)).toEqual(['Listing project files'])
  })

  it('can include the latest step and respects a zero limit', () => {
    const entries = [activity({ detail: 'git status' }), activity({ detail: 'ls -la' })]
    expect(activityTrail(entries, { excludeLatest: false, limit: 1 })[0].action).toBe(
      'Listing project files',
    )
    expect(activityTrail(entries, { limit: 0 })).toEqual([])
  })
})

describe('task and forest progress', () => {
  it('summarizes the todo plan and current step', () => {
    const progress = taskProgress(
      node({
        todos: [
          { content: 'Read the code', status: 'completed' },
          { content: 'Patch the panel', status: 'in_progress' },
          { content: 'Run tests', status: 'pending' },
          { content: 'Build', status: 'pending' },
        ],
      }),
    )
    expect(progress).toMatchObject({
      hasPlan: true,
      total: 4,
      completed: 1,
      inProgress: 1,
      pending: 2,
      percent: 25,
      current: 'Patch the panel',
      currentStatus: 'in_progress',
    })
  })

  it('falls back to the next pending todo and marks empty plans', () => {
    const next = taskProgress(
      node({
        todos: [
          { content: 'Done', status: 'completed' },
          { content: 'Next up', status: 'pending' },
        ],
      }),
    )
    expect(next.current).toBe('Next up')
    expect(next.currentStatus).toBe('pending')
    expect(taskProgress(node()).hasPlan).toBe(false)
  })

  it('computes overall forest completion and bar segments', () => {
    const overview = forestOverview([
      node({ status: 'done' }),
      node({ status: 'done' }),
      node({ status: 'running' }),
      node({ status: 'queued' }),
      node({ status: 'error' }),
      node({ status: 'cancelled' }),
    ])
    expect(overview).toEqual({
      total: 6,
      done: 2,
      working: 1,
      queued: 1,
      failed: 1,
      stopped: 1,
      percent: 33,
    })
    expect(overviewSegmentPercent(overview, overview.done)).toBe(`${(2 / 6) * 100}%`)
    expect(overviewSegmentPercent(overview, 0)).toBe('0%')
    expect(forestOverview([]).percent).toBe(0)
  })
})
