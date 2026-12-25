import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readDrawFile, runCrudCommand, type CrudOptions } from '../scripts/draw-crud'

const tempDirs: string[] = []

function tempFile(name = 'draw.json'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'draw-crud-test-'))
  tempDirs.push(dir)
  return path.join(dir, name)
}

async function run(command: string, options: CrudOptions): Promise<Record<string, unknown>> {
  return runCrudCommand(command, options)
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('draw CRUD fast path', () => {
  it('creates a store and supports board add, archive, restore, delete', async () => {
    const file = tempFile()
    const created = await run('create', { file, title: 'Test Store', graph: 'main' })
    expect(created).toMatchObject({ ok: true, kind: 'store', title: 'Test Store', graph: 'main' })
    expect(readDrawFile(file).kind).toBe('store')

    const firstList = await run('list', { file })
    const firstBoardId = (firstList.boards as Array<{ id: string }>)[0].id

    const added = await run('add-board', { file, title: 'Second Board', graph: 'flow' })
    const secondBoardId = (added.board as { id: string }).id
    expect(added.activeBoardId).toBe(secondBoardId)
    expect((await run('list', { file })).boards).toHaveLength(2)

    const archived = await run('archive-board', { file, board: secondBoardId })
    expect(archived.activeBoardId).toBe(firstBoardId)
    expect((archived.board as { archived: boolean }).archived).toBe(true)
    expect((await run('list', { file })).activeBoardId).toBe(firstBoardId)

    await expect(run('archive-board', { file, board: firstBoardId })).rejects.toThrow(/last active board/)
    const restored = await run('restore-board', { file, board: secondBoardId })
    expect((restored.board as { archived: boolean }).archived).toBe(false)

    const deleted = await run('delete-board', { file, board: secondBoardId })
    expect((deleted.removed as { id: string }).id).toBe(secondBoardId)
    expect((await run('list', { file })).boards).toHaveLength(1)
    await expect(run('delete-board', { file, board: firstBoardId })).rejects.toThrow(/last board/)
  })

  it('adds/updates/queries/links/deletes nodes and graphs with validation', async () => {
    const file = tempFile()
    await run('create', { file, title: 'CRUD Store' })
    const boardId = ((await run('list', { file })).boards as Array<{ id: string }>)[0].id
    await run('add-graph', { file, id: 'workflow', title: 'Workflow' })

    const nodeA = await run('add-node', {
      file, graph: 'flow', id: 'a', title: 'Research', summary: 'Find data',
      points: 'one|two', phase: 'review', col: '0', row: '0',
    })
    expect(nodeA.node).toMatchObject({ id: 'a', title: 'Research', phase: 'review', col: 0, row: 0, points: ['one', 'two'] })
    expect(readDrawFile(file).raw).toBeTruthy()
    const nodeB = await run('add-node', {
      file, graph: 'flow', id: 'b', title: 'Draft', field: ['graph=workflow'],
    })
    expect(nodeB.node).toMatchObject({ id: 'b', graph: 'workflow', order: 2, col: 1, row: 0 })
    await expect(run('add-node', { file, graph: 'flow', id: 'a', title: 'Duplicate' })).rejects.toThrow(/already exists/)
    await expect(run('add-node', { file, graph: 'flow', id: 'c', title: 'Bad', field: ['graph=missing'] })).rejects.toThrow(/graph not found/)

    const edge = await run('add-edge', { file, graph: 'flow', from: 'a', to: 'b' })
    expect(edge.edge).toEqual({ from: 'a', to: 'b' })
    await expect(run('add-edge', { file, graph: 'flow', from: 'a', to: 'a' })).rejects.toThrow(/self-loop/)
    await expect(run('add-edge', { file, graph: 'flow', from: 'a', to: 'missing' })).rejects.toThrow(/to node not found/)
    await expect(run('add-edge', { file, graph: 'flow', from: 'a', to: 'b' })).rejects.toThrow(/already exists/)

    const updated = await run('update-node', {
      file, graph: 'flow', id: 'a', set: ['title=Research v2', 'summary=Updated facts'],
      field: ['points=x|y|z'], unset: ['phase'],
    })
    expect(updated.node).toMatchObject({ title: 'Research v2', summary: 'Updated facts', points: ['x', 'y', 'z'], phase: 'flow' })
    expect((updated.node as Record<string, unknown>).phase).toBe('flow')
    await expect(run('update-node', { file, graph: 'flow', id: 'a', set: ['id=rename'] })).rejects.toThrow(/cannot be changed/)
    await expect(run('update-node', { file, graph: 'flow', id: 'a', set: ['bogus=1'] })).rejects.toThrow(/unknown node field/)

    const found = await run('find', { file, query: 'updated' })
    expect(found.count).toBe(1)
    expect(found.matches).toEqual([
      { board: boardId, archived: false, graph: 'flow', node: expect.objectContaining({ id: 'a', title: 'Research v2' }) },
    ])
    const got = await run('get', { file, graph: 'flow', node: 'a' })
    expect(got.node).toMatchObject({ id: 'a', title: 'Research v2', points: ['x', 'y', 'z'] })

    const removed = await run('delete-node', { file, graph: 'flow', id: 'b' })
    expect(removed.removedEdges).toBe(1)
    const listFlow = await run('list', { file, graph: 'flow' })
    expect((listFlow.nodes as Array<{ id: string }>).map((node) => node.id)).toEqual(['a'])
    expect(listFlow.edges).toEqual([])

    await run('add-node', { file, graph: 'flow', id: 'b', title: 'Draft' })
    await run('add-edge', { file, graph: 'flow', from: 'a', to: 'b' })
    await expect(run('delete-edge', { file, graph: 'flow', from: 'a', to: 'missing' })).rejects.toThrow(/edge not found/)
    const deletedEdge = await run('delete-edge', { file, graph: 'flow', from: 'a', to: 'b' })
    expect(deletedEdge.removed).toBe(1)

    await run('add-node', { file, graph: 'flow', id: 'c', title: 'Child Ref', field: ['graph=workflow'] })
    const deletedGraph = await run('delete-graph', { file, id: 'workflow' })
    expect(deletedGraph.clearedRefs).toBe(1)
    const flowAfter = await run('get', { file, graph: 'flow' })
    const childRefs = (flowAfter.nodes as Array<{ id: string; graph?: string }>).filter((node) => node.graph)
    expect(childRefs).toEqual([])

    const graphUpdated = await run('update-graph', { file, graph: 'flow', set: ['title=Main Flow', 'subtitle=Sub'] })
    expect(graphUpdated.title).toBe('Main Flow')
    await expect(run('delete-graph', { file, id: 'flow' })).rejects.toThrow(/last graph/)
  })


  it('applies ordered batch operations in memory and leaves the file untouched on failure', async () => {
    const file = tempFile('batch.json')
    await run('create', { file, title: 'Batch Graph', id: 'board-1' })
    const batch = await run('batch', {
      file,
      ops: JSON.stringify([
        { command: 'add-board', id: 'board-2', title: 'Second', graph: 'flow' },
        { command: 'add-node', graph: 'flow', id: 'a', title: 'A' },
        { command: 'add-node', graph: 'flow', id: 'b', title: 'B' },
        { command: 'add-edge', graph: 'flow', from: 'a', to: 'b' },
        { command: 'update-node', graph: 'flow', id: 'a', set: ['summary=Done'] },
        { command: 'archive-board', board: 'board-2' },
        { command: 'restore-board', board: 'board-2' },
      ]),
    })
    expect(batch.count).toBe(7)
    expect((await run('get', { file, board: 'board-2', graph: 'flow', node: 'a' })).node).toMatchObject({ summary: 'Done' })
    const before = fs.readFileSync(file, 'utf8')
    await expect(run('batch', {
      file,
      ops: JSON.stringify([
        { command: 'add-node', graph: 'flow', id: 'c', title: 'C' },
        { command: 'add-edge', graph: 'flow', from: 'c', to: 'missing' },
      ]),
    })).rejects.toThrow(/to node not found/)
    expect(fs.readFileSync(file, 'utf8')).toBe(before)
    await expect(run('batch', { file, ops: JSON.stringify([{ command: 'create', title: 'x' }]) })).rejects.toThrow(/cannot use create/)
  })

  it('supports document files and document metadata updates', async () => {
    const file = tempFile('doc.json')
    await run('create', { file, kind: 'document', title: 'Doc Only', graph: 'main' })
    expect(readDrawFile(file).kind).toBe('document')
    await run('add-node', { file, graph: 'main', id: 'n1', title: 'Node One', summary: 'Synthetic' })
    const updated = await run('update-document', { file, set: ['title=Doc Renamed', 'subtitle=A subtitle'] })
    expect(updated.document).toMatchObject({ title: 'Doc Renamed', subtitle: 'A subtitle', startGraph: 'main', graphs: 1 })
    const list = await run('list', { file })
    expect(list).toMatchObject({ ok: true, kind: 'document', title: 'Doc Renamed', startGraph: 'main' })
    await expect(run('archive-board', { file, id: 'x' })).rejects.toThrow(/requires a board or store/)
    await expect(run('delete-board', { file, board: 'x' })).rejects.toThrow(/requires a store/)
    const validation = await run('validate', { file })
    expect(validation.valid).toBe(true)
  })


  it('keeps the agent guide synced to repo entrypoints and compact vs raw docs', () => {
    const guide = fs.readFileSync(path.resolve('draw/AGENTS.md'), 'utf8')
    const rootAgents = fs.readFileSync(path.resolve('AGENTS.md'), 'utf8')
    const readme = fs.readFileSync(path.resolve('draw/README.md'), 'utf8')
    const architecture = fs.readFileSync(path.resolve('draw/ARCHITECTURE.md'), 'utf8')
    expect(guide).toContain('draw:crud')
    expect(guide).toContain('draw:crud:bench')
    expect(guide).toContain('User data policy')
    expect(rootAgents).toContain('draw/AGENTS.md')
    expect(readme).toContain('AGENTS.md')
    expect(architecture).toContain('AGENTS.md')
    const baselineChars = ['draw/README.md', 'draw/ARCHITECTURE.md', 'draw/types.ts', 'draw/boards.ts', 'draw/data/default-document.ts']
      .reduce((total, file) => total + fs.readFileSync(path.resolve(file), 'utf8').length, 0)
    expect(guide.length).toBeLessThan(baselineChars * 0.2)
  })

  it('validates and fixes malformed draw files', async () => {
    const file = tempFile('raw.json')
    fs.writeFileSync(file, JSON.stringify({ version: '1.1', title: 'Legacy', graphs: { flow: { title: 'Flow', nodes: [{ id: 'n', title: 'Node', summary: 'x' }], edges: [] } } }))
    const before = await run('validate', { file })
    expect(before.valid).toBe(true)
    const fixed = await run('validate', { file, fix: true })
    expect(fixed.fixed).toBe(1)
    const state = readDrawFile(file)
    expect(state.kind).toBe('document')
    const doc = state.raw as { graphs: { flow: { nodes: Array<{ kicker?: string; order?: number; col?: number; row?: number }> } } }
    expect(doc.graphs.flow.nodes[0]).toMatchObject({ kicker: 'STEP', order: 1, col: 0, row: 0 })

    fs.writeFileSync(file, JSON.stringify({ version: '1.1', title: 'Broken', graphs: {} }))
    const broken = await run('validate', { file })
    expect(broken.valid).toBe(false)
    expect(broken.issues).toEqual([expect.stringContaining('does not normalize')])
    await expect(run('add-node', { file, graph: 'flow', id: 'n', title: 'x' })).rejects.toThrow(/graph not found/)
  })
})
