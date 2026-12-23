import path from 'node:path'

export function context(store, node, readJson) {
  const map = readJson(path.join(store, 'cohub-session-map.json')) || {}
  const rawEntry = node.execDshSessionId ? map[node.execDshSessionId] : null
  const entry = typeof rawEntry === 'string' ? { cohubId: rawEntry } : rawEntry
  const chat = entry && typeof entry.cohubId === 'string'
    ? { ...entry, dshSessionId: node.execDshSessionId }
    : null
  const out = []
  out.push(
    `- Cohub chat: ${chat ? `\`${chat.cohubId}\`${chat.title ? ` — ${String(chat.title).replace(/\s+/g, ' ').trim()}` : ''}` : '(not mapped yet)'}`,
  )
  if (chat) {
    out.push('  - read chat turns on demand: `cohub spaces sessions turns ls ' + chat.cohubId + ' --json`')
  }
  return { chat, lines: out }
}
