import { describe, expect, it } from 'vitest'
import type { TaskNode } from '../shared/types'
import {
  THINKING_PROMPTS,
  buildMindmapTree,
  descendantCount,
  descendantCounts,
  foldedDescendants,
  formatMindmapMarkdown,
  insertThinkingPrompt,
  isEditableNode,
  parentNodeIds,
  visibleNodesWithFolds,
} from '../src/lib/mindmap'

function node(id: string, parentId: string | null, patch: Partial<TaskNode> = {}): TaskNode {
  return {
    id,
    sessionId: 'sess-1',
    parentId,
    title: id,
    prompt: id,
    status: 'done',
    result: '',
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    completedAt: null,
    dshMessageId: null,
    finishReason: null,
    durationMs: null,
    todos: [],
    activity: [],
    ...patch,
  }
}

const nodes = [
  node('root', null),
  node('thought', 'root', { kind: 'thought', prompt: 'A side idea' }),
  node('task', 'root'),
  node('child', 'thought', { kind: 'thought', prompt: 'Deeper' }),
  node('sibling', 'root', { kind: 'thought', prompt: 'Another branch' }),
]

describe('mindmap tree', () => {
  it('nests children under their explicit parent in insertion order', () => {
    const tree = buildMindmapTree(nodes)
    expect(tree).toHaveLength(1)
    expect(tree[0].node.id).toBe('root')
    expect(tree[0].children.map((child) => child.node.id)).toEqual(['thought', 'task', 'sibling'])
    expect(tree[0].children[0].children.map((child) => child.node.id)).toEqual(['child'])
  })

  it('promotes orphans and cycles to roots instead of dropping them', () => {
    const malformed = [
      node('a', 'b'),
      node('b', 'a'),
      node('orphan', 'missing'),
      node('safe', null),
    ]
    const tree = buildMindmapTree(malformed)
    const ids = tree.flatMap(function collect(item): string[] {
      return [item.node.id, ...item.children.flatMap(collect)]
    })
    expect(ids.sort()).toEqual(['a', 'b', 'orphan', 'safe'])
    expect(tree.some((item) => item.node.id === 'orphan')).toBe(true)
  })

  it('lists parent nodes that own children', () => {
    expect(parentNodeIds(nodes).sort()).toEqual(['root', 'thought'])
  })
})

describe('mindmap folding', () => {
  it('hides descendants of folded nodes but keeps the folded node and siblings', () => {
    const hidden = foldedDescendants(nodes, new Set(['thought']))
    expect([...hidden]).toEqual(['child'])
    expect(visibleNodesWithFolds(nodes, new Set(['thought'])).map((item) => item.id)).toEqual([
      'root',
      'thought',
      'task',
      'sibling',
    ])
  })

  it('hides everything under a folded root', () => {
    expect(
      visibleNodesWithFolds(nodes, new Set(['root'])).map((item) => item.id),
    ).toEqual(['root'])
    expect(descendantCount(nodes, 'root')).toBe(4)
  })

  it('computes descendant counts for every node in one pass', () => {
    const counts = descendantCounts(nodes)
    for (const item of nodes) {
      expect(counts.get(item.id)).toBe(descendantCount(nodes, item.id))
    }
    expect(counts.get('root')).toBe(4)
    expect(counts.get('thought')).toBe(1)
    expect(counts.get('child')).toBe(0)
  })
})

describe('mindmap export', () => {
  it('formats a readable Markdown outline with kinds and nesting', () => {
    const markdown = formatMindmapMarkdown(nodes, 'Ideas')
    expect(markdown).toContain('## Ideas')
    expect(markdown).toContain('- [Task] root')
    expect(markdown).toContain('  - [Thought] A side idea')
    expect(markdown).toContain('    - [Thought] Deeper')
    expect(markdown).toContain('  - [Task] task')

    const running = formatMindmapMarkdown(
      [node('root', null), node('working', 'root', { status: 'running' })],
      'Live',
    )
    expect(running).toContain('  - [Task · running] working')
  })
})

describe('thinking prompts', () => {
  it('seeds an empty draft and appends to an existing one without duplication', () => {
    const why = THINKING_PROMPTS[0]
    expect(insertThinkingPrompt('', why.text)).toBe(why.text)
    expect(insertThinkingPrompt('My idea', why.text)).toBe(`My idea\n${why.text}`)
    const once = insertThinkingPrompt('My idea', why.text)
    expect(insertThinkingPrompt(once, why.text)).toBe(once)
  })

  it('only allows editing thoughts and queued notes', () => {
    expect(isEditableNode(node('t', null, { kind: 'thought' }))).toBe(true)
    expect(isEditableNode(node('n', null, { kind: 'note', status: 'queued' }))).toBe(true)
    expect(isEditableNode(node('n', null, { kind: 'note', status: 'done' }))).toBe(false)
    expect(isEditableNode(node('task', null))).toBe(false)
  })
})
