import { describe, expect, it } from 'vitest'
import { parseLooseTables, parseMapResult } from '../server/map-protocol'

describe('map result protocol', () => {
  it('leaves ordinary answers unchanged', () => {
    expect(parseMapResult('The build passed.\n\n```ts\nconst x = 1\n```')).toEqual({
      text: 'The build passed.\n\n```ts\nconst x = 1\n```',
      artifacts: [],
    })
  })

  it('extracts intent/outcome and removes the metadata block', () => {
    const parsed = parseMapResult(
      'Found the requested count.\n\n```magic-meta\nintent: 查询最新用户数量\noutcome: 读取快照，确认当前用户数\n```',
    )
    expect(parsed.text).toBe('Found the requested count.')
    expect(parsed.intent).toBe('查询最新用户数量')
    expect(parsed.outcome).toBe('读取快照，确认当前用户数')
  })

  it('lifts a marked table into a result node and keeps its position', () => {
    const parsed = parseMapResult(
      [
        'Here is the comparison:',
        '',
        '```magic-table title="Data sources"',
        '| Source | Rows |',
        '| --- | ---: |',
        '| Snapshots | 128 |',
        '| Sessions | 42 |',
        '```',
        '',
        'The snapshot is newer.',
      ].join('\n'),
    )
    expect(parsed.text).toContain('[Result node: Data sources]')
    expect(parsed.text).toContain('The snapshot is newer.')
    expect(parsed.artifacts).toEqual([
      {
        kind: 'table',
        title: 'Data sources',
        columns: ['Source', 'Rows'],
        rows: [
          ['Snapshots', '128'],
          ['Sessions', '42'],
        ],
      },
    ])
  })

  it('does not treat ordinary fenced code as a result table', () => {
    const parsed = parseMapResult(
      'Example:\n\n```\n| a | b |\n| --- | --- |\n| 1 | 2 |\n```',
    )
    expect(parsed.artifacts).toEqual([])
    expect(parsed.text).toContain('| a | b |')
    expect(parseLooseTables(parsed.text)).toEqual([])
  })

  it('parses loose tables outside fences for the fallback path', () => {
    expect(
      parseLooseTables('| Name | Value |\n| --- | --- |\n| one | 1 |'),
    ).toEqual([
      {
        kind: 'table',
        title: 'Table 1',
        columns: ['Name', 'Value'],
        rows: [['one', '1']],
      },
    ])
  })
})
