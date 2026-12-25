/**
 * Client-side bridge between a browser product Board store (localStorage) and
 * the server filesystem boards API (`GET/PUT /api/<kind>/boards`).
 *
 * - localStorage stays the instant cache and offline fallback.
 * - First hydration uploads local-only boards when the server file is missing.
 * - Local edits are PUT with the last server revision (optimistic concurrency).
 * - On HTTP 409 conflicts the local and server boards merge per board, then retry.
 * - Polling (`?since=<revision>`) adopts changes from other devices/tabs.
 *
 * The activeBoardId is treated as a per-device UI preference: it is stored
 * with the file but never marks a store dirty and is preserved locally when
 * remote boards are adopted.
 */

export interface BoardStoreEnvelope<T> {
  exists: boolean
  revision: number
  updatedAt: string | null
  store: T | null
}

export interface BoardStoreLike {
  version?: unknown
  boards: Array<{ id: string }>
  activeBoardId: string
}

export interface BoardStoreSyncOptions<T> {
  apiPath: string
  /** Normalizes a server store payload; return null to reject malformed data. */
  normalize: (raw: unknown) => T | null
  /** Reads and normalizes the current local store (localStorage cache). */
  readLocal: () => T
  /** Writes the local cache without triggering a change notification. */
  writeLocal: (store: T) => void
  /** Applies a store to live UI state after it was written locally. */
  adopt: (store: T) => void
  merge?: (local: T, remote: T) => T
  preserveActive?: (local: T, incoming: T) => T
  /** Stable comparison of synced content (volatile prefs like active board excluded). */
  snapshot?: (store: T) => string
  /** Whether this browser already had real local boards before the app mounted. */
  hadLocalAtStart: boolean
  /** Local-change event dispatched by the app's persist function. */
  changeEvent?: string
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>
  pollIntervalMs?: number
  saveDebounceMs?: number
  retryDelayMs?: number
}

export interface BoardStoreSyncController {
  hydrate: () => Promise<void>
  flush: () => Promise<void>
  poll: () => Promise<void>
  start: () => () => void
  revision: () => number
  isHydrated: () => boolean
}

export const DRAW_BOARDS_CHANGE_EVENT = 'magichand:draw-boards-change'
export const UILAB_BOARDS_CHANGE_EVENT = 'magichand:uilab-boards-change'

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Compare content that should sync, ignoring activeBoardId (per-device preference). */
export function boardsSyncSnapshot(store: BoardStoreLike): string {
  return JSON.stringify({ version: store.version ?? 1, boards: store.boards })
}

/** Keep the current device's active board when it still exists after a merge. */
export function keepLocalActive<T extends BoardStoreLike>(local: T, incoming: T): T {
  if (
    local.activeBoardId !== incoming.activeBoardId &&
    incoming.boards.some((board) => board.id === local.activeBoardId)
  ) {
    return { ...incoming, activeBoardId: local.activeBoardId }
  }
  return incoming
}

function parseEnvelope<T>(data: unknown): BoardStoreEnvelope<T> | null {
  if (!isRecord(data) || typeof data.exists !== 'boolean') return null
  const revision = typeof data.revision === 'number' && Number.isFinite(data.revision)
    ? Math.max(0, Math.floor(data.revision))
    : 0
  const updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : null
  return { exists: data.exists, revision, updatedAt, store: data.store as T | null }
}

