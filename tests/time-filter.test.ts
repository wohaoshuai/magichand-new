import { describe, expect, it } from 'vitest'
import type { TaskNode } from '../shared/types'
import {
  ACTIVE_NEW_QUICK_FILTER,
  BROWSER_TIME_ZONE,
  EMPTY_NODE_FILTER,
  FILTER_TIME_ZONE_STORAGE_KEY,
  activeNodeFilterRuleCount,
  browserTimeZone,
  countNodeFilters,
  filterNodes,
  isActiveNewQuickFilter,
  isNodeFilterActive,
  listFilterTimeZones,
  nodeMatchesTimeRange,
  parseFilterTimeZonePreference,
  parseNodeFilter,
  parseNodeFiltersByProject,
  readStoredFilterTimeZone,
  resolveFilterTimeZone,
  serializeNodeFilter,
  serializeNodeFiltersByProject,
  setNodeFilterForProject,
  startOfZonedDay,
  toggleActiveNewQuickFilter,
  toggleNodeTimeRange,
  type NodeFilterState,
} from '../src/lib/node-filter'

function node(id: string, updatedAt: string, overrides: Partial<TaskNode> = {}): TaskNode {
  return {
    id,
    sessionId: 'session_1',
    parentId: null,
    title: `Task ${id}`,
    prompt: 'Do the thing',
    status: 'done',
    result: 'Finished',
    error: null,
    createdAt: updatedAt,
    updatedAt,
    startedAt: null,
    completedAt: updatedAt,
    dshMessageId: null,
    finishReason: 'completed',
    durationMs: null,
    todos: [],
    activity: [],
    resultReadAt: updatedAt,
    ...overrides,
  }
}

function timeFilter(timeRange: NodeFilterState['timeRange']): NodeFilterState {
  return { statuses: [], kinds: [], timeRange }
}

const NOW = Date.parse('2026-12-21T12:00:00.000Z')

describe('node time filters', () => {
  it('filters by the node last-update timestamp for relative presets', () => {
    const nodes = [
      node('30m', '2026-12-21T11:30:00.000Z'),
      node('2h', '2026-12-21T10:00:00.000Z'),
      node('5h', '2026-12-21T07:00:00.000Z'),
      node('13h', '2026-12-20T23:00:00.000Z'),
      node('25h', '2026-12-20T11:00:00.000Z'),
      node('6d', '2026-12-15T12:00:00.000Z'),
      node('20d', '2026-12-01T12:00:00.000Z'),
      node('40d', '2026-11-11T12:00:00.000Z'),
    ]
    const ids = (range: NodeFilterState['timeRange']) =>
      filterNodes(nodes, timeFilter(range), { now: NOW, timeZone: 'UTC' }).map(
        (item) => item.id,
      )

    expect(ids('all')).toHaveLength(nodes.length)
    expect(ids('1h')).toEqual(['30m'])
    expect(ids('3h')).toEqual(['30m', '2h'])
    expect(ids('12h')).toEqual(['30m', '2h', '5h'])
    expect(ids('24h')).toEqual(['30m', '2h', '5h', '13h'])
    expect(ids('7d')).toEqual(['30m', '2h', '5h', '13h', '25h', '6d'])
    expect(ids('30d')).toEqual(['30m', '2h', '5h', '13h', '25h', '6d', '20d'])
  })

  it('keeps running and done nodes updated after the filter clock last ticked', () => {
    // The live clock refreshes every 30s, so a task that updates between ticks
    // is newer than the supplied `now`. It must not be treated as future and
    // dropped from the filtered view.
    const running = node('running', '2026-12-21T12:00:12.000Z', {
      status: 'running',
      result: '',
      resultReadAt: undefined,
      completedAt: null,
    })
    const done = node('done', '2026-12-21T12:00:11.000Z')
    expect(
      filterNodes([running, done], timeFilter('today'), {
        now: NOW,
        timeZone: 'UTC',
      }).map((item) => item.id),
    ).toEqual(['running', 'done'])
    expect(
      filterNodes([running, done], timeFilter('1h'), {
        now: NOW,
        timeZone: 'UTC',
      }).map((item) => item.id),
    ).toEqual(['running', 'done'])
    expect(
      nodeMatchesTimeRange(running, 'today', { now: NOW, timeZone: 'UTC' }),
    ).toBe(true)
    expect(
      countNodeFilters([running, done], { now: NOW, timeZone: 'UTC' }).time['1h'],
    ).toBe(2)
  })

  it('falls back to createdAt when updatedAt is missing or invalid', () => {
    const fallback = node('fallback', '', {
      createdAt: '2026-12-21T11:00:00.000Z',
    })
    const invalid = node('invalid', 'not-a-date', {
      createdAt: '2026-12-21T10:30:00.000Z',
    })
    expect(
      filterNodes([fallback, invalid], timeFilter('3h'), {
        now: NOW,
        timeZone: 'UTC',
      }).map((item) => item.id),
    ).toEqual(['fallback', 'invalid'])
  })
})

