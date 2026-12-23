import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { discover } from '../integrations/registry.mjs'
import { connectIntegration } from '../server/integration'
import { DshBridge } from '../server/dsh-bridge'

describe('integration boundary', () => {
  it('indexes 125 installed manifests without executing any plugin; rejects duplicate peers', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-plugins-'))
    try {
      const url = pathToFileURL(root + path.sep)
      for (let i = 0; i < 125; i++) {
        const dir = path.join(root, `agent-${i}`)
        fs.mkdirSync(dir)
        fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ serverName: `peer-${i}` }))
        fs.writeFileSync(path.join(dir, 'server.ts'), `throw Error('must not load')`)
      }
      const index = discover(url)
      expect(index.byName.size).toBe(125)
      expect(index.byName.get('peer-124')).toEqual(index.byId.get('agent-124'))
      expect(index.byId.get('../agent-124')).toBeUndefined()
      fs.writeFileSync(path.join(root, 'agent-1/manifest.json'), '{"serverName":"peer-0"}')
      expect(() => discover(url)).toThrow(/duplicate/)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('sends only native fields to unrecognized peers and reserves the prompt envelope', async () => {
    const bridge = new DshBridge({ cwd: '.', provider: 'test', model: 'test' })
    const request = vi.spyOn(bridge, 'request').mockResolvedValue({ messageId: 'm' })
    const integration = await connectIntegration('../unknown', { request: bridge.request, storeDir: '.' })
    expect(integration).toBeUndefined()
    await bridge.prompt('a', 'hello', integration?.promptParams?.({ model: 'm', provider: 'p' }))
    await bridge.prompt('a', 'hello', { sessionId: 'bad', contentBlocks: [] })
    for (const args of request.mock.calls) expect(args).toEqual(['session/prompt', {
      sessionId: 'a', contentBlocks: [{ type: 'text', text: 'hello' }],
    }])
  })
})
