import express from 'express'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AccessGate,
  hostIsLoopback,
  normalizeGateToken,
  normalizeOrigin,
  parsePublicOrigins,
  secretsEqual,
} from '../server/access'

const TOKEN = 'test-gate-token-1234567890'

const servers: Server[] = []

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        }),
    ),
  )
})

async function startHarness(gate: AccessGate): Promise<{ base: string }> {
  const app = express()
  app.use(express.urlencoded({ extended: false }))
  app.use(gate.middleware)
  app.use((request, response, next) => {
    if (request.path.startsWith('/api') && !gate.isOriginAllowed(request)) {
      response.status(403).json({ error: 'origin rejected' })
      return
    }
    next()
  })
  app.get('/api/ping', (_request, response) => response.json({ ok: true }))
  app.get('/', (_request, response) => response.type('html').send('APP'))

  const server = await new Promise<Server>((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener))
  })
  servers.push(server)
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
}

function fakeRequest(headers: Record<string, string>): any {
  return { headers, secure: false }
}

function cookieHeader(response: Response): string {
  const cookies = response.headers.getSetCookie()
  const cookie = cookies[0]
  expect(cookie).toBeTruthy()
  return cookie.split(';')[0]
}

describe('origin helpers', () => {
  it('normalizes and de-duplicates public origins', () => {
    expect(normalizeOrigin('HTTPS://Example.com/path?q=1')).toBe('https://example.com')
    expect(normalizeOrigin('ftp://example.com')).toBeNull()
    expect(normalizeOrigin('not an origin')).toBeNull()
    expect(
      parsePublicOrigins('https://one.example/, https://TWO.example, https://one.example'),
    ).toEqual(['https://one.example', 'https://two.example'])
  })

  it('recognizes loopback hosts', () => {
    expect(hostIsLoopback('localhost:4318')).toBe(true)
    expect(hostIsLoopback('127.0.0.1:4318')).toBe(true)
    expect(hostIsLoopback('[::1]:4318')).toBe(true)
    expect(hostIsLoopback('www.example.com')).toBe(false)
    expect(hostIsLoopback('192.168.1.20:4318')).toBe(false)
    expect(hostIsLoopback(null)).toBe(false)
  })
})

describe('gate configuration and secrets', () => {
  it('requires a reasonably long token', () => {
    expect(() => normalizeGateToken('too-short')).toThrow(/at least 16/)
    expect(normalizeGateToken('  ')).toBeNull()
    expect(normalizeGateToken('1234567890123456')).toBe('1234567890123456')
  })

  it('compares secrets without exposing their bytes directly', () => {
    expect(secretsEqual('same-secret', 'same-secret')).toBe(true)
    expect(secretsEqual('same-secret', 'same-secreX')).toBe(false)
    expect(secretsEqual('', '')).toBe(true)
  })

  it('refuses public origin configuration without a gate token', () => {
    expect(
      () =>
        new AccessGate({
          publicOrigins: ['https://public.example'],
        }),
    ).toThrow(/requires MAGICHAND_GATE_TOKEN/)
  })
})

describe('AccessGate origin policy', () => {
  it('allows localhost-only origins when the gate is off', () => {
    const gate = new AccessGate()
    expect(gate.isOriginAllowed(fakeRequest({}))).toBe(true)
    expect(gate.isOriginAllowed(fakeRequest({ origin: 'http://localhost:5173' }))).toBe(true)
    expect(gate.isOriginAllowed(fakeRequest({ origin: 'http://127.0.0.1:4318' }))).toBe(true)
    expect(gate.isOriginAllowed(fakeRequest({ origin: 'http://192.168.1.20:4318' }))).toBe(false)
    expect(gate.isOriginAllowed(fakeRequest({ origin: 'https://evil.example' }))).toBe(false)
  })

  it('accepts configured or same-tunnel public origins only with a gate', () => {
    const gate = new AccessGate({
      token: TOKEN,
      publicOrigins: ['https://public.example', 'https://other.example'],
    })

    expect(gate.isOriginAllowed(fakeRequest({ origin: 'https://public.example' }))).toBe(true)
    expect(
      gate.isOriginAllowed(
        fakeRequest({
          origin: 'https://tunnel.example',
          host: 'tunnel.example',
          'x-forwarded-proto': 'https',
        }),
      ),
    ).toBe(true)
    expect(
      gate.isOriginAllowed(
        fakeRequest({
          origin: 'https://tunnel.example',
          'x-forwarded-host': 'tunnel.example',
          'x-forwarded-proto': 'https, http',
        }),
      ),
    ).toBe(true)
    expect(gate.isOriginAllowed(fakeRequest({ origin: 'https://evil.example' }))).toBe(false)
    expect(
      gate.isOriginAllowed(
        fakeRequest({
          origin: 'https://evil.example',
          host: 'tunnel.example',
          'x-forwarded-proto': 'https',
        }),
      ),
    ).toBe(false)
  })

  it('distinguishes public and loopback forwarded hosts', () => {
    const gate = new AccessGate({ token: TOKEN })
    expect(gate.isPublicHost(fakeRequest({ host: '127.0.0.1:4318' }))).toBe(false)
    expect(gate.isPublicHost(fakeRequest({ host: 'tunnel.example' }))).toBe(true)
    expect(
      gate.isPublicHost(
        fakeRequest({ host: '127.0.0.1:4318', 'x-forwarded-host': 'tunnel.example' }),
      ),
    ).toBe(true)
  })
})

