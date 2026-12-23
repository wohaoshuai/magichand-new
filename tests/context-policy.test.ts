import { expect, it } from 'vitest'
import { contextPolicy } from '../server/context-policy'

const target = { model: 'm', provider: 'p' }
const snapshot = { sessionContext: { main: { tokens: 60000 } } }
it('keeps native DSH conservative and preserves legacy metered adapters', () => {
  expect(contextPolicy(undefined, undefined, target, 120000)).toMatchObject({
    target: undefined, nativeFork: false, incrementalSync: false, rotate: false,
  })
  expect(contextPolicy({ modelAware: true, incrementalSync: true, promptParams: () => ({}) }, snapshot, target, 120000))
    .toMatchObject({ target, incrementalSync: true, nativeFork: true, maxContextTokens: 120000 })
})
it('separates model capacity from cost cap and leaves compaction to opted-out adapters', () => {
  const policy = (size: number, own = false, cap = 120000) => contextPolicy({ contextCapabilities: {
    reportsContextUsage: true, managesOwnCompaction: own, contextWindow: () => size,
  } }, snapshot, target, cap)
  expect(policy(64000).maxContextTokens).toBe(51200)
  expect(policy(64000, false, Infinity).maxContextTokens).toBe(51200)
  expect(policy(256000).maxContextTokens).toBe(120000)
  expect(policy(NaN).maxContextTokens).toBe(120000)
  expect(policy(64000, true)).toMatchObject({ rotate: false, maxContextTokens: Infinity })
})
