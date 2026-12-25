import type { Request, Response } from 'express'
import { describe, expect, it } from 'vitest'
import {
  BoardEventHub,
  buildBoardStoreEvent,
  parseEventSince,
} from '../server/board-events'
import type { BoardStoreEvent } from '../shared/board-events'

function drawBoard(id: string, title: string, nodes: Array<{ id: string; title: string }>) {
  return {
    id,
    version: '1.1',
    title,
    subtitle: '',
    startGraph: 'main',
    phases: [{ id: 'main', label: '01', title: 'Main' }],
    graphs: {
      main: {
        title: 'Main',
        nodes: nodes.map((node, index) => ({
          id: node.id,
          order: index + 1,
          kicker: 'STEP',
          phase: 'main',
          title: node.title,
          summary: `${node.title} summary`,
          col: index,
          row: 0,
        })),
        edges: nodes.length > 1 ? [{ from: nodes[0].id, to: nodes[1].id }] : [],
      },
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    revision: 1,
  }
}

function drawStore(boards: unknown[]) {
  return { version: 1, boards, activeBoardId: (boards[0] as { id: string }).id }
}

describe('buildBoardStoreEvent', () => {
  it('emits board plus node/edge document CRUD changes for Draw writes', () => {
    const previous = drawStore([
      drawBoard('b1', 'Board One', [
        { id: 'n1', title: 'Keep' },
        { id: 'n2', title: 'Remove' },
      ]),
      drawBoard('b2', 'Deleted Board', [{ id: 'x1', title: 'X' }]),
    ])
    const next = drawStore([
      drawBoard('b1', 'Board One Renamed', [
        { id: 'n1', title: 'Keep Updated' },
        { id: 'n3', title: 'Added' },
      ]),
      drawBoard('b3', 'Created Board', [{ id: 'y1', title: 'Y' }]),
    ])
    const event = buildBoardStoreEvent('draw', previous, next, {
      revision: 4,
      updatedAt: '2026-01-02T00:00:00.000Z',
      actorId: ' actor-1234567890 ',
    })
    expect(event.kind).toBe('draw')
    expect(event.seq).toBe(4)
    expect(event.revision).toBe(4)
    expect(event.at).toBe('2026-01-02T00:00:00.000Z')
    expect(event.actorId).toBe('actor-1234567890')

    const boardChanges = Object.fromEntries(event.changes.boards.map((item) => [item.boardId, item.kind]))
    expect(boardChanges).toEqual({ b1: 'update', b3: 'create', b2: 'delete' })
    expect(event.removedBoardIds).toEqual(['b2'])
    expect(event.boards.map((board) => (board as { id: string }).id)).toEqual(['b1', 'b3'])

    const nodeChanges = Object.fromEntries(
      event.changes.nodes.map((item) => [`${item.nodeId}:${item.kind}`, item]),
    )
    expect(nodeChanges['n1:update']?.title).toBe('Keep Updated')
    expect(nodeChanges['n3:create']?.title).toBe('Added')
    expect(nodeChanges['n2:delete']?.title).toBe('Remove')
    expect(event.changes.nodes.every((item) => item.boardId === 'b1')).toBe(true)

    const edgeChanges = event.changes.edges.map((item) => item.kind).sort()
    expect(edgeChanges).toEqual(['create', 'delete'])
    expect(event.changes.documentFields.some((item) => item.boardId === 'b1')).toBe(true)
  })

  it('keeps UILab events board-level and handles a missing previous store', () => {
    const next = {
      version: 1,
      activeBoardId: 'u1',
      boards: [
        { id: 'u1', title: 'UI Board', items: [] },
        { id: 'u2', title: 'Second', items: [] },
      ],
    }
    const first = buildBoardStoreEvent('uilab', null, next, {
      revision: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    expect(first.changes.boards.every((item) => item.kind === 'create')).toBe(true)
    expect(first.changes.nodes).toEqual([])
    expect(first.boards).toHaveLength(2)

    const updated = buildBoardStoreEvent(
      'uilab',
      next,
      {
        ...next,
        boards: [{ id: 'u1', title: 'UI Board v2', items: [] }],
      },
      { revision: 2, updatedAt: '2026-01-02T00:00:00.000Z', actorId: 'a' },
    )
    expect(updated.changes.boards).toEqual([
      { boardId: 'u1', kind: 'update', title: 'UI Board v2' },
      { boardId: 'u2', kind: 'delete', title: 'Second' },
    ])
    expect(updated.removedBoardIds).toEqual(['u2'])
    expect(updated.boards).toHaveLength(1)
  })

  it('emits no board snapshots when only activeBoardId changed', () => {
    const store = drawStore([drawBoard('b1', 'One', [{ id: 'n1', title: 'N1' }])])
    const event = buildBoardStoreEvent(
      'draw',
      store,
      { ...store, activeBoardId: 'b1' },
      { revision: 2, updatedAt: '', actorId: 'a' },
    )
    expect(event.changes.boards).toEqual([])
    expect(event.boards).toEqual([])
    expect(event.removedBoardIds).toEqual([])
  })
})

function eventFromChunks(chunks: string[]): Array<{ event: string; data: unknown }> {
  const events: Array<{ event: string; data: unknown }> = []
  for (const chunk of chunks) {
    for (const block of chunk.split('\n\n')) {
      const lines = block.split('\n')
      let event = ''
      let data = ''
      for (const line of lines) {
        if (line.startsWith('event: ')) event = line.slice(7).trim()
        if (line.startsWith('data: ')) data += line.slice(6)
      }
      if (event && data) events.push({ event, data: JSON.parse(data) })
    }
  }
  return events
}

function subscribeFake(hub: BoardEventHub, kind: 'draw' | 'uilab', since: string | undefined) {
  const chunks: string[] = []
  let closeListener: (() => void) | null = null
  const response = {
    writeHead: () => response,
    write: (chunk: unknown) => {
      chunks.push(String(chunk))
      return true
    },
    end: () => {},
    on: () => {},
  } as unknown as Response
  const request = {
    on: (event: string, listener: () => void) => {
      if (event === 'close') closeListener = listener
    },
  } as unknown as Request
  hub.subscribe(kind, since, request, response)
  return {
    chunks,
    events: () => eventFromChunks(chunks),
    close: () => closeListener?.(),
  }
}

function sampleEvent(seq: number, actorId = 'other'): BoardStoreEvent {
  return {
    kind: 'draw',
    seq,
    revision: seq,
    at: '2026-01-01T00:00:00.000Z',
    actorId,
    changes: {
      boards: [{ boardId: 'b1', kind: 'update', title: `Board ${seq}` }],
      nodes: [],
      edges: [],
      graphs: [],
      documentFields: [],
    },
    boards: [{ id: 'b1', title: `Board ${seq}` }],
    removedBoardIds: [],
  }
}

describe('BoardEventHub', () => {
  it('replays missed events after reconnect and broadcasts live events', () => {
    let revision = 0
    const hub = new BoardEventHub({ revisionOf: () => revision })
    hub.publish(sampleEvent(1))
    hub.publish(sampleEvent(2))
    revision = 2

    const late = subscribeFake(hub, 'draw', '1')
    const replay = late.events().filter((item) => item.event === 'board')
    expect(replay.map((item) => (item.data as BoardStoreEvent).seq)).toEqual([2])
    expect(hub.subscriberCount('draw')).toBe(1)

    revision = 3
    hub.publish(sampleEvent(3))
    const live = late.events().filter((item) => item.event === 'board')
    expect(live.map((item) => (item.data as BoardStoreEvent).seq)).toEqual([2, 3])

    const current = subscribeFake(hub, 'draw', '3')
    expect(current.events()).toEqual([])
    late.close()
    current.close()
    expect(hub.subscriberCount('draw')).toBe(0)
  })

  it('sends resync when the missed sequence is no longer in the history window', () => {
    let revision = 0
    const hub = new BoardEventHub({ revisionOf: () => revision, maxHistory: 2 })
    hub.publish(sampleEvent(1))
    hub.publish(sampleEvent(2))
    hub.publish(sampleEvent(3))
    revision = 3
    expect(hub.historyLength('draw')).toBe(2)

    const gap = subscribeFake(hub, 'draw', '0')
    const events = gap.events()
    expect(events.map((item) => item.event)).toEqual(['resync'])
    expect(events[0].data).toEqual({ kind: 'draw', resync: true, seq: 3, revision: 3 })
    gap.close()
  })

  it('sends resync when the client seq is ahead of the server revision', () => {
    const hub = new BoardEventHub({ revisionOf: () => 2 })
    const ahead = subscribeFake(hub, 'uilab', '9')
    const events = ahead.events()
    expect(events).toEqual([
      { event: 'resync', data: { kind: 'uilab', resync: true, seq: 2, revision: 2 } },
    ])
    ahead.close()
  })

  it('publishes events built from stores and ignores malformed revisions', () => {
    let revision = 0
    const hub = new BoardEventHub({ revisionOf: () => revision })
    const client = subscribeFake(hub, 'draw', '0')
    revision = 1
    const event = hub.publishFromStores(
      'draw',
      drawStore([drawBoard('b1', 'Old', [{ id: 'n1', title: 'A' }])]),
      drawStore([drawBoard('b1', 'New', [{ id: 'n1', title: 'B' }])]),
      { revision: 1, updatedAt: 'now', actorId: 'me' },
    )
    expect(event.seq).toBe(1)
    const received = client.events()
    expect(received).toHaveLength(1)
    expect((received[0].data as BoardStoreEvent).changes.nodes[0]).toMatchObject({
      kind: 'update',
      nodeId: 'n1',
      title: 'B',
    })
    hub.publish({ ...sampleEvent(0) })
    expect(hub.historyLength('draw')).toBe(1)
    client.close()
  })

  it('parses since values defensively', () => {
    expect(parseEventSince('0')).toBe(0)
    expect(parseEventSince('12')).toBe(12)
    expect(parseEventSince('')).toBeNull()
    expect(parseEventSince('-1')).toBeNull()
    expect(parseEventSince('abc')).toBeNull()
    expect(parseEventSince(['1'])).toBeNull()
  })
})
