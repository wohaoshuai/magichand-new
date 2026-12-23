import type { ForestState } from '../../shared/types'

/** A Cohub chat offered by the bridge as a source for a forked tree. */
export interface ExternalChatSummary {
  id: string
  title: string
  updatedAt?: string | null
  active?: boolean
}

export interface ExternalChatList {
  supported: boolean
  sessions: ExternalChatSummary[]
}

/** One model offered by a Cohub / platform adapter. */
export interface ExternalModelSummary {
  id: string
  provider: string
  name?: string
  contextWindow?: number
  reasoning?: boolean
  input?: string[]
  cost?: Record<string, number | null>
}

export interface ModelPreset {
  id: string
  label: string
  hint: string
  provider: string
  model: string
}

export interface ModelSettingsResponse {
  supported: boolean
  provider: string
  model: string
  presets: ModelPreset[]
  models: ExternalModelSummary[]
}

export interface ModelSelectionResponse {
  provider: string
  model: string
  state: ForestState
}
