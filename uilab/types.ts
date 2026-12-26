/** Shared types for the standalone /UILab component board product. */

export interface UiPreview {
  html: string
  css: string
}

export interface UiComponentDef {
  id: string
  name: string
  category: string
  tagline: string
  description: string
  tags: string[]
  tokens: string[]
  source: string
  notes: string[]
  preview: UiPreview
}

export interface UiCatalog {
  schemaVersion: number
  name: string
  repo: string
  description: string
  updatedAt: string
  baseCss: string
  components: UiComponentDef[]
}

export type UiBoardItemKind = 'catalog' | 'component' | 'demo'

export interface UiBoardItem {
  id: string
  kind: UiBoardItemKind
  /** Present for items that reference a component in the external catalog. */
  componentId?: string
  title: string
  category: string
  tagline: string
  description: string
  tags: string[]
  tokens: string[]
  source: string
  notes: string[]
  /** Optional board-specific note supplied when placing or composing the item. */
  caption?: string
  preview: UiPreview
  addedAt: string
  /** Infinite-canvas position in base world units (scaled by the UI scale). */
  x?: number
  y?: number
}

export interface UiBoardLastAgent {
  prompt: string
  summary: string
  at: string
}

export interface UiLabBoard {
  id: string
  title: string
  subtitle: string
  revision: number
  createdAt: string
  updatedAt: string
  items: UiBoardItem[]
  sessionId?: string
  lastAgent?: UiBoardLastAgent
}

export interface UiLabStore {
  version: 1
  boards: UiLabBoard[]
  activeBoardId: string
}

export interface UiLabAgentProgress {
  status: 'queued' | 'running'
  detail?: string
}

export interface UiLabAgentSuccess {
  board: UiLabBoard
  summary: string
  sessionId: string
}

export interface UiLabAgentOutput {
  title?: string
  subtitle?: string
  add?: unknown[]
  remove?: string[]
  /** Optional full replacement; canonical edits use add/remove. */
  items?: unknown[]
}

export interface UiLabAgentReply {
  output: UiLabAgentOutput
  summary?: string
}
