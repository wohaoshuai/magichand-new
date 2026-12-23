import express from 'express'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import type { ForestStore } from '../../../server/store'
import { registerRoutes } from '../routes'
import { writeModelPreference } from '../model-settings'

it('returns summary by default and only the requested tree lineage without account or telemetry', async () => {
  const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-privacy-'))
  const app = express()
  const store = { state: {
    sessions: [{ id: 'one', dshSessionId: 'a' }, { id: 'two', dshSessionId: 'b' }],
    nodes: [{ sessionId: 'one', execDshSessionId: 'fork' }, { sessionId: 'two', execDshSessionId: 'b' }],
  } } as unknown as ForestStore
  registerRoutes(app, store, { storeDir, request: async () => { throw new Error('unexpected RPC') } })
  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw new Error('missing address')
    fs.writeFileSync(path.join(storeDir, 'cohub-session-map.json'), JSON.stringify({
      a: { cohubId: 'first', contextTokens: 123, lastModel: 'private', forkedFrom: { cohubId: 'second' } },
      fork: { cohubId: 'branch', forkedFrom: { cohubId: 'first', turnId: 'turn' } },
      b: { cohubId: 'second', title: 'other tree' },
    }))
    const get = async (query: string) => {
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/cohub${query}`)
      expect(res.status).toBe(200)
      expect(res.headers.get('cache-control')).toBe('no-store')
      const data = await res.json()
      expect(data).not.toHaveProperty('userUuid')
      return data.chats
    }
    expect(await get('')).toEqual({})
    expect(await get('?tree=missing')).toEqual({})
    expect(await get('?tree=one')).toEqual({ a: { cohubId: 'first' },
      fork: { cohubId: 'branch', forkedFrom: { cohubId: 'first', turnId: 'turn' } } })
    writeModelPreference(storeDir, { provider: 'test', model: 'example' })
    if (process.platform !== 'win32') expect(fs.statSync(path.join(storeDir, 'model.json')).mode & 0o077).toBe(0)
  } finally {
    server.close()
    fs.rmSync(storeDir, { recursive: true, force: true })
  }
})
