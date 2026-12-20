import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

export const GATE_COOKIE = 'magichand_gate'
export const GATE_PATH = '/__gate'
const DEFAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000
const MIN_TOKEN_LENGTH = 16

interface GateOptions {
  token?: string | null
  publicOrigins?: string[]
  sessionTtlMs?: number
}

interface HeaderRequest {
  headers: Request['headers']
  secure?: boolean
}

function firstHeader(value: string | string[] | undefined): string | null {
  if (!value) return null
  const first = Array.isArray(value) ? value[0] : value
  const head = first.split(',')[0]?.trim()
  return head || null
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

/** Constant-time comparison for short secrets; hashing first hides length. */
export function secretsEqual(candidate: string, expected: string): boolean {
  return timingSafeEqual(digest(candidate), digest(expected))
}

export function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.origin.toLowerCase()
  } catch {
    return null
  }
}

export function parsePublicOrigins(value: string | undefined): string[] {
  if (!value) return []
  const seen = new Set<string>()
  for (const part of value.split(',')) {
    const origin = normalizeOrigin(part)
    if (origin) seen.add(origin)
  }
  return [...seen]
}

export function normalizeGateToken(value: string | null | undefined): string | null {
  const token = value?.trim() || null
  if (token && token.length < MIN_TOKEN_LENGTH) {
    throw new Error(
      `MAGICHAND_GATE_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters. Use a generated secret.`,
    )
  }
  return token
}

function requestHost(request: HeaderRequest): string | null {
  return firstHeader(request.headers['x-forwarded-host']) ?? firstHeader(request.headers.host)
}

function requestProtocol(request: HeaderRequest): string {
  const forwarded = firstHeader(request.headers['x-forwarded-proto'])
  if (forwarded === 'https' || forwarded === 'http') return forwarded
  return request.secure ? 'https' : 'http'
}

export function hostIsLoopback(host: string | null): boolean {
  if (!host) return false
  try {
    const hostname = new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, '')
    return hostname === 'localhost' || hostname === '::1' || hostname.startsWith('127.')
  } catch {
    return false
  }
}

