import { describe, expect, it } from 'vitest'
import type { TaskNode } from '../shared/types'
import {
  PERSPECTIVES,
  buildPerspective,
  formatPerspectiveOutline,
  isPerspectiveId,
  perspectiveOption,
} from '../src/lib/perspective'
import { layoutPerspective } from '../src/lib/perspective-layout'

let sequence = 0

function node(
  title: string,
  summary: string,
  prompt: string,
  overrides: Partial<TaskNode> = {},
): TaskNode {
  sequence += 1
  const stamp = new Date(Date.UTC(2026, 0, 1, 0, 0, sequence)).toISOString()
  return {
    id: `task_${sequence}`,
    sessionId: 'session_1',
    parentId: sequence > 1 ? `task_${sequence - 1}` : null,
    title,
    summary,
    prompt,
    status: 'done',
    result: '',
    error: null,
    createdAt: stamp,
    updatedAt: stamp,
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

function fixture(): TaskNode[] {
  return [
    node('Fix activity panel overlay', 'Repair Activity modal row overlap over composer', 'activity panel overlay overlaps composer rows'),
    node('Make activity rows open focus', 'Activity panel row jumps directly to the focus node', 'activity modal rows jump focus node', { status: 'running' }),
    node('Activity filter counts', 'Activity panel filter shows failed and stopped counts', 'activity panel filter failed stopped'),
    node('Card summary layout', 'Show card summary and intent on task cards', 'card summary text clipped on tasks'),
    node('Card unread badge', 'Add unread badge to task card summary', 'card summary unread badge marker'),
    node('Card result snippet', 'Improve card result summary intent lines', 'task card result summary lines'),
    node('Restart service after 404', 'Restart Magic Hand service with pm2 after 404', 'restart server pm2 after 404'),
    node('Fix 404 route after restart', 'Restart service and resolve 404 route', '404 route restart API'),
    node('Mindmap perspective idea', 'Organize mindmap nodes into workstream perspectives', 'mindmap group nodes by workstream perspective', { kind: 'thought' }),
    node('Unread node marker', 'Mark unread result nodes in the tree', 'mark unread node result', { status: 'error' }),
  ]
}

describe('perspective options', () => {
  it('offers Flow plus two generated lenses', () => {
    expect(PERSPECTIVES.map((option) => option.id)).toEqual(['flow', 'workstreams', 'progress'])
    expect(isPerspectiveId('workstreams')).toBe(true)
    expect(isPerspectiveId('timeline')).toBe(false)
    expect(isPerspectiveId(null)).toBe(false)
    expect(perspectiveOption('progress').name).toBe('Progress')
    expect(perspectiveOption('missing' as never).id).toBe('flow')
  })

  it('marks Flow as the default perspective without generated groups', () => {
    const flow = buildPerspective('flow', fixture())
    expect(flow.isDefault).toBe(true)
    expect(flow.groups).toEqual([])
  })
})

describe('workstreams perspective', () => {
  it('groups nodes by the topic they are actually about', () => {
    const nodes = fixture()
    const workstreams = buildPerspective('workstreams', nodes)
    expect(workstreams.isDefault).toBe(false)
    expect(workstreams.groups.length).toBeGreaterThanOrEqual(3)

    const groupOf = (title: string) => {
      const target = nodes.find((item) => item.title === title)
      expect(target).toBeDefined()
      return workstreams.groups.find((group) => group.nodeIds.includes(target!.id))
    }

    expect(groupOf('Fix activity panel overlay')).toBe(groupOf('Make activity rows open focus'))
    expect(groupOf('Fix activity panel overlay')).toBe(groupOf('Activity filter counts'))
    expect(groupOf('Card summary layout')).toBe(groupOf('Card unread badge'))
    expect(groupOf('Card summary layout')).toBe(groupOf('Card result snippet'))
    expect(groupOf('Card summary layout')).not.toBe(groupOf('Fix activity panel overlay'))
    expect(groupOf('Restart service after 404')).toBe(groupOf('Fix 404 route after restart'))
  })

  it('assigns every node exactly once and labels groups distinctly', () => {
    const nodes = fixture()
    const groups = buildPerspective('workstreams', nodes).groups
    const assigned = groups.flatMap((group) => group.nodeIds)
    expect(assigned).toHaveLength(nodes.length)
    expect(new Set(assigned)).toEqual(new Set(nodes.map((item) => item.id)))
    for (const group of groups) {
      expect(group.label.trim().length).toBeGreaterThan(0)
      expect(group.label).not.toContain('undefined')
    }
    expect(new Set(groups.map((group) => group.label)).size).toBe(groups.length)
  })

  it('is deterministic for the same node set', () => {
    const nodes = fixture()
    expect(buildPerspective('workstreams', nodes)).toEqual(buildPerspective('workstreams', nodes))
  })

  it('keeps a single node readable and handles an empty tree', () => {
    const only = node('重启', 'Restart Magic Hand service to load backend code', 'restart service')
    const single = buildPerspective('workstreams', [only])
    expect(single.groups).toHaveLength(1)
    expect(single.groups[0].nodeIds).toEqual([only.id])
    expect(single.groups[0].label).toBe('重启')

    expect(buildPerspective('workstreams', []).groups).toEqual([])
  })

  it('formats grouped nodes as copyable Markdown', () => {
    const nodes = fixture()
    const workstreams = buildPerspective('workstreams', nodes)
    const markdown = formatPerspectiveOutline(workstreams, nodes)
    expect(markdown).toContain('## ')
    expect(markdown).toContain('Repair Activity modal row overlap over composer')
    expect(markdown.split('\n\n')).toHaveLength(workstreams.groups.length)
  })
})

describe('progress perspective', () => {
  it('orders status groups from active to attention and skips empty lanes', () => {
    const nodes = [
      node('Running task', 'running', 'run', { status: 'running' }),
      node('Queued task', 'queued', 'queue', { status: 'queued' }),
      node('Done task', 'done', 'done', { status: 'done' }),
      node('Failed task', 'failed', 'fail', { status: 'error' }),
      node('Stopped task', 'stopped', 'stop', { status: 'cancelled' }),
    ]
    const progress = buildPerspective('progress', nodes)
    expect(progress.isDefault).toBe(false)
    expect(progress.groups.map((group) => group.label)).toEqual([
      'In flight',
      'Up next',
      'Done',
      'Needs attention',
    ])
    expect(progress.groups[0].nodeIds).toEqual([nodes[0].id])
    expect(progress.groups[1].nodeIds).toEqual([nodes[1].id])
    expect(progress.groups[2].nodeIds).toEqual([nodes[2].id])
    expect(progress.groups[3].nodeIds).toEqual([nodes[3].id, nodes[4].id])

    const onlyDone = buildPerspective('progress', [nodes[2]]).groups
    expect(onlyDone.map((group) => group.label)).toEqual(['Done'])
  })

  it('returns no groups for an empty tree', () => {
    expect(buildPerspective('progress', []).groups).toEqual([])
  })
})

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2
  )
}

