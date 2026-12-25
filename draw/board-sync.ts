import {
  DRAW_BOARDS_STORAGE_KEY,
  mergeDrawBoardsStores,
  normalizeDrawBoardsStore,
  readDrawBoardsStore,
  type DrawBoardsStore,
} from './boards'
import {
  DRAW_BOARDS_CHANGE_EVENT,
  boardsSyncSnapshot,
  createBoardStoreSync,
  keepLocalActive,
} from '../src/lib/board-store-sync'

export function hasStoredDrawBoards(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(DRAW_BOARDS_STORAGE_KEY) !== null
  } catch {
    return false
  }
}

function isStoreShape(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
  const source = raw as { boards?: unknown }
  return Array.isArray(source.boards) && source.boards.length > 0
}

function writeLocalDrawStore(store: DrawBoardsStore): void {
  try {
    window.localStorage.setItem(DRAW_BOARDS_STORAGE_KEY, JSON.stringify(store))
  } catch {
    // Storage can be full/disabled; the in-memory UI still has the adopted store.
  }
}

/**
 * Let DrawApp's existing `storage` event handler adopt a server store written
 * to localStorage (it keeps the local active board and animates CRUD deltas).
 */
function notifyDrawStoreAdopted(store: DrawBoardsStore): void {
  const newValue = JSON.stringify(store)
  try {
    window.dispatchEvent(new StorageEvent('storage', { key: DRAW_BOARDS_STORAGE_KEY, newValue }))
    return
  } catch {
    // Older engines may not allow constructing StorageEvent; fall back below.
  }
  try {
    const event = new Event('storage')
    Object.defineProperties(event, {
      key: { value: DRAW_BOARDS_STORAGE_KEY },
      newValue: { value: newValue },
    })
    window.dispatchEvent(event)
  } catch {
    // No storage listener support (e.g. tests); local cache is still updated.
  }
}

/**
 * Start server-filesystem persistence for /draw boards. `hadLocalAtStart`
 * must reflect whether localStorage already had boards before the app mounted
 * (fresh devices must adopt the server file instead of uploading seeds).
 */
export function startDrawBoardSync(hadLocalAtStart: boolean = hasStoredDrawBoards()): () => void {
  const sync = createBoardStoreSync<DrawBoardsStore>({
    apiPath: '/api/draw/boards',
    // Shares /api/events (existing proxy SSE location, buffering off + auth gate).
    eventsPath: '/api/events?channel=draw-boards',
    eventKind: 'draw',
    changeEvent: DRAW_BOARDS_CHANGE_EVENT,
    hadLocalAtStart,
    normalize: (raw) => (isStoreShape(raw) ? normalizeDrawBoardsStore(raw) : null),
    readLocal: () => readDrawBoardsStore(),
    writeLocal: writeLocalDrawStore,
    adopt: notifyDrawStoreAdopted,
    merge: (local, remote) => mergeDrawBoardsStores(local, remote),
    preserveActive: (local, incoming) => keepLocalActive(local, incoming),
    snapshot: (store) => boardsSyncSnapshot(store),
  })
  return sync.start()
}
