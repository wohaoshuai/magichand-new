import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { connectIntegration } from '../../../server/integration'
import { DshBridge } from '../../../server/dsh-bridge'

it('selects the installed shim by handshake, never by stale state or executable path', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-handshake-'))
  const bridge = new DshBridge({ bin: path.resolve('integrations/cohub/shim.mjs'), cwd: dir, model: 'm', provider: 'p' })
  try {
    fs.writeFileSync(path.join(dir, 'cohub-session-map.json'), JSON.stringify({ a: { cohubId: 'external', contextTokens: 123 } }))
    const host = { request: bridge.request.bind(bridge), storeDir: dir }
    expect(await connectIntegration('dsh', host)).toBeUndefined()
    await bridge.start(3000)
    const plugin = await connectIntegration(bridge.peerName, host)
    expect(plugin?.id).toBe('cohub')
    const snapshot = plugin?.snapshot?.()
    expect(snapshot?.chats?.a.id).toBe('external')
    expect(snapshot?.sessionContext?.a.tokens).toBe(123)
    const hints = { model: 'm', provider: 'p', forkFromSessionId: 'parent' }
    expect(plugin?.promptParams?.(hints)).toEqual(hints)
    expect(plugin?.history?.({ costs: [{ turnId: 't' }] })).toEqual([{ turnId: 't' }])
  } finally {
    bridge.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