/** Boxes (root/group pills and group bounds) use top-left x/y coordinates. */
function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  )
}

function cardBox(card: { x: number; y: number; width: number; height: number }) {
  return {
    x: card.x - card.width / 2,
    y: card.y - card.height / 2,
    width: card.width,
    height: card.height,
  }
}

describe('perspective tree layout', () => {
  const nodes = fixture()
  const groups = buildPerspective('workstreams', nodes).groups

  it('hangs every group and card as a tree from the root pill', () => {
    const layout = layoutPerspective(groups, { viewportWidth: 1440, scale: 1 })
    expect(layout.cards).toHaveLength(nodes.length)
    expect(new Set(layout.cards.map((card) => card.nodeId))).toEqual(
      new Set(nodes.map((item) => item.id)),
    )
    expect(layout.root).not.toBeNull()
    const root = layout.root!
    expect(root.width).toBeGreaterThan(0)
    expect(root.height).toBeGreaterThan(0)

    for (const group of layout.groups) {
      expect(group.pill.x).toBeGreaterThan(root.x + root.width)
      expect(group.pill.y).toBeGreaterThanOrEqual(group.y - 0.01)
      expect(group.pill.y + group.pill.height).toBeLessThanOrEqual(
        group.y + group.height + 0.01,
      )

      const cards = layout.cards.filter((card) => card.groupId === group.id)
      expect(cards.length).toBe(group.nodeIds.length)
      for (const card of cards) {
        // Cards are leaves of the group pill, not cells inside a boxed grid.
        expect(card.x - card.width / 2).toBeGreaterThan(
          group.pill.x + group.pill.width,
        )
        expect(card.x - card.width / 2).toBeGreaterThanOrEqual(group.x - 0.01)
        expect(card.x + card.width / 2).toBeLessThanOrEqual(group.x + group.width + 0.01)
        expect(card.y - card.height / 2).toBeGreaterThanOrEqual(group.y - 0.01)
        expect(card.y + card.height / 2).toBeLessThanOrEqual(group.y + group.height + 0.01)
      }

      for (let a = 0; a < cards.length; a += 1) {
        for (let b = a + 1; b < cards.length; b += 1) {
          expect(rectsOverlap(cards[a], cards[b])).toBe(false)
        }
      }
    }

    for (let a = 0; a < layout.groups.length; a += 1) {
      for (let b = a + 1; b < layout.groups.length; b += 1) {
        expect(boxesOverlap(layout.groups[a], layout.groups[b])).toBe(false)
      }
      expect(boxesOverlap(root, layout.groups[a])).toBe(false)
    }
    expect(layout.width).toBeGreaterThanOrEqual(1440)
    expect(layout.height).toBeGreaterThan(184)
  })

  it('keeps the tree non-overlapping at other text scales and narrower viewports', () => {
    for (const [viewportWidth, scale] of [
      [901, 1],
      [1440, 0.7],
      [1440, 1.5],
      [1440, 2],
      [1920, 1],
    ] as const) {
      const layout = layoutPerspective(groups, { viewportWidth, scale })
      expect(layout.cards).toHaveLength(nodes.length)
      expect(layout.root).not.toBeNull()
      for (const card of layout.cards) {
        expect(card.width).toBeCloseTo(144 * scale)
        expect(card.height).toBeCloseTo(142 * scale)
      }
      for (let a = 0; a < layout.cards.length; a += 1) {
        for (let b = a + 1; b < layout.cards.length; b += 1) {
          expect(rectsOverlap(layout.cards[a], layout.cards[b])).toBe(false)
        }
      }
      for (let a = 0; a < layout.groups.length; a += 1) {
        for (let b = a + 1; b < layout.groups.length; b += 1) {
          expect(boxesOverlap(layout.groups[a], layout.groups[b])).toBe(false)
        }
        expect(boxesOverlap(layout.root!, layout.groups[a])).toBe(false)
      }
      for (const group of layout.groups) {
        for (const card of layout.cards.filter((item) => item.groupId === group.id)) {
          expect(boxesOverlap(cardBox(card), group.pill)).toBe(false)
        }
      }
    }
  })

  it('handles an empty group list', () => {
    const layout = layoutPerspective([], { viewportWidth: 1200, scale: 1 })
    expect(layout.cards).toEqual([])
    expect(layout.groups).toEqual([])
    expect(layout.root).toBeNull()
    expect(layout.width).toBe(1200)
    expect(layout.height).toBeGreaterThan(0)
  })
})
