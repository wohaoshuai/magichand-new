import { readdirSync, readFileSync, existsSync } from 'node:fs'

// Only installed, direct children are trusted. Neither handshake nor persisted
// state is ever interpolated into a module path.
export function discover(root = new URL('./', import.meta.url)) {
  const byName = new Map()
  const byId = new Map()
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || !/^[a-z][a-z0-9-]*$/.test(dir.name)) continue
    const base = new URL(`${dir.name}/`, root)
    const file = new URL('manifest.json', base)
    if (!existsSync(file)) continue
    const { serverName } = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof serverName !== 'string' || !serverName.trim() || byName.has(serverName)) {
      throw new Error(`Invalid or duplicate serverName in ${dir.name}`)
    }
    const entry = { id: dir.name, base }
    byName.set(serverName, entry)
    byId.set(dir.name, entry)
  }
  return { byName, byId }
}
