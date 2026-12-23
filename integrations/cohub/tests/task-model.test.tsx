import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ForestStore } from '../../../server/store'
import { resolveModelChoice } from '../model-settings'
import { modelBadge } from '../server'
import type { RuntimeInfo } from '../../../shared/types'
import { TaskSummary } from '../../../src/components/TaskSummary'
import { ModelBadge } from '../../../src/components/ModelBadge'

const fast = resolveModelChoice({ preset: 'fast' }, [])!
const daily = resolveModelChoice({ preset: 'daily' }, [])!
const runtime: RuntimeInfo = {
  mode: 'live', status: 'ready', label: 'Test', error: null, cwd: '/tmp', pendingApprovals: [], ...daily,
}
let dir: string
let store: ForestStore
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-task-model-'))
  store = new ForestStore(path.join(dir, 'state.json'), runtime)
})
afterEach(() => {
  store.persist()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('per-run Fast label', () => {
  it('shows the model on the card and detail, independently of Runtime and chat reuse', () => {
    const { node } = store.createTask({ prompt: 'Review', mode: 'new' })
    store.setRuntime(fast)
    expect(node.execBadge).toBeUndefined()
    const running = store.updateNode(node.id, { status: 'running', execModel: fast.model, execBadge: modelBadge(fast.model) })
    store.setRuntime(daily)
    const card = renderToStaticMarkup(<TaskSummary node={running} index={0} />)
    expect(card).toContain('>F</span>')
    expect(card).not.toContain('>FAST<')
    expect(card).toContain('Fast · gpt-6.3-astra')
    store.updateNode(node.id, { status: 'done', result: 'OK' })
    store.persist()
    const restored = new ForestStore(path.join(dir, 'state.json'), runtime).nodeById(node.id)!
    expect(renderToStaticMarkup(<ModelBadge node={restored} detail />)).toContain('>gpt-6.3-astra<')
    for (const execModel of [daily.model, undefined, 'another-fast-model']) {
      const other = { ...restored, execModel, execBadge: modelBadge(execModel) }
      expect(renderToStaticMarkup(<TaskSummary node={other} index={1} />)).not.toContain('model-badge')
      expect(renderToStaticMarkup(<ModelBadge node={other} detail />)).toBe('')
    }
  })

  it('does not advertise the previous run while waiting for a restart slot', () => {
    const { node } = store.createTask({ prompt: 'Continue', mode: 'new' })
    store.updateNode(node.id, { status: 'running', execModel: fast.model, execBadge: modelBadge(fast.model), result: 'partial' })
    store.persist()
    const restored = new ForestStore(path.join(dir, 'state.json'), runtime).nodeById(node.id)!
    expect(restored).toMatchObject({ status: 'queued', result: 'partial', resumeRequested: true })
    expect(restored.execModel).toBeUndefined()
  })

  it('keeps the original label on edit, but clears it on a fresh attempt', () => {
    const { node } = store.createTask({ prompt: 'Draft', mode: 'new' })
    store.updateNode(node.id, { status: 'done', execModel: fast.model, execBadge: modelBadge(fast.model) })
    expect(store.updateNodeContent(node.id, { content: 'Edited' }).node.execBadge?.label).toBe('Fast')
    expect(store.updateNodeContent(node.id, { content: 'Edited', reevaluate: true }).node.execModel).toBeUndefined()
    store.updateNode(node.id, { status: 'error', execModel: fast.model, execBadge: modelBadge(fast.model) })
    expect(store.retryFailedNode(node.id).node.execModel).toBeUndefined()
    store.updateNode(node.id, { status: 'running', execModel: fast.model, execBadge: modelBadge(fast.model), execDshSessionId: 'worker' })
    expect(store.stopNode(node.id).node.execBadge?.label).toBe('Fast')
    expect(store.resumeNode(node.id).node.execModel).toBeUndefined()
  })
})