describe('Today time zone boundaries', () => {
  const now = Date.parse('2026-12-21T00:47:00.000Z')

  it('resolves local midnight in the configured time zone', () => {
    expect(new Date(startOfZonedDay(now, 'UTC')).toISOString()).toBe(
      '2026-12-21T00:00:00.000Z',
    )
    expect(new Date(startOfZonedDay(now, 'Asia/Shanghai')).toISOString()).toBe(
      '2026-12-20T16:00:00.000Z',
    )
    expect(new Date(startOfZonedDay(now, 'America/Los_Angeles')).toISOString()).toBe(
      '2026-12-20T08:00:00.000Z',
    )
    expect(new Date(startOfZonedDay(now, 'Asia/Kolkata')).toISOString()).toBe(
      '2026-12-20T18:30:00.000Z',
    )
    expect(new Date(startOfZonedDay(now, 'Pacific/Kiritimati')).toISOString()).toBe(
      '2026-12-20T10:00:00.000Z',
    )
  })

  it('handles daylight-saving transitions when finding day start', () => {
    // DST begins in New York on 2026-03-08 and ends on 2026-11-01.
    expect(
      new Date(
        startOfZonedDay(Date.parse('2026-03-08T12:00:00.000Z'), 'America/New_York'),
      ).toISOString(),
    ).toBe('2026-03-08T05:00:00.000Z')
    expect(
      new Date(
        startOfZonedDay(Date.parse('2026-11-01T12:00:00.000Z'), 'America/New_York'),
      ).toISOString(),
    ).toBe('2026-11-01T04:00:00.000Z')
  })

  it('applies the same instant differently depending on the selected zone', () => {
    const edge = node('edge', '2026-12-20T15:59:59.000Z')
    const morning = node('morning', '2026-12-20T16:00:00.000Z')
    const nodes = [edge, morning]

    expect(
      filterNodes(nodes, timeFilter('today'), {
        now,
        timeZone: 'Asia/Shanghai',
      }).map((item) => item.id),
    ).toEqual(['morning'])
    expect(
      filterNodes(nodes, timeFilter('today'), {
        now,
        timeZone: 'America/Los_Angeles',
      }).map((item) => item.id),
    ).toEqual(['edge', 'morning'])
    expect(
      filterNodes(nodes, timeFilter('today'), {
        now,
        timeZone: 'UTC',
      }),
    ).toEqual([])
  })

  it('treats a node exactly at local midnight as today and excludes the instant before', () => {
    const before = node('before', '2026-12-20T15:59:59.999Z')
    const boundary = node('boundary', '2026-12-20T16:00:00.000Z')
    expect(
      nodeMatchesTimeRange(before, 'today', { now, timeZone: 'Asia/Shanghai' }),
    ).toBe(false)
    expect(
      nodeMatchesTimeRange(boundary, 'today', { now, timeZone: 'Asia/Shanghai' }),
    ).toBe(true)
  })
})

describe('time zone preference helpers', () => {
  it('defaults to auto/browser time zone and validates stored zones', () => {
    expect(parseFilterTimeZonePreference(null)).toBe(BROWSER_TIME_ZONE)
    expect(parseFilterTimeZonePreference('auto')).toBe(BROWSER_TIME_ZONE)
    expect(parseFilterTimeZonePreference('')).toBe(BROWSER_TIME_ZONE)
    expect(parseFilterTimeZonePreference('Mars/Olympus')).toBe(BROWSER_TIME_ZONE)
    expect(parseFilterTimeZonePreference('Asia/Tokyo')).toBe('Asia/Tokyo')
    expect(parseFilterTimeZonePreference('Europe/London')).toBe('Europe/London')
    expect(resolveFilterTimeZone('auto')).toBe(browserTimeZone())
    expect(resolveFilterTimeZone('Asia/Tokyo')).toBe('Asia/Tokyo')
    expect(resolveFilterTimeZone('bogus')).toBe(browserTimeZone())
  })

  it('reads the saved preference and lists picker options', () => {
    expect(
      readStoredFilterTimeZone((key) =>
        key === FILTER_TIME_ZONE_STORAGE_KEY ? 'America/Chicago' : null,
      ),
    ).toBe('America/Chicago')
    expect(readStoredFilterTimeZone(() => null)).toBe(BROWSER_TIME_ZONE)

    const zones = listFilterTimeZones()
    expect(zones).toContain('UTC')
    expect(zones).toContain('Asia/Shanghai')
    expect(zones).toContain(browserTimeZone())
    expect(new Set(zones).size).toBe(zones.length)
  })
})

