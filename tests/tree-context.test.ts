import { describe, expect, it } from 'vitest'
import type { SessionRecord, TaskNode } from '../shared/types'
import {
  buildNodePrompt,
  buildSessionTreeContext,
  needsTreeContext,
} from '../server/tree-context'

function node(id: string, overrides: Partial<TaskNode> = {}): TaskNode {
  const now = '2026-01-01T00:00:00.000Z'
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
    ...overrides,
  }
}

const session: SessionRecord = {
  id: 'sess_1',
  dshSessionId: 'session-1',
  title: 'Mind map session',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const root = node('root', { kind: 'task', title: 'Root task', prompt: 'Root task' })
const branchThought = node('thought_1', {
  kind: 'thought',
  parentId: 'root',
  title: 'Side idea',
  prompt: 'Side idea',
})
const mainTask = node('task_2', {
  kind: 'task',
  parentId: 'root',
  title: 'Main follow-up',
  prompt: 'Main follow-up',
})
const nestedNote = node('note_1', {
  kind: 'note',
  parentId: 'thought_1',
  status: 'queued',
  title: 'Act on the side idea',
  prompt: 'Act on the side idea',
})
const nodes = [root, branchThought, mainTask, nestedNote]

describe('session tree context', () => {
  it('renders the full tree with the focus node and its position marked', () => {
    const context = buildSessionTreeContext(nodes, 'note_1', session.title)
    expect(context).toContain('Tree: "Mind map session"')
    expect(context).toContain('Node position: Root task → Side idea → ◆ Act on the side idea')
    expect(context).toContain('◆ [human note · queued] Act on the side idea')
    expect(context).toContain('[thought] Side idea')
    expect(context).toContain('[task · done] Main follow-up')
    // Children are indented under their parent.
    expect(context).toMatch(/ {2}◆ \[human note · queued\] Act on the side idea/)
  })

  it('marks notes as needing tree context and keeps simple linear tasks unchanged', () => {
    const note = nodes.find((item) => item.id === 'note_1')!
    expect(needsTreeContext(note, nodes)).toBe(true)
    const linear = [root, mainTask]
    expect(needsTreeContext(mainTask, linear)).toBe(false)
        expect(buildNodePrompt(mainTask, session, linear)).toBe('Main follow-up')
  })

  it('adds parallel guidance, active tasks, and inherited results for forked runs', () => {
    const running = node('running', {
      kind: 'task',
      parentId: 'root',
      status: 'running',
      prompt: 'Refactor the parser',
    })
    const forkTarget = node('fork_target', {
      kind: 'task',
      parentId: 'root',
      status: 'queued',
      prompt: 'Add a new endpoint',
    })
    const done = node('done', {
      kind: 'task',
      parentId: 'root',
      status: 'done',
      outcome: 'Parser refactor plan settled',
      result: 'Full design notes for the parser refactor',
    })
    const tree = [root, done, running, forkTarget]
    const prompt = buildNodePrompt(forkTarget, session, tree, {
      forked: true,
      activeNodes: [running],
    })
    expect(prompt).toContain('[Magic Hand project map — parallel task]')
    expect(prompt).toContain('[Parallel execution — inherited DSH session]')
    expect(prompt).toContain('Active tasks in this project right now')
    expect(prompt).toContain('Refactor the parser')
    expect(prompt).toContain('decide whether this request can safely run in parallel')
    expect(prompt).toContain('Inherited project context')
    expect(prompt).toContain('Full design notes for the parser refactor')
    expect(prompt).toContain('--- USER TASK ---')
    expect(prompt).toContain('Add a new endpoint')
  })

  it('includes the tree when free thoughts exist or the tree branches', () => {
    expect(needsTreeContext(mainTask, nodes)).toBe(true)
    const note = nodes.find((item) => item.id === 'note_1')!
    const nestedContext = buildNodePrompt(note, session, nodes)
    expect(nestedContext).toContain('[Magic Hand project map — human node]')
    expect(nestedContext).toContain('◆ [human note · queued] Act on the side idea')
    expect(nestedContext).toContain('--- HUMAN NODE (at the marked position) ---')
    expect(nestedContext).toContain('No action needed')
    const taskContext = buildNodePrompt(mainTask, session, nodes)
    expect(taskContext).toContain('[Magic Hand project map — tree context]')
    expect(taskContext).toContain('--- USER TASK ---')
    expect(taskContext).toContain('Main follow-up')
  })
})
