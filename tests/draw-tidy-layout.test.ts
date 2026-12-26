import { describe, expect, it } from 'vitest'
import type { DrawBoard } from '../draw/boards'
import type { DrawGraphDef, DrawNode } from '../draw/types'
import {
  tidyBoardLayout,
  tidyDrawDocument,
  tidyDrawGraph,
} from '../draw/tidy-layout'

function node(id: string, order: number, col: number, row: number, extra: Partial<DrawNode> = {}): DrawNode {
  return {
    id,
    order,
    kicker: 'STEP',
    phase: 'flow',
    title: `Node ${id}`,
    summary: '',
    col,
    row,
    ...extra,
  }
}

function graph(nodes: DrawNode[], edges: DrawGraphDef['edges'] = []): DrawGraphDef {
  return { title: 'Flow', nodes, edges }
}

function board(graphs: Record<string, DrawGraphDef>): DrawBoard {
  const stamp = '2026-01-01T00:00:00.000Z'
  return {
    id: 'board_tidy',
    version: '1',
    title: 'Tidy Board',
    subtitle: '',
    startGraph: 'flow',
    phases: [{ id: 'flow', label: 'Flow', title: 'Flow' }],
    graphs,
    createdAt: stamp,
    updatedAt: stamp,
    revision: 3,
  }
}

describe('draw tidy layout', () => {
  it('packs an edge-less graph into a compact grid ordered by order', () => {
    const input = graph([
      node('e', 5, 0, 3),
      node('c', 3, 4, 1),
      node('a', 1, 2, 0),
      node('g', 7, 1, 2),
      node('b', 2, 4, 0),
      node('d', 4, 0, 1),
      node('f', 6, 3, 2),
    ])
    const result = tidyDrawGraph(input)
    expect(result.moves).toHaveLength(7)
    const byId = new Map(result.graph.nodes.map((item) => [item.id, item]))
    // oldCols = 5 -> 5 columns for 7 nodes: 2 rows (5 + 2).
    expect([byId.get('a')?.col, byId.get('a')?.row]).toEqual([0, 0])
    expect([byId.get('b')?.col, byId.get('b')?.row]).toEqual([1, 0])
    expect([byId.get('e')?.col, byId.get('e')?.row]).toEqual([4, 0])
    expect([byId.get('f')?.col, byId.get('f')?.row]).toEqual([0, 1])
    expect([byId.get('g')?.col, byId.get('g')?.row]).toEqual([1, 1])
  })

  it('keeps an already tidy grid unchanged and returns the same references', () => {
    const input = graph([
      node('a', 1, 0, 0),
      node('b', 2, 1, 0),
      node('c', 3, 0, 1),
      node('d', 4, 1, 1),
    ])
    const result = tidyDrawGraph(input)
    expect(result.moves).toHaveLength(0)
    expect(result.graph).toBe(input)
    const b = board({ flow: input })
    const tidied = tidyBoardLayout(b)
    expect(tidied.changed).toBe(false)
    expect(tidied.board).toBe(b)
    expect(tidied.moved).toBe(0)
  })

  it('lays out graphs with edges left-to-right by rank and puts isolated notes below', () => {
    const input = graph(
      [
        node('d', 4, 0, 0),
        node('b', 2, 0, 0),
        node('a', 1, 0, 0),
        node('note', 0, 0, 0, { kind: 'note' }),
        node('c', 3, 0, 0),
      ],
      [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'c' },
        { from: 'b', to: 'd' },
        { from: 'c', to: 'd' },
      ],
    )
    const result = tidyDrawGraph(input)
    const byId = new Map(result.graph.nodes.map((item) => [item.id, item]))
    expect([byId.get('a')?.col, byId.get('a')?.row]).toEqual([0, 0])
    expect([byId.get('b')?.col, byId.get('b')?.row]).toEqual([1, 0])
    expect([byId.get('c')?.col, byId.get('c')?.row]).toEqual([1, 1])
    expect([byId.get('d')?.col, byId.get('d')?.row]).toEqual([2, 0])
    // Isolated note goes beneath the layered flow.
    expect([byId.get('note')?.col, byId.get('note')?.row]).toEqual([0, 2])
  })

  it('breaks cycles deterministically without overlapping cards', () => {
    const input = graph(
      [node('a', 1, 0, 0), node('b', 2, 0, 0), node('c', 3, 0, 0)],
      [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'a' },
      ],
    )
    const result = tidyDrawGraph(input)
    const positions = result.graph.nodes.map((item) => `${item.col},${item.row}`)
    expect(new Set(positions).size).toBe(3)
    const again = tidyDrawGraph(result.graph)
    expect(again.graph).toBe(result.graph)
  })

  it('preserves node fields, edges, metadata and bumps board revision', () => {
    const inputGraph = graph(
      [
        node('a', 1, 0, 0, { summary: 'keep me', points: ['p1'], graph: 'child' }),
        node('b', 2, 3, 0, { optional: true }),
      ],
      [{ from: 'a', to: 'b', kind: 'optional', label: 'next' }],
    )
    const b = board({ flow: inputGraph })
    const tidied = tidyBoardLayout(b)
    expect(tidied.changed).toBe(true)
    expect(tidied.board.id).toBe('board_tidy')
    expect(tidied.board.revision).toBe(4)
    expect(tidied.board.graphs.flow.edges).toBe(inputGraph.edges)
    const a = tidied.board.graphs.flow.nodes.find((item) => item.id === 'a')
    expect(a).toMatchObject({ summary: 'keep me', points: ['p1'], graph: 'child', col: 0, row: 0 })
    expect(tidied.board.graphs.flow.title).toBe('Flow')
    const docResult = tidyDrawDocument(tidied.board)
    expect(docResult.moves).toHaveLength(0)
  })
})
