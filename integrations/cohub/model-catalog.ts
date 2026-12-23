import type { IntegrationHost, Target } from '../../server/integration'
import type { ExternalModelSummary } from './types'

/** Per bridge, shared by the model picker and nonblocking dispatch policy. */
export function modelCatalog(request: IntegrationHost['request']) {
  let models: ExternalModelSummary[] = []
  let expires = 0
  let pending: Promise<ExternalModelSummary[]> | undefined
  function load(): Promise<ExternalModelSummary[]> {
    if (pending) return pending
    if (Date.now() < expires) return Promise.resolve(models)
    pending = request<{ models?: ExternalModelSummary[] }>('model/list', {}, 60_000)
      .then(result => {
        models = Array.isArray(result?.models) ? result.models : []
        expires = Date.now() + 60_000
        return models
      }).catch(error => {
        expires = Date.now() + 15_000
        throw error
      }).finally(() => { pending = undefined })
    return pending
  }
  function refresh() {
    if (Date.now() >= expires && !pending) void load().catch(() => {})
  }
  function contextWindow({ provider, model }: Target) {
    const size = models.find(item => item?.provider === provider && item.id === model)?.contextWindow
    return typeof size === 'number' && Number.isSafeInteger(size) && size > 0 ? size : undefined
  }
  return { load, refresh, contextWindow }
}
