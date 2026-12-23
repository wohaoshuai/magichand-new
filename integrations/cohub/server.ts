import type { HistoricalTurnCost, IntegrationFactory, SessionSnapshot } from '../../server/integration'
import { readCohubIdentity } from './cohub-identity'
import { FAST_MODEL_ID, readModelPreference } from './model-settings'
import { registerRoutes } from './routes'
import { modelCatalog } from './model-catalog'
import { resolveWork } from './work-links'

export function modelBadge(model?: string) {
  return model === FAST_MODEL_ID ? { label: 'Fast', glyph: 'F' } : undefined
}

function snapshot(storeDir: string): SessionSnapshot {
  const entries = Object.entries(readCohubIdentity(storeDir, { mode: 'live' }).chats)
  return {
    chats: Object.fromEntries(entries.map(([key, chat]) => [key, { id: chat.cohubId, title: chat.title, turnId: chat.turnId }])),
    chatHint: '- Read original turns: `cohub spaces sessions turns ls <chatId> --json`',
    sessionContext: Object.fromEntries(entries.map(([key, chat]) => [key, {
      tokens: chat.contextTokens ?? 0,
      lastModel: chat.lastModel,
      lastProvider: chat.lastProvider,
      lastUsedAt: chat.lastTurnAt,
    }])),
  }
}

const create: IntegrationFactory = (host) => {
  const catalog = modelCatalog(host.request)
  return {
    resolveWork,
    initialize(store) {
      catalog.refresh()
      for (const node of store.state.nodes) {
        if (node.execModel) node.execBadge ??= modelBadge(node.execModel)
      }
      const saved = readModelPreference(host.storeDir)
      if (saved) store.setRuntime(saved)
    },
    routes: (router, store) => registerRoutes(router, store, host, catalog.load),
    snapshot: () => snapshot(host.storeDir),
    contextCapabilities: {
      reportsContextUsage: true, managesOwnCompaction: false, supportsNativeFork: true,
      supportsModelRouting: true, supportsIncrementalSync: true,
      contextWindow(target: { provider: string; model: string }) {
        catalog.refresh()
        return catalog.contextWindow(target)
      },
    },
    // Keep supporting hosts predating contextCapabilities.
    modelAware: true,
    incrementalSync: true,
    modelBadge,
    promptParams: ({ forkFromSessionId, model, provider }) => ({
      ...(forkFromSessionId ? { forkFromSessionId } : {}),
      ...(model ? { model } : {}),
      ...(provider ? { provider } : {}),
    }),
    history(result) {
      const costs = (result as { costs?: HistoricalTurnCost[] } | null)?.costs
      return Array.isArray(costs) ? costs : []
    },
  }
}
export default create
