import type { Integration, SessionSnapshot, Target } from './integration'

/** Optional per-connection declarations. Window lookup is synchronous and cache-only. */
export interface ContextCapabilities {
  reportsContextUsage?: boolean
  supportsNativeFork?: boolean
  managesOwnCompaction?: boolean
  supportsModelRouting?: boolean
  supportsIncrementalSync?: boolean
  contextWindow?: (target: Target) => number | undefined
}

export function contextPolicy(adapter: Integration | undefined, snapshot: SessionSnapshot | undefined,
  runtime: Target, costLimit: number) {
  const caps = adapter?.contextCapabilities
  const routing = caps?.supportsModelRouting ?? adapter?.modelAware ?? false
  const usage = caps?.reportsContextUsage ?? (!caps && Boolean(snapshot?.sessionContext)) // legacy snapshots were opt-in
  const rotate = usage && !caps?.managesOwnCompaction
  const window = rotate ? caps?.contextWindow?.(runtime) : undefined
  // Reserve 20% for the next prompt and output. Not a tokenizer or a hard request limit.
  const capacity = window && Number.isSafeInteger(window) && window > 0
    ? Math.floor(window * 0.8) : Infinity
  return {
    target: routing ? runtime : undefined,
    incrementalSync: caps?.supportsIncrementalSync ?? adapter?.incrementalSync ?? false,
    nativeFork: caps?.supportsNativeFork ?? Boolean(adapter?.promptParams && !caps),
    sessionContext: snapshot?.sessionContext,
    maxContextTokens: rotate ? Math.min(costLimit, capacity) : Infinity,
    rotate,
  }
}