export function createBoardStoreSync<T>(
  options: BoardStoreSyncOptions<T>,
): BoardStoreSyncController {
  const fetchImpl: (input: string, init?: RequestInit) => Promise<Response> =
    options.fetchImpl ?? ((input, init) => fetch(input, init))
  const snapshot = options.snapshot ?? ((store: T) => JSON.stringify(store))
  const pollIntervalMs = options.pollIntervalMs ?? 2000
  const saveDebounceMs = options.saveDebounceMs ?? 200
  const retryDelayMs = options.retryDelayMs ?? 3000

  let revision = 0
  let lastSyncedSnapshot: string | null = null
  let hydrated = false
  let stopped = false
  let retryAfter = 0
  let flushTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let activeFlush: Promise<void> | null = null
  let activeHydrate: Promise<void> | null = null

  function remoteUrl(since?: number): string {
    return since === undefined ? options.apiPath : `${options.apiPath}?since=${since}`
  }

  function backoff(ms: number): void {
    retryAfter = Date.now() + ms
  }

  async function readJson(response: Response): Promise<unknown> {
    try {
      return await response.json()
    } catch {
      return null
    }
  }

  async function flushInternal(attempt = 0): Promise<void> {
    if (stopped || !hydrated) return
    const local = options.readLocal()
    const localSnapshot = snapshot(local)
    if (localSnapshot === lastSyncedSnapshot) return
    let response: Response
    try {
      response = await fetchImpl(options.apiPath, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: local, baseRevision: revision }),
      })
    } catch {
      backoff(retryDelayMs)
      return
    }
    if (response.status === 404) {
      backoff(15000)
      return
    }
    const data = await readJson(response)
    if (response.status === 409 && attempt < 2 && isRecord(data)) {
      const conflictRevision =
        typeof data.revision === 'number' && Number.isFinite(data.revision)
          ? Math.max(0, Math.floor(data.revision))
          : revision
      const remote = data.store != null ? options.normalize(data.store) : null
      if (!remote) return
      const remoteSnapshot = snapshot(remote)
      let merged = options.merge ? options.merge(local, remote) : local
      if (options.preserveActive) merged = options.preserveActive(local, merged)
      revision = conflictRevision
      lastSyncedSnapshot = remoteSnapshot
      if (snapshot(merged) === remoteSnapshot) {
        const next = options.preserveActive ? options.preserveActive(local, remote) : remote
        lastSyncedSnapshot = snapshot(next)
        options.writeLocal(next)
        options.adopt(next)
        return
      }
      options.writeLocal(merged)
      options.adopt(merged)
      return flushInternal(attempt + 1)
    }
    if (!response.ok || !isRecord(data)) {
      if (response.status >= 400 && response.status < 500) backoff(15000)
      return
    }
    retryAfter = 0
    revision =
      typeof data.revision === 'number' && Number.isFinite(data.revision)
        ? Math.max(revision + 1, Math.floor(data.revision))
        : revision + 1
    lastSyncedSnapshot = localSnapshot
    // Local may have changed while the request was in flight.
    if (snapshot(options.readLocal()) !== localSnapshot) scheduleFlush()
  }

  function flush(): Promise<void> {
    if (activeFlush) return activeFlush
    activeFlush = flushInternal()
      .catch(() => {
        // Sync is best-effort; localStorage remains the fallback.
      })
      .finally(() => {
        activeFlush = null
      })
    return activeFlush
  }

  async function hydrateInternal(): Promise<void> {
    if (stopped || hydrated) return
    let response: Response
    try {
      response = await fetchImpl(remoteUrl(), { credentials: 'same-origin' })
    } catch {
      backoff(retryDelayMs)
      return
    }
    if (response.status === 404) {
      backoff(15000)
      return
    }
    const data = await readJson(response)
    const envelope = parseEnvelope<T>(data)
    if (!response.ok || !envelope) {
      backoff(retryDelayMs)
      return
    }
    retryAfter = 0
    if (!envelope.exists) {
      // First device to reach the new filesystem store: migrate local boards.
      revision = 0
      lastSyncedSnapshot = null
      hydrated = true
      await flush()
      return
    }
    const remote = envelope.store != null ? options.normalize(envelope.store) : null
    if (!remote) return
    revision = envelope.revision
    if (!options.hadLocalAtStart) {
      // Fresh browser/device: the server file is authoritative.
      lastSyncedSnapshot = snapshot(remote)
      hydrated = true
      options.writeLocal(remote)
      options.adopt(remote)
      return
    }
    const local = options.readLocal()
    let next = options.merge ? options.merge(local, remote) : remote
    if (options.preserveActive) next = options.preserveActive(local, next)
    const remoteSnapshot = snapshot(remote)
    const nextSnapshot = snapshot(next)
    lastSyncedSnapshot = remoteSnapshot
    hydrated = true
    options.writeLocal(next)
    options.adopt(next)
    if (nextSnapshot !== remoteSnapshot) await flush()
  }

  function hydrate(): Promise<void> {
    if (activeHydrate) return activeHydrate
    if (hydrated || stopped) return Promise.resolve()
    activeHydrate = hydrateInternal()
      .catch(() => {
        // Leave hydrated=false so the next tick retries.
      })
      .finally(() => {
        activeHydrate = null
      })
    return activeHydrate
  }

  async function pollInternal(): Promise<void> {
    if (stopped || !hydrated) return
    if (typeof document !== 'undefined' && document.hidden) return
    let response: Response
    try {
      response = await fetchImpl(remoteUrl(revision), { credentials: 'same-origin' })
    } catch {
      backoff(retryDelayMs)
      return
    }
    if (response.status === 404) {
      backoff(15000)
      return
    }
    if (!response.ok) return
    const envelope = parseEnvelope<T>(await readJson(response))
    if (!envelope || !envelope.exists) return
    if (envelope.revision <= revision) return
    if (envelope.store == null) {
      revision = envelope.revision
      return
    }
    const remote = options.normalize(envelope.store)
    if (!remote) return
    const remoteSnapshot = snapshot(remote)
    const local = options.readLocal()
    const localSnapshot = snapshot(local)
    const hasPendingLocal = localSnapshot !== lastSyncedSnapshot
    revision = envelope.revision
    if (!hasPendingLocal) {
      lastSyncedSnapshot = remoteSnapshot
      if (remoteSnapshot === localSnapshot) return
      const next = options.preserveActive ? options.preserveActive(local, remote) : remote
      options.writeLocal(next)
      options.adopt(next)
      return
    }
    // Keep pending local edits while folding in the newer remote store.
    let merged = options.merge ? options.merge(local, remote) : local
    if (options.preserveActive) merged = options.preserveActive(local, merged)
    lastSyncedSnapshot = remoteSnapshot
    if (snapshot(merged) === remoteSnapshot) {
      const next = options.preserveActive ? options.preserveActive(local, remote) : remote
      lastSyncedSnapshot = snapshot(next)
      options.writeLocal(next)
      options.adopt(next)
      return
    }
    options.writeLocal(merged)
    options.adopt(merged)
    await flush()
  }

  function poll(): Promise<void> {
    return pollInternal().catch(() => {})
  }

  function scheduleFlush(): void {
    if (stopped) return
    if (flushTimer !== null) clearTimeout(flushTimer)
    flushTimer = setTimeout(() => {
      flushTimer = null
      void flush()
    }, saveDebounceMs)
  }

  async function tick(): Promise<void> {
    if (stopped) return
    if (Date.now() < retryAfter) return
    if (!hydrated) {
      await hydrate()
      return
    }
    await flush()
    await poll()
  }

  function wake(): void {
    if (stopped) return
    retryAfter = 0
    if (typeof document !== 'undefined' && document.hidden) return
    void hydrate()
      .then(() => tick())
      .catch(() => {})
  }

  function onVisibility(): void {
    if (typeof document !== 'undefined' && !document.hidden) wake()
  }

  function onPageHide(): void {
    if (!stopped) void flush()
  }

  function start(): () => void {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', wake)
      window.addEventListener('focus', wake)
      window.addEventListener('pagehide', onPageHide)
      if (options.changeEvent) window.addEventListener(options.changeEvent, scheduleFlush)
      document.addEventListener('visibilitychange', onVisibility)
    }
    void hydrate()
    pollTimer = setInterval(() => {
      void tick()
    }, pollIntervalMs)
    return () => {
      stopped = true
      if (flushTimer !== null) clearTimeout(flushTimer)
      if (pollTimer !== null) clearInterval(pollTimer)
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', wake)
        window.removeEventListener('focus', wake)
        window.removeEventListener('pagehide', onPageHide)
        if (options.changeEvent) window.removeEventListener(options.changeEvent, scheduleFlush)
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility)
      }
    }
  }

  return {
    hydrate,
    flush,
    poll,
    start,
    revision: () => revision,
    isHydrated: () => hydrated,
  }
}
