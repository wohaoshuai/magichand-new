import { describe, expect, it } from 'vitest'
import {
  applyBoardStoreEvent,
  boardsSyncSnapshot,
  createBoardStoreSync,
  keepLocalActive,
  type BoardStoreEventSourceLike,
  type BoardStoreSyncOptions,
} from '../src/lib/board-store-sync'
import type { BoardStoreEvent } from '../shared/board-events'
import { createEmptyDrawBoard, mergeDrawBoardsStores, type DrawBoardsStore } from '../draw/boards'
import { mergeUiLabStores } from '../uilab/boards'
import type { UiLabStore } from '../uilab/types'

interface TestBoard {
  id: string
  title: string
  updatedAt: string
  revision: number
  [key: string]: unknown
}

interface TestStore {
  version: 1
  boards: TestBoard[]
  activeBoardId: string
}

function store(boards: TestBoard[], activeBoardId = boards[0]?.id ?? ''): TestStore {
  return { version: 1, boards, activeBoardId }
}

function board(id: string, title: string, updatedAt: string, revision = 1): TestBoard {
  return { id, title, updatedAt, revision }
}

interface Call {
  url: string
  method: string
  body?: { store: TestStore; baseRevision: number }
}

function makeHarness(initialHandler: (call: Call) => { status: number; body: unknown }) {
  const calls: Call[] = []
  const fetchImpl = async (input: string, init?: RequestInit) => {
    const call: Call = {
      url: input,
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }
    calls.push(call)
    const result = initialHandler(call)
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      json: async () => result.body,
    } as Response
  }
  let local: TestStore | null = null
  const adopted: TestStore[] = []
  const options = (overrides: Partial<BoardStoreSyncOptions<TestStore>> = {}) => ({
    apiPath: '/api/test/boards',
    normalize: (raw: unknown) => raw as TestStore,
    readLocal: () => local ?? store([board('seed', 'Seed', '2026-01-01T00:00:00.000Z')]),
    writeLocal: (next: TestStore) => {
      local = next
    },
    adopt: (next: TestStore) => {
      adopted.push(next)
    },
    merge: (localStore: TestStore, remote: TestStore) => mergeTestStores(localStore, remote),
    preserveActive: (localStore: TestStore, incoming: TestStore) =>
      keepLocalActive(localStore, incoming),
    snapshot: (s: TestStore) => boardsSyncSnapshot(s),
    hadLocalAtStart: true,
    fetchImpl,
    ...overrides,
  })
  return {
    calls,
    fetchImpl,
    options,
    getLocal: () => local,
    setLocal: (next: TestStore | null) => {
      local = next
    },
    adopted,
  }
}

