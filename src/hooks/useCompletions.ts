import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ForestState } from '../../shared/types'
import {
  COMPLETIONS_ALERTED_STORAGE_KEY,
  COMPLETIONS_STORAGE_KEY,
  addSeenCompletionKeys,
  buildCompletionAlerts,
  completionAlertCandidates,
  listCompletions,
  parseSeenCompletionKeys,
  serializeSeenCompletionKeys,
  unseenCompletionItems,
  type CompletionAlert,
  type CompletionItem,
} from '../lib/completions'

function readStoredKeys(storageKey: string): string[] | null {
  if (typeof window === 'undefined') return null
  try {
    return parseSeenCompletionKeys(window.localStorage.getItem(storageKey))
  } catch {
    return null
  }
}

function writeStoredKeys(storageKey: string, keys: Iterable<string>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey, serializeSeenCompletionKeys(keys))
  } catch {
    // Private browsing or a full quota must not break the map.
  }
}

function readStoredSeenKeys(): string[] | null {
  return readStoredKeys(COMPLETIONS_STORAGE_KEY)
}

function writeStoredSeenKeys(keys: Iterable<string>): void {
  writeStoredKeys(COMPLETIONS_STORAGE_KEY, keys)
}

function readStoredAlertedKeys(): string[] | null {
  return readStoredKeys(COMPLETIONS_ALERTED_STORAGE_KEY)
}

function writeStoredAlertedKeys(keys: Iterable<string>): void {
  writeStoredKeys(COMPLETIONS_ALERTED_STORAGE_KEY, keys)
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
  const alertedRef = useRef<Set<string> | null>(null)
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

  const ensureAlertedKeys = useCallback((): Set<string> => {
    if (alertedRef.current === null) {
      alertedRef.current = new Set(readStoredAlertedKeys() ?? [])
    }
    return alertedRef.current
  }, [])

  const pushAlerts = useCallback(
    (newItems: CompletionItem[]) => {
      if (newItems.length === 0) return
      const alerted = ensureAlertedKeys()
      const fresh = newItems.filter((item) => !alerted.has(item.key))
      if (fresh.length === 0) return
      // Persist before showing the banner so a reload (even an immediate one)
      // never repeats the same notification. These keys remain unseen/read
      // state, so the Done inbox still shows the unread result.
      for (const item of fresh) alerted.add(item.key)
      writeStoredAlertedKeys(alerted)
      alertSequence.current += 1
      const next = buildCompletionAlerts(fresh, `completion-${alertSequence.current}`)
      if (next.length === 0) return
      setAlerts((previous) => [...previous, ...next].slice(-4))
    },
    [ensureAlertedKeys],
  )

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
        const alerted = ensureAlertedKeys()
        for (const key of baseline) alerted.add(key)
        writeStoredAlertedKeys(alerted)
        setSeenVersion((version) => version + 1)
        return
      }
      const storedSet = new Set(stored)
      seenRef.current = storedSet
      knownKeysRef.current = allKeys
      const alerted = ensureAlertedKeys()
      if (readStoredAlertedKeys() === null) {
        // Upgrade path: these completions existed before banner history was
        // tracked, so do not replay them on the first reload after the update.
        for (const key of allKeys) alerted.add(key)
        writeStoredAlertedKeys(alerted)
      }
      setSeenVersion((version) => version + 1)
      pushAlerts(completionAlertCandidates(items, storedSet, alerted))
      return
    }

    const previousKeys = knownKeysRef.current
    const newItems = completionAlertCandidates(
      items.filter((item) => !previousKeys.has(item.key)),
      seen,
      ensureAlertedKeys(),
    )
    knownKeysRef.current = allKeys
    pushAlerts(newItems)
  }, [ensureAlertedKeys, items, pushAlerts, state])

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
