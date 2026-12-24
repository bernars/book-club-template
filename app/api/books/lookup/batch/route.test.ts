import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { POST } from './route'

const mockFetch = vi.fn()
beforeEach(() => {
  mockFetch.mockReset()
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => ({ docs: [{ title: 'Circe', author_name: ['Madeline Miller'], cover_i: 1 }] }),
  })
  vi.stubGlobal('fetch', mockFetch)
})
afterEach(() => vi.unstubAllGlobals())

const post = (body: unknown) =>
  POST(new Request('http://localhost/api/books/lookup/batch', { method: 'POST', body: JSON.stringify(body) }))
const circe = { title: 'Circe', author: 'Madeline Miller' }

describe('POST /api/books/lookup/batch', () => {
  it('returns one match or null per book', async () => {
    const res = await post({ books: [circe, { title: 'Other', author: 'Person' }] })
    expect(await res.json()).toEqual({ matches: [expect.objectContaining(circe), null] })
  })

  it.each([
    ['no list', {}],
    ['an empty list', { books: [] }],
    ['more than ten', { books: Array(11).fill(circe) }],
    ['a book with no author', { books: [{ title: 'Circe' }] }],
  ])('refuses %s without calling Open Library', async (_, body) => {
    expect((await post(body)).status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})
