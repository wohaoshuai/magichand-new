import fs from 'node:fs'
import path from 'node:path'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export interface ScryptParams {
  n: number
  r: number
  p: number
  keylen: number
}

export const DEFAULT_SCRYPT_PARAMS: ScryptParams = {
  n: 32768,
  r: 8,
  p: 1,
  keylen: 64,
}

export const PASSWORD_MIN_LENGTH = 12
export const PASSWORD_MAX_LENGTH = 256

interface PasswordRecord extends ScryptParams {
  version: 1
  algorithm: 'scrypt'
  salt: string
  hash: string
  updatedAt: string
}

export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`
  }
  return null
}

function maxMemoryFor(params: ScryptParams): number {
  return Math.max(64 * 1024 * 1024, params.n * params.r * 256)
}

function validateRecord(value: unknown): PasswordRecord | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (record.version !== 1 || record.algorithm !== 'scrypt') return null
  for (const key of ['n', 'r', 'p', 'keylen'] as const) {
    if (!Number.isInteger(record[key]) || (record[key] as number) <= 0) return null
  }
  if (typeof record.salt !== 'string' || typeof record.hash !== 'string') return null
  if (typeof record.updatedAt !== 'string') return null
  if (!/^[A-Za-z0-9+/]+=*$/.test(record.salt) || !/^[A-Za-z0-9+/]+=*$/.test(record.hash)) return null
  const salt = Buffer.from(record.salt, 'base64')
  const hash = Buffer.from(record.hash, 'base64')
  if (salt.length < 16 || hash.length !== record.keylen) return null
  return {
    version: 1,
    algorithm: 'scrypt',
    n: record.n as number,
    r: record.r as number,
    p: record.p as number,
    keylen: record.keylen as number,
    salt: record.salt,
    hash: record.hash,
    updatedAt: record.updatedAt,
  }
}

/**
 * Single-admin password file.
 *
 * Passwords are never stored in plaintext. Each write gets a fresh random
 * salt and a scrypt-derived key. The file is created with owner-only
 * permissions and can live outside the session-state files via
 * MAGICHAND_AUTH_FILE.
 */
export class PasswordService {
  private record: PasswordRecord | null = null
  private loadError: string | null = null

  constructor(
    readonly filePath: string,
    private readonly params: ScryptParams = DEFAULT_SCRYPT_PARAMS,
  ) {
    this.load()
  }

  get configured(): boolean {
    return this.record !== null
  }

  get error(): string | null {
    return this.loadError
  }

  get updatedAt(): string | null {
    return this.record?.updatedAt ?? null
  }

  private load(): void {
    this.record = null
    this.loadError = null
    try {
      if (!fs.existsSync(this.filePath)) return
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as unknown
      const record = validateRecord(parsed)
      if (!record) throw new Error('Invalid password record shape.')
      this.record = record
      try {
        fs.chmodSync(this.filePath, 0o600)
      } catch {
        // Best-effort permission tightening; the mode at creation is 0600.
      }
    } catch (error) {
      this.loadError = error instanceof Error ? error.message : String(error)
      this.record = null
    }
  }

  verify(password: string): boolean {
    if (!this.record || !password) return false
    try {
      const derived = scryptSync(
        password,
        Buffer.from(this.record.salt, 'base64'),
        this.record.keylen,
        {
          N: this.record.n,
          r: this.record.r,
          p: this.record.p,
          maxmem: maxMemoryFor(this.record),
        },
      )
      const expected = Buffer.from(this.record.hash, 'base64')
      return derived.length === expected.length && timingSafeEqual(derived, expected)
    } catch {
      return false
    }
  }

  setPassword(password: string): void {
    const problem = passwordProblem(password)
    if (problem) throw new Error(problem)

    const salt = randomBytes(16)
    const hash = scryptSync(password, salt, this.params.keylen, {
      N: this.params.n,
      r: this.params.r,
      p: this.params.p,
      maxmem: maxMemoryFor(this.params),
    })
    const record: PasswordRecord = {
      version: 1,
      algorithm: 'scrypt',
      n: this.params.n,
      r: this.params.r,
      p: this.params.p,
      keylen: this.params.keylen,
      salt: salt.toString('base64'),
      hash: hash.toString('base64'),
      updatedAt: new Date().toISOString(),
    }

    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    const temp = `${this.filePath}.${process.pid}.tmp`
    fs.writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 })
    fs.renameSync(temp, this.filePath)
    try {
      fs.chmodSync(this.filePath, 0o600)
    } catch {
      // Best-effort on filesystems without POSIX mode bits.
    }
    this.record = record
    this.loadError = null
  }

  remove(): void {
    fs.rmSync(this.filePath, { force: true })
    this.record = null
    this.loadError = null
  }
}