describe('board store sync client', () => {
  it('uploads local boards when the server file does not exist yet', async () => {
    const h = makeHarness((call) => {
      if (call.method === 'GET') {
        return { status: 200, body: { ok: true, exists: false, revision: 0, updatedAt: null, store: null } }
      }
      return { status: 200, body: { ok: true, revision: 1, updatedAt: '2026-01-01T00:00:00.000Z' } }
    })
    const localSeed = store([board('local', 'Local', '2026-01-01T00:00:00.000Z')])
    h.setLocal(localSeed)
    const sync = createBoardStoreSync(h.options())
    await sync.hydrate()
    expect(sync.isHydrated()).toBe(true)
    expect(sync.revision()).toBe(1)
    const put = h.calls.find((call) => call.method === 'PUT')
    expect(put?.body?.baseRevision).toBe(0)
    expect(put?.body?.store.boards[0].id).toBe('local')
  })

  it('adopts the server store on a fresh browser without uploading seeds', async () => {
    const remote = store([board('remote', 'Remote', '2026-01-02T00:00:00.000Z')], 'remote')
    const h = makeHarness((call) => {
      if (call.method === 'GET') {
        return {
          status: 200,
          body: { ok: true, exists: true, revision: 4, updatedAt: '2026-01-02T00:00:00.000Z', store: remote },
        }
      }
      return { status: 200, body: { ok: true, revision: 5, updatedAt: '2026-01-02T00:00:00.000Z' } }
    })
    h.setLocal(store([board('seed', 'Seed', '2026-01-01T00:00:00.000Z')], 'seed'))
    const sync = createBoardStoreSync(h.options({ hadLocalAtStart: false }))
    await sync.hydrate()
    expect(sync.revision()).toBe(4)
    expect(h.getLocal()?.boards.map((item) => item.id)).toEqual(['remote'])
    expect(h.adopted).toHaveLength(1)
    expect(h.calls.some((call) => call.method === 'PUT')).toBe(false)
  })

  it('merges existing local boards with the server store and uploads local wins', async () => {
    const remote = store([
      board('b1', 'Server old', '2026-01-02T00:00:00.000Z', 2),
      board('b2', 'Server only', '2026-01-02T00:00:00.000Z', 1),
    ])
    const h = makeHarness((call) => {
      if (call.method === 'GET') {
        return {
          status: 200,
          body: { ok: true, exists: true, revision: 3, updatedAt: '2026-01-02T00:00:00.000Z', store: remote },
        }
      }
      return { status: 200, body: { ok: true, revision: 4, updatedAt: '2026-01-03T00:00:00.000Z' } }
    })
    const hLocal = store([board('b1', 'Local newer', '2026-01-03T00:00:00.000Z', 1)], 'b1')
    h.setLocal(hLocal)
    const sync = createBoardStoreSync(h.options())
    await sync.hydrate()
    const put = h.calls.find((call) => call.method === 'PUT')
    expect(put?.body?.baseRevision).toBe(3)
    const merged = put?.body?.store.boards ?? []
    expect(merged.map((item) => item.id).sort()).toEqual(['b1', 'b2'])
    expect(merged.find((item) => item.id === 'b1')?.title).toBe('Local newer')
    expect(sync.revision()).toBe(4)
  })

  it('PUTs dirty local edits and skips clean flushes', async () => {
    const remote = store([board('b1', 'B1', '2026-01-02T00:00:00.000Z')])
    const h = makeHarness((call) => {
      if (call.method === 'GET') {
        return {
          status: 200,
          body: { ok: true, exists: true, revision: 1, updatedAt: '2026-01-02T00:00:00.000Z', store: remote },
        }
      }
      return { status: 200, body: { ok: true, revision: 2, updatedAt: '2026-01-03T00:00:00.000Z' } }
    })
    h.setLocal(remote)
    const sync = createBoardStoreSync(h.options())
    await sync.hydrate()
    await sync.flush()
    expect(h.calls.filter((call) => call.method === 'PUT')).toHaveLength(0)

    h.setLocal(store([board('b1', 'Edited', '2026-01-04T00:00:00.000Z')]))
    await sync.flush()
    const puts = h.calls.filter((call) => call.method === 'PUT')
    expect(puts).toHaveLength(1)
    expect(puts[0].body?.baseRevision).toBe(1)
    expect(puts[0].body?.store.boards[0].title).toBe('Edited')
    expect(sync.revision()).toBe(2)
  })

  it('merges and retries when PUT returns a revision conflict', async () => {
    const remote = store([board('b2', 'Server edit', '2026-01-03T00:00:00.000Z')])
    let putCount = 0
    const h = makeHarness((call) => {
      if (call.method === 'GET') {
        return { status: 200, body: { ok: true, exists: true, revision: 1, updatedAt: '', store: remote } }
      }
      putCount += 1
      if (putCount === 1) {
        return {
          status: 409,
          body: { ok: false, code: 'conflict', exists: true, revision: 2, updatedAt: '', store: remote },
        }
      }
      return { status: 200, body: { ok: true, revision: 3, updatedAt: '' } }
    })
    h.setLocal(store([board('b2', 'Old', '2026-01-01T00:00:00.000Z')]))
    const sync = createBoardStoreSync(h.options())
    await sync.hydrate()
    h.setLocal(store([board('b1', 'Local new', '2026-01-04T00:00:00.000Z')]))
    await sync.flush()
    expect(putCount).toBe(2)
    const finalPut = h.calls.filter((call) => call.method === 'PUT')[1]
    expect(finalPut.body?.baseRevision).toBe(2)
    expect(finalPut.body?.store.boards.map((item) => item.id).sort()).toEqual(['b1', 'b2'])
    expect(sync.revision()).toBe(3)
  })

  it('polls remote changes and keeps the local active board', async () => {
    const first = store([board('b1', 'V1', '2026-01-01T00:00:00.000Z')], 'b1')
    const second = store(
      [board('b1', 'V2', '2026-01-02T00:00:00.000Z'), board('b2', 'New', '2026-01-02T00:00:00.000Z')],
      'b2',
    )
    const h = makeHarness((call) => {
      if (call.method === 'GET' && !call.url.includes('since=')) {
        return { status: 200, body: { ok: true, exists: true, revision: 1, updatedAt: '', store: first } }
      }
      if (call.method === 'GET') {
        return { status: 200, body: { ok: true, exists: true, revision: 2, updatedAt: '', store: second } }
      }
      return { status: 200, body: { ok: true, revision: 3, updatedAt: '' } }
    })
    h.setLocal(first)
    const sync = createBoardStoreSync(h.options())
    await sync.hydrate()
    await sync.poll()
    expect(sync.revision()).toBe(2)
    const local = h.getLocal()
    expect(local?.boards.map((item) => item.id)).toEqual(['b1', 'b2'])
    expect(local?.boards[0].title).toBe('V2')
    expect(local?.activeBoardId).toBe('b1')
    expect(h.adopted.at(-1)?.boards[0].title).toBe('V2')
    expect(h.calls.some((call) => call.method === 'PUT')).toBe(false)
  })

  it('merges pending local edits with a remote poll update and uploads them', async () => {
    const remote = store([board('b2', 'Remote', '2026-01-03T00:00:00.000Z')])
    const h = makeHarness((call) => {
      if (call.method === 'GET' && !call.url.includes('since=')) {
        return {
          status: 200,
          body: { ok: true, exists: true, revision: 1, updatedAt: '', store: store([board('b1', 'B1', '2026-01-01T00:00:00.000Z')]) },
        }
      }
      if (call.method === 'GET') {
        return { status: 200, body: { ok: true, exists: true, revision: 2, updatedAt: '', store: remote } }
      }
      return { status: 200, body: { ok: true, revision: 3, updatedAt: '' } }
    })
    h.setLocal(store([board('b1', 'B1', '2026-01-01T00:00:00.000Z')]))
    const sync = createBoardStoreSync(h.options())
    await sync.hydrate()
    h.setLocal(store([board('b1', 'Local edit', '2026-01-04T00:00:00.000Z')]))
    await sync.poll()
    const put = h.calls.find((call) => call.method === 'PUT')
    expect(put?.body?.baseRevision).toBe(2)
    expect(put?.body?.store.boards.map((item) => item.id).sort()).toEqual(['b1', 'b2'])
    expect(put?.body?.store.boards.find((item) => item.id === 'b1')?.title).toBe('Local edit')
    expect(sync.revision()).toBe(3)
  })

  it('stays on localStorage without throwing when the endpoint is missing (404)', async () => {
    const h = makeHarness(() => ({ status: 404, body: {} }))
    h.setLocal(store([board('only', 'Only', '2026-01-01T00:00:00.000Z')]))
    const sync = createBoardStoreSync(h.options())
    await sync.hydrate()
    await sync.flush()
    expect(sync.isHydrated()).toBe(false)
    expect(h.getLocal()?.boards[0].id).toBe('only')
    expect(h.calls.every((call) => call.method === 'GET')).toBe(true)
  })

  it('excludes the per-device active board from the dirty snapshot', () => {
    const a = store([board('b1', 'B1', '2026-01-01T00:00:00.000Z'), board('b2', 'B2', '2026-01-01T00:00:00.000Z')], 'b1')
    const b = { ...a, activeBoardId: 'b2' }
    expect(boardsSyncSnapshot(a)).toBe(boardsSyncSnapshot(b))
    expect(keepLocalActive(a, b).activeBoardId).toBe('b1')
  })

  it('subscribes to SSE after hydration and applies incremental board snapshots', async () => {
    const remote = store([board('b1', 'B1', '2026-01-02T00:00:00.000Z')])
    const h = makeHarness((call) => {
      if (call.method === 'GET') {
        return {
          status: 200,
          body: { ok: true, exists: true, revision: 1, updatedAt: '', store: remote },
        }
      }
      return { status: 200, body: { ok: true, revision: 2, updatedAt: '' } }
    })
    h.setLocal(remote)
    const sources: FakeEventSource[] = []
    const sync = createBoardStoreSync(
      h.options({
        eventsPath: '/api/events?channel=draw-boards',
        eventKind: 'draw',
        actorId: 'actor-a',
        eventSourceFactory: (url) => {
          const source = new FakeEventSource(url)
          sources.push(source)
          return source
        },
      }),
    )
    await sync.hydrate()
    expect(sources).toHaveLength(1)
    expect(sources[0].url).toBe('/api/events?channel=draw-boards&since=1')

    const added = board('b2', 'From SSE', '2026-01-03T00:00:00.000Z')
    sources[0].emit('board', sseEvent(2, [added], [], 'actor-b'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sync.revision()).toBe(2)
    expect(h.getLocal()?.boards.map((item) => item.id)).toEqual(['b1', 'b2'])
    expect(h.adopted.at(-1)?.boards.map((item) => item.id)).toEqual(['b1', 'b2'])
    expect(h.adopted.at(-1)?.activeBoardId).toBe('b1')
    expect(h.calls.some((call) => call.method === 'PUT')).toBe(false)
    expect(h.calls.filter((call) => call.method === 'GET' && !call.url.includes('since='))).toHaveLength(1)

    // Deletes arrive as removedBoardIds with no snapshot.
    sources[0].emit('board', sseEvent(3, [], ['b2'], 'actor-b'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sync.revision()).toBe(3)
    expect(h.getLocal()?.boards.map((item) => item.id)).toEqual(['b1'])
    expect(h.adopted.at(-1)?.boards.map((item) => item.id)).toEqual(['b1'])
  })

  it('ignores its own actorId echo from SSE', async () => {
    const remote = store([board('b1', 'B1', '2026-01-02T00:00:00.000Z')])
    const h = makeHarness((call) =>
      call.method === 'GET'
        ? { status: 200, body: { ok: true, exists: true, revision: 1, updatedAt: '', store: remote } }
        : { status: 200, body: { ok: true, revision: 2, updatedAt: '' } },
    )
    h.setLocal(remote)
    const sources: FakeEventSource[] = []
    const sync = createBoardStoreSync(
      h.options({
        eventsPath: '/api/events?channel=draw-boards',
        eventKind: 'draw',
        actorId: 'actor-a',
        eventSourceFactory: (url) => {
          const source = new FakeEventSource(url)
          sources.push(source)
          return source
        },
      }),
    )
    await sync.hydrate()
    const adoptedBeforeEcho = h.adopted.length
    sources[0].emit(
      'board',
      sseEvent(2, [board('b1', 'Own echo', '2026-01-03T00:00:00.000Z')], [], 'actor-a'),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sync.revision()).toBe(1)
    expect(h.getLocal()?.boards[0].title).toBe('B1')
    expect(h.adopted).toHaveLength(adoptedBeforeEcho)
  })

  it('pulls a full snapshot when an SSE seq jump leaves a gap', async () => {
    let fullGetCount = 0
    const remote1 = store([board('b1', 'V1', '2026-01-01T00:00:00.000Z')])
    const remote3 = store([board('b1', 'V3', '2026-01-03T00:00:00.000Z')])
    const h = makeHarness((call) => {
      if (call.method === 'GET') {
        fullGetCount += 1
        return {
          status: 200,
          body: {
            ok: true,
            exists: true,
            revision: fullGetCount === 1 ? 1 : 3,
            updatedAt: '',
            store: fullGetCount === 1 ? remote1 : remote3,
          },
        }
      }
      return { status: 200, body: { ok: true, revision: 4, updatedAt: '' } }
    })
    h.setLocal(remote1)
    const sources: FakeEventSource[] = []
    const sync = createBoardStoreSync(
      h.options({
        eventsPath: '/api/events?channel=draw-boards',
        eventKind: 'draw',
        actorId: 'actor-a',
        eventSourceFactory: (url) => {
          const source = new FakeEventSource(url)
          sources.push(source)
          return source
        },
      }),
    )
    await sync.hydrate()
    sources[0].emit(
      'board',
      sseEvent(3, [board('b1', 'V3', '2026-01-03T00:00:00.000Z')], [], 'actor-b'),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(fullGetCount).toBe(2)
    expect(sync.revision()).toBe(3)
    expect(h.getLocal()?.boards[0].title).toBe('V3')
  })

  it('pulls a full snapshot on a server resync event', async () => {
    let fullGetCount = 0
    const remote1 = store([board('b1', 'V1', '2026-01-01T00:00:00.000Z')])
    const remote5 = store([board('b1', 'V5', '2026-01-05T00:00:00.000Z')])
    const h = makeHarness((call) => {
      if (call.method === 'GET') {
        fullGetCount += 1
        return {
          status: 200,
          body: {
            ok: true,
            exists: true,
            revision: fullGetCount === 1 ? 1 : 5,
            updatedAt: '',
            store: fullGetCount === 1 ? remote1 : remote5,
          },
        }
      }
      return { status: 200, body: { ok: true, revision: 6, updatedAt: '' } }
    })
    h.setLocal(remote1)
    const sources: FakeEventSource[] = []
    const sync = createBoardStoreSync(
      h.options({
        eventsPath: '/api/events?channel=draw-boards',
        eventKind: 'draw',
        actorId: 'actor-a',
        eventSourceFactory: (url) => {
          const source = new FakeEventSource(url)
          sources.push(source)
          return source
        },
      }),
    )
    await sync.hydrate()
    sources[0].emit('resync', { kind: 'draw', resync: true, seq: 5, revision: 5 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sync.revision()).toBe(5)
    expect(h.getLocal()?.boards[0].title).toBe('V5')
  })

  it('resyncs and merges pending local edits when an SSE event arrives', async () => {
    const remote1 = store([board('b1', 'Old', '2026-01-01T00:00:00.000Z')])
    const remote2 = store([
      board('b1', 'Old', '2026-01-01T00:00:00.000Z'),
      board('b2', 'Remote new', '2026-01-03T00:00:00.000Z'),
    ])
    let fullGetCount = 0
    const h = makeHarness((call) => {
      if (call.method === 'GET') {
        fullGetCount += 1
        return {
          status: 200,
          body: {
            ok: true,
            exists: true,
            revision: fullGetCount === 1 ? 1 : 2,
            updatedAt: '',
            store: fullGetCount === 1 ? remote1 : remote2,
          },
        }
      }
      return { status: 200, body: { ok: true, revision: 3, updatedAt: '' } }
    })
    h.setLocal(remote1)
    const sources: FakeEventSource[] = []
    const sync = createBoardStoreSync(
      h.options({
        eventsPath: '/api/events?channel=draw-boards',
        eventKind: 'draw',
        actorId: 'actor-a',
        eventSourceFactory: (url) => {
          const source = new FakeEventSource(url)
          sources.push(source)
          return source
        },
      }),
    )
    await sync.hydrate()
    h.setLocal(store([board('b1', 'Local edit', '2026-01-04T00:00:00.000Z')]))
    sources[0].emit(
      'board',
      sseEvent(2, [board('b2', 'Remote new', '2026-01-03T00:00:00.000Z')], [], 'actor-b'),
    )
    await new Promise((resolve) => setTimeout(resolve, 10))
    const put = h.calls.filter((call) => call.method === 'PUT').at(-1)
    expect(put?.body?.baseRevision).toBe(2)
    expect(put?.body?.store.boards.find((item) => item.id === 'b1')?.title).toBe('Local edit')
    expect(put?.body?.store.boards.some((item) => item.id === 'b2')).toBe(true)
    expect(sync.revision()).toBe(3)
  })

  it('closes and reconnects SSE with the latest revision after an error', async () => {
    const remote = store([board('b1', 'B1', '2026-01-01T00:00:00.000Z')])
    const h = makeHarness((call) =>
      call.method === 'GET'
        ? { status: 200, body: { ok: true, exists: true, revision: 2, updatedAt: '', store: remote } }
        : { status: 200, body: { ok: true, revision: 3, updatedAt: '' } },
    )
    h.setLocal(remote)
    const sources: FakeEventSource[] = []
    const sync = createBoardStoreSync(
      h.options({
        eventsPath: '/api/events?channel=draw-boards',
        eventKind: 'draw',
        actorId: 'actor-a',
        reconnectDelayMs: 5,
        eventSourceFactory: (url) => {
          const source = new FakeEventSource(url)
          sources.push(source)
          return source
        },
      }),
    )
    await sync.hydrate()
    expect(sources).toHaveLength(1)
    sources[0].emit(
      'board',
      sseEvent(3, [board('b1', 'B1 v3', '2026-01-03T00:00:00.000Z')], [], 'actor-b'),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sync.revision()).toBe(3)
    sources[0].fail()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(sources).toHaveLength(2)
    expect(sources[1].url).toBe('/api/events?channel=draw-boards&since=3')
  })
})

class FakeEventSource implements BoardStoreEventSourceLike {
  url: string
  listeners = new Map<string, Array<(event: MessageEvent) => void>>()
  onerror: ((event: Event) => void) | null = null
  onopen: ((event: Event) => void) | null = null
  closed = false

  constructor(url: string) {
    this.url = url
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  close(): void {
    this.closed = true
  }

  emit(type: string, data: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data: JSON.stringify(data) } as MessageEvent)
    }
  }

  fail(): void {
    this.onerror?.(new Event('error'))
  }
}

function sseEvent(
  seq: number,
  boards: TestBoard[],
  removedBoardIds: string[] = [],
  actorId = 'other',
): BoardStoreEvent {
  return {
    kind: 'draw',
    seq,
    revision: seq,
    at: '2026-01-03T00:00:00.000Z',
    actorId,
    changes: { boards: [], nodes: [], edges: [], graphs: [], documentFields: [] },
    boards,
    removedBoardIds,
  }
}

function mergeTestStores(local: TestStore, remote: TestStore): TestStore {
  const remoteById = new Map(remote.boards.map((item) => [item.id, item]))
  const localIds = new Set(local.boards.map((item) => item.id))
  const boards: TestBoard[] = []
  for (const localBoard of local.boards) {
    const remoteBoard = remoteById.get(localBoard.id)
    if (!remoteBoard) {
      boards.push(localBoard)
      continue
    }
    const localKey = `${localBoard.updatedAt}\u0000${String(localBoard.revision).padStart(6, '0')}`
    const remoteKey = `${remoteBoard.updatedAt}\u0000${String(remoteBoard.revision).padStart(6, '0')}`
    boards.push(localKey >= remoteKey ? localBoard : remoteBoard)
  }
  for (const remoteBoard of remote.boards) {
    if (!localIds.has(remoteBoard.id)) boards.push(remoteBoard)
  }
  return {
    version: 1,
    boards,
    activeBoardId: boards.some((item) => item.id === local.activeBoardId)
      ? local.activeBoardId
      : remote.activeBoardId,
  }
}

describe('board store event patching', () => {
  it('replaces/deletes/creates boards and falls back when the active board is removed', () => {
    const local = store(
      [
        board('b1', 'B1', '2026-01-01T00:00:00.000Z'),
        board('b2', 'B2', '2026-01-01T00:00:00.000Z'),
      ],
      'b2',
    )
    const next = applyBoardStoreEvent(
      local,
      sseEvent(
        2,
        [board('b1', 'B1 updated', '2026-01-02T00:00:00.000Z'), board('b3', 'New', '2026-01-02T00:00:00.000Z')],
        ['b2'],
        'other',
      ),
    )
    expect(next?.boards.map((item) => item.id)).toEqual(['b1', 'b3'])
    expect(next?.boards[0].title).toBe('B1 updated')
    expect(next?.activeBoardId).toBe('b1')
    expect(
      applyBoardStoreEvent(local, { ...sseEvent(3, [], ['b1', 'b2']), boards: [] }),
    ).toBeNull()
  })
})

describe('board store merge functions', () => {
  it('merges Draw boards by updatedAt/revision and keeps the local active board', () => {
    const localBoard = { ...createEmptyDrawBoard([]), id: 'b1', title: 'Local newer' }
    localBoard.updatedAt = '2026-01-02T00:00:00.000Z'
    const remoteBoard = { ...createEmptyDrawBoard([]), id: 'b1', title: 'Remote older' }
    remoteBoard.updatedAt = '2026-01-01T00:00:00.000Z'
    const remoteNew = { ...createEmptyDrawBoard([]), id: 'b2', title: 'Remote only' }
    const local: DrawBoardsStore = { version: 1, boards: [localBoard], activeBoardId: 'b1' }
    const remote: DrawBoardsStore = {
      version: 1,
      boards: [remoteBoard, remoteNew],
      activeBoardId: 'b2',
    }
    const merged = mergeDrawBoardsStores(local, remote)
    expect(merged.boards.map((item) => item.id)).toEqual(['b1', 'b2'])
    expect(merged.boards[0].title).toBe('Local newer')
    expect(merged.activeBoardId).toBe('b1')
  })

  it('merges UILab boards by freshness and keeps the local active board', () => {
    const makeBoard = (id: string, title: string, updatedAt: string, revision = 1) => ({
      id,
      title,
      subtitle: '',
      revision,
      createdAt: updatedAt,
      updatedAt,
      items: [],
    })
    const local: UiLabStore = {
      version: 1,
      boards: [makeBoard('u1', 'Local', '2026-01-02T00:00:00.000Z')],
      activeBoardId: 'u1',
    }
    const remote: UiLabStore = {
      version: 1,
      boards: [
        makeBoard('u1', 'Remote old', '2026-01-01T00:00:00.000Z'),
        makeBoard('u2', 'Remote new', '2026-01-02T00:00:00.000Z'),
      ],
      activeBoardId: 'u2',
    }
    const merged = mergeUiLabStores(local, remote)
    expect(merged.boards.map((item) => item.id)).toEqual(['u1', 'u2'])
    expect(merged.boards[0].title).toBe('Local')
    expect(merged.activeBoardId).toBe('u1')
  })
})
