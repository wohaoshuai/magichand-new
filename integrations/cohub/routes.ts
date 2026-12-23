import type { Router } from 'express'
import type { ExternalChatList, ExternalChatSummary, ExternalModelSummary,
  ModelSelectionResponse, ModelSettingsResponse } from './types'
import type { ImportSessionResponse } from '../../shared/types'
import type { IntegrationHost } from '../../server/integration'
import { HttpError, type ForestStore } from '../../server/store'
import { normalizeCohubChatRef } from './cohub-link'
import { readCohubIdentity } from './cohub-identity'
import { MODEL_PRESETS, resolveModelChoice, writeModelPreference } from './model-settings'

export function registerRoutes(app: Router, store: ForestStore, { request: rpc, storeDir }: IntegrationHost) {
  let catalog: { at: number; models: ExternalModelSummary[] } | undefined
  async function loadModelCatalog() {
    if (catalog && Date.now() - catalog.at < 60_000) return catalog.models
    const result = await rpc<{ models?: ExternalModelSummary[] }>('model/list', {}, 60_000)
    const models = Array.isArray(result?.models) ? result.models : []
    catalog = { at: Date.now(), models }
    return models
  }

  app.get('/api/cohub', (request, response) => {
    response.set('Cache-Control', 'no-store')
    const identity = readCohubIdentity(storeDir, { mode: 'live' })
    const tree = store.state.sessions.find(s => s.id === request.query.tree)
    const allowed = new Set<string>()
    if (tree) {
      allowed.add(tree.dshSessionId)
      for (const node of store.state.nodes) {
        if (node.sessionId === tree.id && node.execDshSessionId) allowed.add(node.execDshSessionId)
      }
    }
    const entries = Object.entries(identity.chats).filter(([id]) => allowed.has(id))
    const chatIds = new Set(entries.map(([, entry]) => entry.cohubId))
    const chats = Object.fromEntries(entries.map(([id, entry]) => {
      const { cohubId, title, turnId, lastTurnAt, forkedFrom } = entry
      return [id, { cohubId, title, turnId, lastTurnAt,
        forkedFrom: forkedFrom && chatIds.has(forkedFrom.cohubId)
          ? { cohubId: forkedFrom.cohubId, turnId: forkedFrom.turnId } : undefined,
      }]
    }))
    const { bridge, spaceId, mapFile, updatedAt, chatCount, forkCount } = identity
    response.json({ bridge, spaceId, mapFile, updatedAt, chatCount, forkCount, chats })
  })

  /** Cohub models available for the next turn, plus the two quick presets. */
  app.get('/api/models', async (_request, response, next) => {
    try {
      let models: ExternalModelSummary[] = []
      try {
        models = await loadModelCatalog()
      } catch {
        console.warn('[magichand] could not list Cohub models')
      }
      if (models.length === 0) {
        models = MODEL_PRESETS.map((preset) => ({
          id: preset.model,
          provider: preset.provider,
          name: preset.model,
        }))
      }
      const reply: ModelSettingsResponse = {
        supported: true,
        provider: store.state.runtime.provider,
        model: store.state.runtime.model,
        presets: MODEL_PRESETS,
        models,
      }
      response.json(reply)
    } catch (error) {
      next(error)
    }
  })

  /** Switch the model used by subsequent prompts (and remember it on restart). */
  app.post('/api/models', async (request, response, next) => {
    try {
      const body = (request.body ?? {}) as {
        preset?: unknown
        model?: unknown
        provider?: unknown
      }
      const wantsPreset = typeof body.preset === 'string' && body.preset.trim().length > 0
      let models: ExternalModelSummary[] = []
      if (!wantsPreset) {
        try {
          models = await loadModelCatalog()
        } catch {
          console.warn('[magichand] could not list Cohub models')
        }
      }
      const selection = resolveModelChoice(body, models)
      if (!selection) {
        throw new HttpError(
          400,
          wantsPreset ? 'Unknown model preset.' : 'Choose a model from the available list.',
        )
      }
      writeModelPreference(storeDir, selection)
      if (
        store.state.runtime.provider !== selection.provider ||
        store.state.runtime.model !== selection.model
      ) {
        store.setRuntime({ provider: selection.provider, model: selection.model })
      }
      const reply: ModelSelectionResponse = {
        provider: selection.provider,
        model: selection.model,
        state: store.state,
      }
      response.json(reply)
    } catch (error) {
      next(error)
    }
  })

  /** Recent Cohub chats that can be forked into a new Magic Hand tree. */
  app.get('/api/cohub/sessions', async (_request, response, next) => {
    response.set('Cache-Control', 'no-store')
    try {
      const result = await rpc<{ sessions?: ExternalChatSummary[] }>('session/listExternal', {}, 45_000)
      const sessions = Array.isArray(result?.sessions) ? result.sessions : []
      const reply: ExternalChatList = { supported: true, sessions }
      response.json(reply)
    } catch (error) {
      next(error)
    }
  })

  /** Fork an existing Cohub chat at its latest settled turn into a new tree. */
  app.post('/api/sessions/import', async (request, response, next) => {
    try {
      const body = (request.body ?? {}) as { chat?: unknown; title?: unknown }
      const cohubId = normalizeCohubChatRef(typeof body.chat === 'string' ? body.chat : '')
      if (!cohubId) throw new HttpError(400, 'Paste a Cohub chat link or chat id.')
      const requestedTitle =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 120)
          : undefined
      const imported = await rpc<{ dshSessionId: string; title: string; source: { title: string } }>('session/import', {
        cohubId,
        ...(requestedTitle ? { title: requestedTitle } : {}),
      }, 120_000)
      const { session } = store.importSession({
        dshSessionId: imported.dshSessionId,
        title: imported.title || imported.source.title,
      })
      const reply: ImportSessionResponse = { session, state: store.state }
      response.status(201).json(reply)
    } catch (error) {
      next(error)
    }
  })
}
