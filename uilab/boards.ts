import { normalizePreview } from './catalog'
import {
  canvasSlotPosition,
  nextCanvasPosition,
  normalizeCanvasCoord,
} from './layout'
import type {
  UiBoardItem,
  UiCatalog,
  UiComponentDef,
  UiLabBoard,
  UiLabStore,
} from './types'
import { UILAB_BOARDS_CHANGE_EVENT } from '../src/lib/board-store-sync'

export const UILAB_STORE_KEY = 'magichand.uilab-boards.v1'
export const MAX_BOARDS = 20
export const MAX_BOARD_ITEMS = 30
export const MAX_ITEM_HTML = 40_000
export const MAX_ITEM_CSS = 20_000
export const MAX_ITEM_TITLE = 120
export const MAX_ITEM_DESCRIPTION = 1000
const MAX_CAPTION = 240
const MAX_TAGS = 12
const MAX_NOTES = 8

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function asUiText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function asUiList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return []
  const list: string[] = []
  for (const entry of value) {
    const item = asUiText(entry, maxLength)
    if (item && !list.includes(item)) list.push(item)
    if (list.length >= maxItems) break
  }
  return list
}

export function uiNowIso(): string {
  return new Date().toISOString()
}

function randomToken(): string {
  const cryptoApi = globalThis.crypto
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID().replace(/-/g, '').slice(0, 10)
  }
  return Math.random().toString(36).slice(2, 12)
}

function makeId(prefix: string): string {
  return `${prefix}_${randomToken()}`
}

export function createCatalogItem(
  component: UiComponentDef,
  options: { id?: string; caption?: string; addedAt?: string; x?: number; y?: number } = {},
): UiBoardItem {
  const caption = asUiText(options.caption, MAX_CAPTION)
  const x = normalizeCanvasCoord(options.x)
  const y = normalizeCanvasCoord(options.y)
  return {
    id: options.id ?? makeId('item'),
    kind: 'catalog',
    componentId: component.id,
    title: component.name,
    category: component.category,
    tagline: component.tagline,
    description: component.description,
    tags: [...component.tags],
    tokens: [...component.tokens],
    source: component.source,
    notes: [...component.notes],
    ...(caption ? { caption } : {}),
    preview: { html: component.preview.html, css: component.preview.css },
    addedAt: options.addedAt ?? uiNowIso(),
    ...(x !== undefined ? { x } : {}),
    ...(y !== undefined ? { y } : {}),
  }
}

export interface NormalizeItemOptions {
  strict?: boolean
  id?: string
  addedAt?: string
}

/**
 * Normalize one board item. Catalog references refresh from the current
 * catalog snapshot, while composed components and demos keep their own HTML/CSS.
 */
export function normalizeUiItem(
  raw: unknown,
  catalog: UiCatalog,
  options: NormalizeItemOptions = {},
): UiBoardItem | null {
  const strict = options.strict === true
  const reject = (message: string): null => {
    if (strict) throw new Error(message)
    return null
  }
  if (!isRecord(raw)) return reject('item 必须是 JSON 对象')

  const rawId = options.id ?? asUiText(raw.id, 64)
  const addedAt = asUiText(raw.addedAt, 40) || options.addedAt || uiNowIso()
  const caption = asUiText(raw.caption, MAX_CAPTION)
  const rawX = normalizeCanvasCoord(raw.x)
  const rawY = normalizeCanvasCoord(raw.y)
  const componentId = asUiText(raw.componentId, 64)
  if (componentId) {
    const component = catalog.components.find((entry) => entry.id === componentId)
    if (!component) return reject(`未知组件 componentId: ${componentId}`)
    return createCatalogItem(component, {
      id: rawId || makeId('item'),
      ...(caption ? { caption } : {}),
      addedAt,
      ...(rawX !== undefined ? { x: rawX } : {}),
      ...(rawY !== undefined ? { y: rawY } : {}),
    })
  }

  const kindRaw = asUiText(raw.kind, 20)
  const kind: UiBoardItem['kind'] = kindRaw === 'demo' ? 'demo' : 'component'
  const title = asUiText(raw.title, MAX_ITEM_TITLE)
  if (!title) return reject('new item requires title')
  const preview = normalizePreview(raw.preview)
  if (!preview) return reject(`${title}: preview.html must be a non-empty string within size limits`)
  if (preview.html.length > MAX_ITEM_HTML || preview.css.length > MAX_ITEM_CSS) {
    return reject(`${title}: preview is too large (html <= ${MAX_ITEM_HTML}, css <= ${MAX_ITEM_CSS})`)
  }
  const description = asUiText(raw.description, MAX_ITEM_DESCRIPTION)
  const notes = asUiList(raw.notes, MAX_NOTES, 320)
  return {
    id: rawId || makeId('item'),
    kind,
    title,
    category: asUiText(raw.category, 40) || (kind === 'demo' ? 'HTML Demo' : 'Composed'),
    tagline: asUiText(raw.tagline, 180) || description.slice(0, 180),
    description,
    tags: asUiList(raw.tags, MAX_TAGS, 32),
    tokens: asUiList(raw.tokens, 16, 48),
    source: asUiText(raw.source, 240) || (kind === 'demo' ? 'UILab · HTML demo' : 'UILab · composed component'),
    notes,
    ...(caption ? { caption } : {}),
    preview,
    addedAt,
    ...(rawX !== undefined ? { x: rawX } : {}),
    ...(rawY !== undefined ? { y: rawY } : {}),
  }
}

