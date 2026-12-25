import {
  UILAB_STORE_KEY,
  mergeUiLabStores,
  normalizeUiLabStore,
  readUiLabStore,
} from './boards'
import type { UiCatalog, UiLabStore } from './types'
import {
  UILAB_BOARDS_CHANGE_EVENT,
  boardsSyncSnapshot,
  createBoardStoreSync,
  keepLocalActive,
} from '../src/lib/board-store-sync'

export function hasStoredUiLabBoards(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(UILAB_STORE_KEY) !== null
  } catch {
    return false
  }
}

function isStoreShape(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
  const source = raw as { boards?: unknown }
  return Array.isArray(source.boards) && source.boards.length > 0
}

function writeLocalUiLabStore(store: UiLabStore): void {
  try {
    window.localStorage.setItem(UILAB_STORE_KEY, JSON.stringify(store))
  } catch {
    // Storage can be full/disabled; the in-memory UI still has the adopted store.
  }
}

/**
 * Start server-filesystem persistence for /UILab boards. `hadLocalAtStart`
 * must be captured before UILabApp's mount effect seeds localStorage on a
 * fresh browser, so the server file is adopted instead of uploading seeds.
 */
export function startUiLabBoardSync(
  catalog: UiCatalog,
  hadLocalAtStart: boolean,
  onAdopt: (store: UiLabStore) => void,
): () => void {
  const sync = createBoardStoreSync<UiLabStore>({
    apiPath: '/api/uilab/boards',
    // Shares /api/events (existing proxy SSE location, buffering off + auth gate).
    eventsPath: '/api/events?channel=uilab-boards',
    eventKind: 'uilab',
    changeEvent: UILAB_BOARDS_CHANGE_EVENT,
    hadLocalAtStart,
    normalize: (raw) => (isStoreShape(raw) ? normalizeUiLabStore(raw, catalog) : null),
    readLocal: () => readUiLabStore(catalog),
    writeLocal: writeLocalUiLabStore,
    adopt: onAdopt,
    merge: (local, remote) => mergeUiLabStores(local, remote),
    preserveActive: (local, incoming) => keepLocalActive(local, incoming),
    snapshot: (store) => boardsSyncSnapshot(store),
  })
  return sync.start()
}