function originIsLoopback(origin: string): boolean {
  try {
    const url = new URL(origin)
    const hostname = url.hostname.replace(/^\[|\]$/g, '')
    return hostname === 'localhost' || hostname === '::1' || hostname.startsWith('127.')
  } catch {
    return false
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  if (!header) return result
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!name) continue
    try {
      result[name] = decodeURIComponent(value)
    } catch {
      result[name] = value
    }
  }
  return result
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function loginPage(error: string | null): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<title>Magic Hand — access</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  html, body { min-height: 100%; margin: 0; }
  body { display: grid; place-items: center; padding: 28px; background: #fff; color: #000; font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", "Noto Sans CJK SC", sans-serif; }
  main { width: min(380px, 100%); }
  .brand { margin-bottom: 34px; text-align: center; }
  .brand strong { display: block; font-size: 22px; line-height: 1.05; font-weight: 550; letter-spacing: -.035em; }
  .brand span { display: block; margin-top: 2px; font-size: 18px; line-height: 1.05; font-weight: 550; letter-spacing: -.035em; }
  h1 { margin: 0 0 8px; font-size: 14px; line-height: 20px; font-weight: 550; letter-spacing: .01em; }
  p { margin: 0 0 18px; color: rgba(0,0,0,.48); font-size: 11px; line-height: 1.55; }
  form { display: flex; gap: 8px; }
  input { flex: 1; min-width: 0; height: 42px; padding: 0 12px; border: 1px solid rgba(0,0,0,.18); border-radius: 12px; background: #fff; font: inherit; font-size: 14px; outline: none; }
  input:focus { border-color: rgba(0,0,0,.65); }
  button { height: 42px; padding: 0 17px; border: 0; border-radius: 12px; background: #111110; color: #fff; font: inherit; font-size: 12px; cursor: pointer; }
  button:hover { background: #2c2c29; }
  .error { margin: 12px 0 0; color: #a3500a; font-size: 11px; }
</style>
</head>
<body>
<main>
  <div class="brand"><strong>Magic Hand</strong><span>prompt forest</span></div>
  <h1>This workspace needs an access token.</h1>
  <p>Public testing is protected by the token configured for this instance. Enter it once on this browser; the session lasts 12 hours.</p>
  <form method="post" action="${GATE_PATH}">
    <input name="token" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Access token" aria-label="Access token" required autofocus>
    <button type="submit">Enter</button>
  </form>
  ${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ''}
</main>
</body>
</html>`
}

/**
 * Optional access gate for public-ish deployments.
 *
 * The app binds to loopback and normally has no authentication. A tunnel can
 * publish that loopback port, so when MAGICHAND_GATE_TOKEN is set every page
 * and API request requires either a login cookie (minted from the token at
 * /__gate) or an Authorization: Bearer header. Token-in-URL is accepted only
 * at /__gate and is immediately redirected away.
 */
export class AccessGate {
  readonly enabled: boolean
  readonly publicOrigins: string[]
  private readonly token: string | null
  private readonly sessions = new Map<string, number>()
  private readonly ttlMs: number

  constructor(options: GateOptions = {}) {
    this.token = normalizeGateToken(options.token)
    this.enabled = this.token !== null
    this.publicOrigins = (options.publicOrigins ?? [])
      .map((origin) => normalizeOrigin(origin))
      .filter((origin): origin is string => origin !== null)
    this.ttlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS
    if (this.publicOrigins.length > 0 && !this.enabled) {
      throw new Error('MAGICHAND_PUBLIC_ORIGINS requires MAGICHAND_GATE_TOKEN.')
    }
  }

  verifyToken(candidate: string | null | undefined): boolean {
    if (!this.token || !candidate) return false
    return secretsEqual(candidate, this.token)
  }

  /**
   * A tunnel proves the public hostname through Host / X-Forwarded-Host and
   * X-Forwarded-Proto. When the gate is on we accept that same-origin; when
   * the gate is off, only loopback browser origins are accepted.
   */
  isOriginAllowed(request: HeaderRequest): boolean {
    const originHeader = firstHeader(request.headers.origin)
    if (!originHeader) return true
    const origin = normalizeOrigin(originHeader)
    if (!origin) return false
    if (originIsLoopback(origin)) return true
    if (this.publicOrigins.includes(origin)) return true
    if (!this.enabled) return false

    const host = requestHost(request)
    if (!host) return false
    const sameHost = normalizeOrigin(`${requestProtocol(request)}://${host}`)
    return sameHost === origin
  }

  isPublicHost(request: HeaderRequest): boolean {
    const host = requestHost(request)
    return host !== null && !hostIsLoopback(host)
  }

  private pruneSessions(): void {
    const now = Date.now()
    for (const [id, expiresAt] of this.sessions) {
      if (expiresAt <= now) this.sessions.delete(id)
    }
  }

  private createSession(): string {
    this.pruneSessions()
    const id = randomBytes(32).toString('base64url')
    this.sessions.set(id, Date.now() + this.ttlMs)
    return id
  }

  private sessionIsValid(id: string | undefined): boolean {
    if (!id) return false
    const expiresAt = this.sessions.get(id)
    if (expiresAt === undefined) return false
    if (expiresAt <= Date.now()) {
      this.sessions.delete(id)
      return false
    }
    return true
  }

  private isAuthenticated(request: Request): boolean {
    if (!this.enabled) return true
    const authorization = firstHeader(request.headers.authorization)
    if (authorization?.startsWith('Bearer ')) {
      if (this.verifyToken(authorization.slice('Bearer '.length).trim())) return true
    }
    const cookies = parseCookies(firstHeader(request.headers.cookie) ?? undefined)
    return this.sessionIsValid(cookies[GATE_COOKIE])
  }

  private setSessionCookie(response: Response, request: Request, sessionId: string): void {
    const forwardedProto = firstHeader(request.headers['x-forwarded-proto'])
    const secure = request.secure || forwardedProto === 'https'
    response.cookie(GATE_COOKIE, sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: this.ttlMs,
      path: '/',
    })
  }

  private sendLoginPage(request: Request, response: Response, error: string | null, status: number): void {
    response
      .status(status)
      .setHeader('Cache-Control', 'no-store')
      .setHeader('Referrer-Policy', 'no-referrer')
      .type('html')
      .send(loginPage(error))
    void request
  }

  private login(request: Request, response: Response, candidate: string | null | undefined): void {
    if (!this.verifyToken(candidate)) {
      this.sendLoginPage(request, response, 'That access token is not correct.', 401)
      return
    }
    const sessionId = this.createSession()
    response.setHeader('Cache-Control', 'no-store')
    this.setSessionCookie(response, request, sessionId)
    response.redirect(303, '/')
  }

  readonly middleware = (request: Request, response: Response, next: NextFunction): void => {
    if (!this.enabled) {
      if (this.isPublicHost(request)) {
        response
          .status(403)
          .type('text/plain')
          .send(
            'Magic Hand does not allow a non-loopback Host without MAGICHAND_GATE_TOKEN. Set a gate token and restart the server.',
          )
        return
      }
      next()
      return
    }

    if (request.method === 'GET' && request.path === '/favicon.svg') {
      next()
      return
    }

    if (request.path === GATE_PATH) {
      response.setHeader('Cache-Control', 'no-store')
      if (request.method === 'GET') {
        const queryToken = typeof request.query.token === 'string' ? request.query.token : null
        if (queryToken) {
          this.login(request, response, queryToken)
          return
        }
        if (this.isAuthenticated(request)) {
          response.redirect(303, '/')
          return
        }
        this.sendLoginPage(request, response, null, 200)
        return
      }
      if (request.method === 'POST') {
        const bodyToken =
          request.body && typeof request.body.token === 'string' ? request.body.token : null
        this.login(request, response, bodyToken)
        return
      }
      response.status(405).type('text/plain').send('Method not allowed.')
      return
    }

    if (this.isAuthenticated(request)) {
      next()
      return
    }

    if (request.path.startsWith('/api')) {
      response.setHeader('Cache-Control', 'no-store')
      response.status(401).json({
        error: 'This Magic Hand instance requires an access token. Open /__gate and enter the token.',
      })
      return
    }

    // A normal page navigation gets the login form as a successful HTML
    // document; APIs still fail closed with 401 JSON.
    this.sendLoginPage(request, response, null, 200)
  }
}

export function createGateFromEnv(env: NodeJS.ProcessEnv): AccessGate {
  return new AccessGate({
    token: env.MAGICHAND_GATE_TOKEN,
    publicOrigins: parsePublicOrigins(env.MAGICHAND_PUBLIC_ORIGINS),
  })
}