export function normalizeUiBoard(raw: unknown, catalog: UiCatalog): UiLabBoard | null {
  if (!isRecord(raw)) return null
  const id = asUiText(raw.id, 64)
  if (!id) return null
  const items: UiBoardItem[] = []
  const seen = new Set<string>()
  if (Array.isArray(raw.items)) {
    for (const entry of raw.items.slice(0, MAX_BOARD_ITEMS)) {
      const item = normalizeUiItem(entry, catalog)
      if (!item) continue
      if (seen.has(item.id)) item.id = makeId('item')
      if (item.x === undefined || item.y === undefined) {
        const position = canvasSlotPosition(items.length)
        item.x = position.x
        item.y = position.y
      }
      seen.add(item.id)
      items.push(item)
    }
  }
  const lastAgentSource = isRecord(raw.lastAgent) ? raw.lastAgent : null
  const lastAgent = lastAgentSource
    ? {
        prompt: asUiText(lastAgentSource.prompt, 4000),
        summary: asUiText(lastAgentSource.summary, 400) || '已更新 Board',
        at: asUiText(lastAgentSource.at, 40) || uiNowIso(),
      }
    : undefined
  const sessionId = asUiText(raw.sessionId, 80)
  return {
    id,
    title: asUiText(raw.title, MAX_ITEM_TITLE) || '未命名 Board',
    subtitle: asUiText(raw.subtitle, 200),
    revision: Number.isFinite(Number(raw.revision)) && Number(raw.revision) >= 1
      ? Math.floor(Number(raw.revision))
      : 1,
    createdAt: asUiText(raw.createdAt, 40) || uiNowIso(),
    updatedAt: asUiText(raw.updatedAt, 40) || uiNowIso(),
    items,
    ...(sessionId ? { sessionId } : {}),
    ...(lastAgent ? { lastAgent } : {}),
  }
}

export function createUiBoard(boards: UiLabBoard[], title?: string, subtitle = ''): UiLabBoard {
  const now = uiNowIso()
  return {
    id: makeId('lab'),
    title: asUiText(title, MAX_ITEM_TITLE) || `Board ${boards.length + 1}`,
    subtitle: asUiText(subtitle, 200),
    revision: 1,
    createdAt: now,
    updatedAt: now,
    items: [],
  }
}

/** First-run store: one showcase board containing the synced external catalog. */
export function createSeededStore(catalog: UiCatalog): UiLabStore {
  const now = uiNowIso()
  const firstBoard: UiLabBoard = {
    id: 'lab_magic_hand_highlights',
    title: 'Magic Hand · Design Highlights',
    subtitle: 'Curated UI language · synced from ui-component-skill',
    revision: 1,
    createdAt: now,
    updatedAt: now,
    items: catalog.components.map((component, index) => {
      const position = canvasSlotPosition(index)
      return createCatalogItem(component, {
        id: `seed-${component.id}`,
        addedAt: now,
        x: position.x,
        y: position.y,
      })
    }),
  }
  return { version: 1, boards: [firstBoard], activeBoardId: firstBoard.id }
}

export function normalizeUiLabStore(raw: unknown, catalog: UiCatalog): UiLabStore {
  if (!isRecord(raw) || !Array.isArray(raw.boards)) return createSeededStore(catalog)
  const boards: UiLabBoard[] = []
  const ids = new Set<string>()
  for (const entry of raw.boards.slice(0, MAX_BOARDS)) {
    const board = normalizeUiBoard(entry, catalog)
    if (!board || ids.has(board.id)) continue
    ids.add(board.id)
    boards.push(board)
  }
  if (boards.length === 0) return createSeededStore(catalog)
  const activeRequested = asUiText(raw.activeBoardId, 64)
  const activeBoardId = boards.find((board) => board.id === activeRequested)?.id ?? boards[0].id
  return { version: 1, boards, activeBoardId }
}

export function readUiLabStore(catalog: UiCatalog): UiLabStore {
  if (typeof window === 'undefined') return createSeededStore(catalog)
  try {
    const raw = window.localStorage.getItem(UILAB_STORE_KEY)
    if (!raw) return createSeededStore(catalog)
    return normalizeUiLabStore(JSON.parse(raw), catalog)
  } catch {
    return createSeededStore(catalog)
  }
}

export function persistUiLabStore(store: UiLabStore): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(UILAB_STORE_KEY, JSON.stringify(store))
    if (typeof window.dispatchEvent === 'function' && typeof Event === 'function') {
      window.dispatchEvent(new Event(UILAB_BOARDS_CHANGE_EVENT))
    }
  } catch {
    // Storage can be full or disabled; the in-memory board still works.
  }
}

function uiBoardFreshness(board: UiLabBoard): string {
  return `${board.updatedAt || ''}\u0000${String(board.revision).padStart(6, '0')}`
}