describe('time rules in filter state', () => {
  it('counts and serializes time rules alongside status and type rules', () => {
    const nodes = [
      node('recent', '2026-12-21T11:00:00.000Z'),
      node('older', '2026-12-21T05:00:00.000Z'),
      node('oldest', '2026-12-19T11:00:00.000Z'),
    ]
    const counts = countNodeFilters(nodes, { now: NOW, timeZone: 'UTC' })
    expect(counts.time).toEqual({
      all: 3,
      today: 2,
      '1h': 1,
      '3h': 1,
      '12h': 2,
      '24h': 2,
      '7d': 3,
      '30d': 3,
    })

    const state = toggleNodeTimeRange(
      { statuses: ['done'], kinds: ['task'], timeRange: 'all' },
      '3h',
    )
    expect(state.timeRange).toBe('3h')
    expect(isNodeFilterActive(state)).toBe(true)
    expect(activeNodeFilterRuleCount(state)).toBe(3)
    expect(parseNodeFilter(serializeNodeFilter(state))).toEqual(state)
    expect(serializeNodeFilter(timeFilter('all'))).toBe('off')

    // Older saved JSON without timeRange keeps working as "all".
    expect(
      parseNodeFilter(JSON.stringify({ statuses: ['done'], kinds: [] })),
    ).toEqual({ statuses: ['done'], kinds: [], timeRange: 'all' })
    expect(
      parseNodeFilter(
        JSON.stringify({ statuses: [], kinds: [], timeRange: 'yesterday' }),
      ),
    ).toEqual(EMPTY_NODE_FILTER)
    expect(parseNodeFilter('active-new')).toEqual({
      statuses: ['active', 'new'],
      kinds: [],
      timeRange: 'all',
    })
  })

  it('toggles time presets as a single choice', () => {
    let state = toggleNodeTimeRange(EMPTY_NODE_FILTER, 'today')
    expect(state.timeRange).toBe('today')
    state = toggleNodeTimeRange(state, '3h')
    expect(state.timeRange).toBe('3h')
    expect(toggleNodeTimeRange(state, '3h').timeRange).toBe('all')
    expect(toggleNodeTimeRange(state, 'all').timeRange).toBe('all')
  })

  it('keeps time rules per project and with the Active & new preset', () => {
    const withTime: NodeFilterState = {
      statuses: ['active'],
      kinds: [],
      timeRange: '3h',
    }
    expect(isActiveNewQuickFilter(withTime)).toBe(false)
    expect(
      isActiveNewQuickFilter({ ...ACTIVE_NEW_QUICK_FILTER, timeRange: '3h' }),
    ).toBe(false)
    expect(toggleActiveNewQuickFilter(withTime)).toEqual(ACTIVE_NEW_QUICK_FILTER)

    const byProject = setNodeFilterForProject({}, 'session_a', withTime)
    expect(byProject.session_a).toEqual(withTime)
    expect(parseNodeFiltersByProject(serializeNodeFiltersByProject(byProject))).toEqual(
      byProject,
    )
  })

  it('combines time with status and type using AND', () => {
    const nodes = [
      node('fresh-done', '2026-12-21T11:00:00.000Z'),
      node('fresh-running', '2026-12-21T11:00:00.000Z', {
        status: 'running',
        result: '',
        resultReadAt: undefined,
      }),
      node('old-done', '2026-12-19T11:00:00.000Z'),
    ]
    const filter: NodeFilterState = {
      statuses: ['done'],
      kinds: ['task'],
      timeRange: '3h',
    }
    expect(
      filterNodes(nodes, filter, { now: NOW, timeZone: 'UTC' }).map(
        (item) => item.id,
      ),
    ).toEqual(['fresh-done'])
  })
})
