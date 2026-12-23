import { expect, it, vi } from 'vitest'
import { modelCatalog } from '../model-catalog'

it('shares a single catalog request and never borrows a window from a different provider', async () => {
  const request = vi.fn().mockResolvedValue({ models: [
    { id: 'same', provider: 'a', contextWindow: 64000 },
    { id: 'same', provider: 'b', contextWindow: -1 },
  ] })
  const catalog = modelCatalog(request)
  const target = { model: 'same', provider: 'a' }
  catalog.refresh()
  expect(catalog.contextWindow(target)).toBeUndefined()
  await Promise.all([catalog.load(), catalog.load()])
  expect(catalog.contextWindow(target)).toBe(64000)
  expect(catalog.contextWindow({ ...target, provider: 'b' })).toBeUndefined()
  expect(catalog.contextWindow({ ...target, provider: 'other' })).toBeUndefined()
  expect(request).toHaveBeenCalledTimes(1)
})

it('backs off after a failed catalog lookup without blocking dispatch', async () => {
  const request = vi.fn().mockRejectedValue(new Error('offline'))
  const catalog = modelCatalog(request)
  catalog.refresh()
  await expect(catalog.load()).rejects.toThrow('offline')
  catalog.refresh()
  expect(catalog.contextWindow({ model: 'm', provider: 'p' })).toBeUndefined()
  expect(request).toHaveBeenCalledTimes(1)
})
