import { useEffect, useState, type ComponentType } from 'react'
import type { ForestState, ImportSessionResponse, RuntimeInfo, SessionRecord } from '../shared/types'

export interface RuntimeSlotProps {
  state: ForestState
  selectedSessionId: string | null
}
export interface WebIntegration {
  Runtime?: ComponentType<RuntimeSlotProps>
  chatImport?: {
    match(text: string): string | undefined
    Dialog: ComponentType<{
      initialQuery: string
      onClose(): void
      onImport(chat: string): Promise<ImportSessionResponse>
      onImported(session: SessionRecord): void
    }>
  }
}

const modules = import.meta.glob<WebIntegration>('../integrations/*/web.tsx', { import: 'default' })

// During rolling upgrades only an explicit boolean from an older live API
// can stand in for an id. Never infer a peer from a model, chat or URL.
const legacy = import.meta.glob<{ connectedFlag: string }>('../integrations/*/legacy.json', {
  eager: true, import: 'default',
})
function legacyId(runtime: RuntimeInfo) {
  const matches = Object.entries(legacy).filter(([, { connectedFlag }]) =>
    Object.hasOwn(runtime, connectedFlag) && Reflect.get(runtime, connectedFlag) === true,
  )
  return matches.length === 1 ? matches[0][0].split('/').at(-2) : undefined
}

export function useIntegration(runtime: RuntimeInfo | undefined, connected: boolean) {
  const id = connected && runtime?.mode === 'live' && runtime.status === 'ready'
    ? runtime.integrationId ?? legacyId(runtime) : undefined
  const [loaded, setLoaded] = useState<{ id: string; ui: WebIntegration }>()
  useEffect(() => {
    const load = id && modules[`../integrations/${id}/web.tsx`]
    if (!load) return
    let active = true
    load().then((ui) => {
      if (active) setLoaded({ id, ui })
    }).catch((error) => console.error('[magichand] integration UI unavailable', error))
    return () => { active = false }
  }, [id])
  return loaded && loaded.id === id ? loaded.ui : undefined
}
