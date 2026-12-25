import fs from 'node:fs'
import path from 'node:path'
import { parentPort } from 'node:worker_threads'
import type { SessionRecord, TaskNode } from '../shared/types'
import { renderTreeBoard, type WriteTreeBoardsOptions } from './tree-board'

interface BoardRenderJob {
  storeDir: string
  sessions: SessionRecord[]
  nodes: TaskNode[]
  options: WriteTreeBoardsOptions
}

interface BoardRenderReply {
  ok: boolean
  written?: string[]
  error?: string
}

/** Off-main-thread Markdown render + async file write for dirty tree boards. */
parentPort?.on('message', async (job: BoardRenderJob) => {
  const written: string[] = []
  try {
    const dir = path.join(job.storeDir, 'boards')
    await fs.promises.mkdir(dir, { recursive: true })
    const chats = job.options.chats ?? {}
    for (const session of job.sessions) {
      if (session.archivedAt) continue
      const list = job.nodes.filter((node) => node.sessionId === session.id)
      const file = path.join(dir, `${session.id}.md`)
      const temp = `${file}.${process.pid}.${Date.now()}.async.tmp`
      const content = renderTreeBoard(session, list, {
        chats,
        storeDir: job.storeDir,
        chatHint: job.options.chatHint,
        helperPath: job.options.helperPath,
      })
      await fs.promises.writeFile(temp, content)
      await fs.promises.rename(temp, file)
      written.push(session.id)
    }
    const reply: BoardRenderReply = { ok: true, written }
    parentPort?.postMessage(reply)
  } catch (error) {
    const reply: BoardRenderReply = { ok: false, error: String(error), written }
    parentPort?.postMessage(reply)
  }
})
