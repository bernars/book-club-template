// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'
import GoodreadsImportFlow from './GoodreadsImportFlow'

// Open Library allows about one search a second and asks apps not to make
// hundreds of single-book requests, so an import sends ten books at a time (#304).
const csv = [
  'Title,Author,My Rating,Date Read,Exclusive Shelf',
  ...Array.from({ length: 26 }, (_, i) => `Book ${i},Author ${i},0,,to-read`),
].join('\n')

const mockFetch = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', mockFetch)
  mockFetch.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function startImport(limited: boolean) {
  mockFetch.mockResolvedValue({ ok: true, json: async () => ({ results: [], ...(limited ? { limited } : {}) }) })
  const { container } = render(
    <GoodreadsImportFlow currentShelf={[]} onImportComplete={() => {}} onDismiss={() => {}} />
  )
  const file = Object.assign(new File([csv], 'goodreads.csv'), { text: async () => csv })
  await act(async () => {
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } })
    await vi.advanceTimersByTimeAsync(50)
  })
}

describe('Goodreads import — looking up books', () => {
  it('looks up ten books per request, over a second apart, when searches are limited', async () => {
    await startImport(true)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    await act(() => vi.advanceTimersByTimeAsync(1100))
    expect(mockFetch).toHaveBeenCalledTimes(2)
    await act(() => vi.advanceTimersByTimeAsync(1100 * 5))

    const batches = mockFetch.mock.calls.slice(1).map(([url, init]) => {
      expect(url).toBe('/api/books/lookup/batch')
      return JSON.parse(init.body).books.map((b: { title: string }) => b.title)
    })
    expect(batches.map(b => b.length)).toEqual([10, 10, 5])
    expect(batches.flat()).toEqual(Array.from({ length: 25 }, (_, i) => `Book ${i + 1}`))
  })

  it('looks up every book without waiting when searches are not limited', async () => {
    await startImport(false)
    expect(mockFetch).toHaveBeenCalledTimes(26)
  })
})
