import { execFile } from 'node:child_process'
import { readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

export function publishedUrl(data: any, id: string, space: string): string | undefined {
  if (!space || data?.app?.spaceId !== space || data.app.id !== id || data.app.status !== 'published') return
  const url = data.publicUrl
  if (typeof url === 'string' && /^https:\/\/[^\s<>]+$/i.test(url) && URL.canParse(url)) return url
}

export async function mediaPath(root: string, id: string): Promise<string | undefined> {
  if (!/^work_[A-Za-z0-9_-]{1,128}$/.test(id)) return
  const base = path.join(root, 'works')
  const doc = JSON.parse(await readFile(path.join(base, `${id}.json`), 'utf8'))
  if (doc.id !== id || !Array.isArray(doc.media) || typeof doc.media[0] !== 'string') return
  const file = await realpath(path.resolve(base, doc.media[0]))
  if (file.startsWith(path.join(root, 'world/media/studio') + path.sep) && (await stat(file)).isFile()) return file
}

export async function resolveWork(id: string): Promise<string | undefined> {
  if (id.startsWith('work_')) return mediaPath('/workspace', id)
  const space = process.env.COHUB_SPACE_ID
  if (!space || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) return
  const { stdout } = await run('cohub', ['apps', 'get', id, '--json'], { timeout: 8000, maxBuffer: 1024 * 1024 })
  return publishedUrl(JSON.parse(stdout), id, space)
}