describe('gate middleware over HTTP', () => {
  it('protects API and page, then issues a session cookie from a form login', async () => {
    const gate = new AccessGate({ token: TOKEN })
    const { base } = await startHarness(gate)

    const api = await fetch(`${base}/api/ping`)
    expect(api.status).toBe(401)
    expect((await api.json()).error).toMatch(/requires an access token/)

    const page = await fetch(`${base}/`)
    expect(page.status).toBe(200)
    expect(page.headers.get('content-type')).toContain('text/html')
    expect(await page.text()).toContain('This workspace needs an access token.')

    const bad = await fetch(`${base}/__gate`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: 'not-the-token' }).toString(),
      redirect: 'manual',
    })
    expect(bad.status).toBe(401)
    expect(bad.headers.get('set-cookie')).toBeNull()

    const login = await fetch(`${base}/__gate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-forwarded-proto': 'https',
      },
      body: new URLSearchParams({ token: TOKEN }).toString(),
      redirect: 'manual',
    })
    expect(login.status).toBe(303)
    expect(login.headers.get('location')).toBe('/')
    const setCookie = login.headers.getSetCookie()[0]
    expect(setCookie).toContain('magichand_gate=')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).toContain('Secure')

    const cookie = cookieHeader(login)
    const authorized = await fetch(`${base}/api/ping`, {
      headers: { cookie },
    })
    expect(authorized.status).toBe(200)
    expect(await authorized.json()).toEqual({ ok: true })

    const pageAfterLogin = await fetch(`${base}/`, { headers: { cookie } })
    expect(pageAfterLogin.status).toBe(200)
    expect(await pageAfterLogin.text()).toBe('APP')

    const nextGate = await fetch(`${base}/__gate`, {
      headers: { cookie },
      redirect: 'manual',
    })
    expect(nextGate.status).toBe(303)
  })

  it('also accepts a one-shot login URL and bearer API calls', async () => {
    const gate = new AccessGate({ token: TOKEN })
    const { base } = await startHarness(gate)

    const loginUrl = await fetch(`${base}/__gate?token=${encodeURIComponent(TOKEN)}`, {
      redirect: 'manual',
    })
    expect(loginUrl.status).toBe(303)
    expect(loginUrl.headers.getSetCookie()[0]).toContain('magichand_gate=')

    const bearer = await fetch(`${base}/api/ping`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    })
    expect(bearer.status).toBe(200)
  })

  it('applies the origin check only to API requests with a valid client', async () => {
    const gate = new AccessGate({
      token: TOKEN,
      publicOrigins: ['https://public.example'],
    })
    const { base } = await startHarness(gate)
    const headers = { authorization: `Bearer ${TOKEN}` }

    const allowed = await fetch(`${base}/api/ping`, {
      headers: { ...headers, origin: 'https://public.example' },
    })
    expect(allowed.status).toBe(200)

    const blocked = await fetch(`${base}/api/ping`, {
      headers: { ...headers, origin: 'https://evil.example' },
    })
    expect(blocked.status).toBe(403)

    const tunnel = await fetch(`${base}/api/ping`, {
      headers: {
        ...headers,
        origin: 'https://tunnel.example',
        'x-forwarded-host': 'tunnel.example',
        'x-forwarded-proto': 'https',
      },
    })
    expect(tunnel.status).toBe(200)
  })

  it('expires browser sessions', async () => {
    const gate = new AccessGate({ token: TOKEN, sessionTtlMs: 30 })
    const { base } = await startHarness(gate)
    const login = await fetch(`${base}/__gate`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: TOKEN }).toString(),
      redirect: 'manual',
    })
    const cookie = cookieHeader(login)
    await new Promise((resolve) => setTimeout(resolve, 70))
    const expired = await fetch(`${base}/api/ping`, { headers: { cookie } })
    expect(expired.status).toBe(401)
  })

  it('rejects non-loopback hosts when no gate is configured', async () => {
    const gate = new AccessGate()
    const { base } = await startHarness(gate)

    const local = await fetch(`${base}/`)
    expect(local.status).toBe(200)

    const publicHost = await fetch(`${base}/`, {
      headers: { 'x-forwarded-host': 'public.example' },
    })
    expect(publicHost.status).toBe(403)
    expect(await publicHost.text()).toMatch(/MAGICHAND_GATE_TOKEN/)
  })
})
