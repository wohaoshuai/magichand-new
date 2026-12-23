import { useState } from 'react'
import type { RuntimeSlotProps, WebIntegration } from '../../src/integration'
import { CohubIdentitySection } from './CohubIdentitySection'
import { CohubLineageSection } from './CohubLineagePanel'
import { ImportChatDialog } from './ImportChatDialog'
import { ModelSection } from './ModelSection'
import { parseCohubChatLink } from './cohub-link'

function Runtime({ state, selectedSessionId }: RuntimeSlotProps) {
  const { runtime } = state
  const selectedSession = state.sessions.find((session) => session.id === selectedSessionId)
  const [showDetails, setShowDetails] = useState(false)
  return (
    <>
      <ModelSection provider={runtime.provider} model={runtime.model} />
      <div>
        <button
          type="button"
          className="runtime-analytics__button"
          aria-expanded={showDetails}
          onClick={() => setShowDetails(!showDetails)}
        >
          {showDetails ? 'Hide' : 'Show'} integration details
        </button>
        {showDetails && (
          <>
            <CohubIdentitySection mode={runtime.mode} />
            {selectedSession && (
              <CohubLineageSection session={selectedSession} nodes={state.nodes} />
            )}
          </>
        )}
      </div>
    </>
  )
}

function match(text: string) {
  if (!text || !/cohub\.live\//i.test(text)) return
  const match = text.match(/(?:https?:\/\/)?(?:www\.)?cohub\.live\/\S+/i)
  const candidate = (match?.[0] ?? text.trim()).replace(/[)\].,;]+$/, '')
  if (!parseCohubChatLink(candidate)) return
  return candidate
}

export default { Runtime, chatImport: { match, Dialog: ImportChatDialog } } satisfies WebIntegration
