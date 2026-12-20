import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ForestState } from '../../shared/types'
import {
  COMPLETIONS_STORAGE_KEY,
  addSeenCompletionKeys,
  buildCompletionAlerts,
  listCompletions,
  parseSeenCompletionKeys,
  serializeSeenCompletionKeys,
  unseenCompletionItems,
  type CompletionAlert,
  type CompletionItem,
} from '../lib/completions'

function readStoredSeenKeys(): string[] | null {
  if (typeof window === 'undefined') return null
  try {
    return parseSeenCompletionKeys(window.localStorage.getItem(COMPLETIONS_STORAGE_KEY))
  } catch {
    return null
  }
}

function writeStoredSeenKeys(keys: Iterable<string>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      COMPLETIONS_STORAGE_KEY,
      serializeSeenCompletionKeys(keys),
    )
  } catch {
    // Private browsing or a full quota must not break the map.
  }
}

/**
 * Tracks finished nodes across every active tree and remembers which ones the
 * person has already acknowledged. New finishes surface as transient alerts,
 * while an unseen count stays in the top bar until the inbox is opened.
 */
export function useCompletions(state: ForestState | null) {
  const items = useMemo(() => (state ? listCompletions(state) : []), [state])
  const itemsRef = useRef(items)
  itemsRef.current = items

  const seenRef = useRef<Set<string> | null>(null)
  const knownKeysRef = useRef<Set<string>>(new Set())
  const alertSequence = useRef(0)
  const [seenVersion, setSeenVersion] = useState(0)
  const [alerts, setAlerts] = useState<CompletionAlert[]>([])

  const unseenItems = useMemo(() => {
    const seen = seenRef.current
    if (!seen) return []
    return unseenCompletionItems(items, seen)
    // seenVersion is the signal that seenRef was mutated.
  }, [items, seenVersion])

  const pushAlerts = useCallback((newItems: CompletionItem[]) => {
    if (newItems.length === 0) return
    alertSequence.current += 1
    const next = buildCompletionAlerts(newItems, `completion-${alertSequence.current}`)
    if (next.length === 0) return
    setAlerts((previous) => [...previous, ...next].slice(-4))
  }, [])

  useEffect(() => {
    if (!state) return
    const allKeys = new Set(items.map((item) => item.key))
    const seen = seenRef.current

    if (seen === null) {
      const stored = readStoredSeenKeys()
      if (stored === null) {
        // First run: treat current history as the baseline so introducing the
        // inbox does not flood the person with old finished nodes.
        const baseline = new Set(allKeys)
        seenRef.current = baseline
        knownKeysRef.current = allKeys
        writeStoredSeenKeys(baseline)
        setSeenVersion((version) => version + 1)
        return
      }
      const storedSet = new Set(stored)
      seenRef.current = storedSet
      knownKeysRef.current = allKeys
      setSeenVersion((version) => version + 1)
      pushAlerts(items.filter((item) => !storedSet.has(item.key)))
      return
    }

    const previousKeys = knownKeysRef.current
    const newItems = items.filter(
      (item) => !previousKeys.has(item.key) && !seen.has(item.key),
    )
    knownKeysRef.current = allKeys
    pushAlerts(newItems)
  }, [items, pushAlerts, state])

  const markSeen = useCallback((keys: Iterable<string>) => {
    const added = Array.from(keys)
    if (added.length === 0) return
    const current = seenRef.current ?? new Set<string>()
    if (added.every((key) => current.has(key))) return
    const next = addSeenCompletionKeys(current, added)
    seenRef.current = new Set(next)
    writeStoredSeenKeys(next)
    setSeenVersion((version) => version + 1)
  }, [])

  const markAllCompletionsSeen = useCallback(() => {
    markSeen(itemsRef.current.map((item) => item.key))
  }, [markSeen])

  const markNodeCompletionsSeen = useCallback(
    (nodeId: string) => {
      markSeen(
        itemsRef.current.filter((item) => item.node.id === nodeId).map((item) => item.key),
      )
    },
    [markSeen],
  )

  const dismissCompletionAlert = useCallback((alertId: string) => {
    setAlerts((previous) => previous.filter((alert) => alert.id !== alertId))
  }, [])

  const clearCompletionAlerts = useCallback(() => setAlerts([]), [])

  return {
    items,
    unseenItems,
    unseenKeys: useMemo(() => new Set(unseenItems.map((item) => item.key)), [unseenItems]),
    unseenCount: unseenItems.length,
    alerts,
    markAllCompletionsSeen,
    markNodeCompletionsSeen,
    dismissCompletionAlert,
    clearCompletionAlerts,
  }
}