/**
 * Merge local + server UILab board lists per board id (newer updatedAt wins,
 * revision breaks ties, identical metadata prefers local content). The active
 * board stays local while it still exists.
 */
export function mergeUiLabStores(local: UiLabStore, remote: UiLabStore): UiLabStore {
  const remoteById = new Map(remote.boards.map((board) => [board.id, board]))
  const localIds = new Set(local.boards.map((board) => board.id))
  const boards: UiLabBoard[] = []
  for (const localBoard of local.boards) {
    const remoteBoard = remoteById.get(localBoard.id)
    if (!remoteBoard) {
      boards.push(localBoard)
      continue
    }
    const localKey = uiBoardFreshness(localBoard)
    const remoteKey = uiBoardFreshness(remoteBoard)
    if (localKey === remoteKey) {
      boards.push(JSON.stringify(localBoard) === JSON.stringify(remoteBoard) ? remoteBoard : localBoard)
    } else {
      boards.push(localKey > remoteKey ? localBoard : remoteBoard)
    }
  }
  for (const remoteBoard of remote.boards) {
    if (!localIds.has(remoteBoard.id)) boards.push(remoteBoard)
  }
  if (boards.length === 0) return remote
  const activeBoardId = boards.some((board) => board.id === local.activeBoardId)
    ? local.activeBoardId
    : boards.some((board) => board.id === remote.activeBoardId)
      ? remote.activeBoardId
      : boards[0].id
  return { version: 1, boards, activeBoardId }
}

export function activeUiBoard(store: UiLabStore): UiLabBoard {
  return store.boards.find((board) => board.id === store.activeBoardId) ?? store.boards[0]
}

export function updateUiBoardInStore(store: UiLabStore, board: UiLabBoard): UiLabStore {
  if (!store.boards.some((entry) => entry.id === board.id)) return store
  return {
    ...store,
    boards: store.boards.map((entry) => (entry.id === board.id ? board : entry)),
  }
}

export function selectUiBoard(store: UiLabStore, boardId: string): UiLabStore {
  if (!store.boards.some((board) => board.id === boardId)) return store
  return { ...store, activeBoardId: boardId }
}

export function addUiBoard(store: UiLabStore): { store: UiLabStore; board: UiLabBoard } {
  if (store.boards.length >= MAX_BOARDS) throw new Error(`最多 ${MAX_BOARDS} 个 board。`)
  const board = createUiBoard(store.boards)
  return {
    board,
    store: {
      ...store,
      boards: [...store.boards, board],
      activeBoardId: board.id,
    },
  }
}

export function removeUiBoard(store: UiLabStore, boardId: string): UiLabStore {
  if (store.boards.length <= 1) throw new Error('至少保留一个 board。')
  if (!store.boards.some((board) => board.id === boardId)) return store
  const boards = store.boards.filter((board) => board.id !== boardId)
  const activeBoardId = boards.some((board) => board.id === store.activeBoardId)
    ? store.activeBoardId
    : boards[0].id
  return { ...store, boards, activeBoardId }
}

export function withBoardBump(board: UiLabBoard, patch: Partial<UiLabBoard>): UiLabBoard {
  return {
    ...board,
    ...patch,
    updatedAt: uiNowIso(),
    revision: Math.max(1, board.revision) + 1,
  }
}

export function addCatalogItemToBoard(
  board: UiLabBoard,
  catalog: UiCatalog,
  componentId: string,
  caption?: string,
): { board: UiLabBoard; item: UiBoardItem } {
  const component = catalog.components.find((entry) => entry.id === componentId)
  if (!component) throw new Error(`未知组件: ${componentId}`)
  if (board.items.length >= MAX_BOARD_ITEMS) throw new Error(`一个 board 最多 ${MAX_BOARD_ITEMS} 个 item。`)
  const position = nextCanvasPosition(board.items)
  const item = createCatalogItem(component, {
    ...(caption?.trim() ? { caption } : {}),
    x: position.x,
    y: position.y,
  })
  return { board: withBoardBump(board, { items: [...board.items, item] }), item }
}

export function removeBoardItem(board: UiLabBoard, itemId: string): UiLabBoard {
  if (!board.items.some((item) => item.id === itemId)) return board
  return withBoardBump(board, { items: board.items.filter((item) => item.id !== itemId) })
}

export function updateUiBoardSessionId(board: UiLabBoard, sessionId: string): UiLabBoard {
  return { ...board, sessionId }
}

export function moveBoardItem(board: UiLabBoard, itemId: string, x: number, y: number): UiLabBoard {
  const nextX = normalizeCanvasCoord(x)
  const nextY = normalizeCanvasCoord(y)
  if (nextX === undefined || nextY === undefined) return board
  if (!board.items.some((item) => item.id === itemId)) return board
  let changed = false
  const items = board.items.map((item) => {
    if (item.id !== itemId) return item
    if (item.x === nextX && item.y === nextY) return item
    changed = true
    return { ...item, x: nextX, y: nextY }
  })
  return changed ? withBoardBump(board, { items }) : board
}
