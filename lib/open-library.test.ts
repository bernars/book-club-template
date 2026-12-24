import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanQuery, getOpenLibraryDescription, matchOpenLibraryBooks, searchOpenLibrary } from './open-library'

const mockFetch = vi.fn()
const respond = (body: unknown) => ({ ok: true, json: async () => body })

beforeEach(() => {
  mockFetch.mockReset()
  vi.stubGlobal('fetch', mockFetch)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('cleanQuery', () => {
  it.each([
    ['Yesteryear: A Novel', 'yesteryear a novel'],
    ['Catch-22', 'catch 22'],
    ['The Fifth Season (The Broken Earth, #1) N.K. Jemisin', 'the fifth season n.k. jemisin'],
    ['War AND Peace?', 'war and peace'],
    ["Whistler's Angel", "whistler's angel"],
    ['???', ''],
  ])('turns %s into %s', (typed, cleaned) => {
    expect(cleanQuery(typed)).toBe(cleaned)
  })
})

describe('searchOpenLibrary', () => {
  it("uses the English edition's title and cover", async () => {
    mockFetch.mockResolvedValue(respond({ docs: [{
      key: '/works/OL274505W',
      title: 'Cien años de soledad',
      author_name: ['Gabriel García Márquez'],
      cover_i: 1,
      editions: { docs: [{ title: 'One Hundred Years of Solitude', cover_i: 2 }] },
    }] }))

    const { candidates } = await searchOpenLibrary('100 years of solitude')
    expect(candidates).toEqual([{
      title: 'One Hundred Years of Solitude',
      author: 'Gabriel García Márquez',
      description: null,
      cover_url: 'https://covers.openlibrary.org/b/id/2-M.jpg',
      is_nonfiction: false,
      open_library_id: 'OL274505W',
    }])
  })

  it('skips results with no usable title or author', async () => {
    mockFetch.mockResolvedValue(respond({ docs: [
      { title: 'Exit Party' },
      { author_name: ['Someone'] },
      { title: 'Catalog', author_name: ['[name missing]'] },
    ] }))
    expect(await searchOpenLibrary('exit party')).toEqual({ candidates: [], failed: false })
  })

  it.each([
    [['Biography', 'Artists'], true],
    [['Fiction, historical', 'History'], false],
    [['Nonfiction'], true],
    [[], false],
  ])('reads subjects %j as nonfiction: %s', async (subject, expected) => {
    mockFetch.mockResolvedValue(respond({ docs: [{ title: 'A', author_name: ['B'], subject }] }))
    const { candidates } = await searchOpenLibrary('a book')
    expect(candidates[0].is_nonfiction).toBe(expected)
  })

  it('waits over a second before retrying when the limit is reached', async () => {
    vi.useFakeTimers()
    mockFetch.mockResolvedValueOnce({ ok: false, status: 429 }).mockResolvedValueOnce(respond({ docs: [] }))

    const search = searchOpenLibrary('pachinko')
    await vi.advanceTimersByTimeAsync(1000)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(await search).toEqual({ candidates: [], failed: false })
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })
})

describe('matchOpenLibraryBooks', () => {
  it('finds every book with one request and returns the matches in order', async () => {
    mockFetch.mockResolvedValue(respond({ docs: [
      { title: 'Cien años de soledad', alternative_title: ['One Hundred Years of Solitude'], author_name: ['Gabriel García Márquez'], cover_i: 3 },
      { title: 'Circe and Other Stories', author_name: ['Madeline Miller'], cover_i: 9 },
      { title: 'Circe', author_name: ['Madeline Miller'] },
      { title: 'Circe', author_name: ['Madeline Miller'], cover_i: 1 },
      { title: 'Circe', author_name: ['Someone Else'], cover_i: 8 },
    ] }))

    const matches = await matchOpenLibraryBooks([
      { title: 'Circe', author: 'Madeline Miller' },
      { title: 'Not There', author: 'Nobody Known' },
      { title: '???', author: 'Nobody Known' },
      { title: 'One Hundred Years of Solitude', author: 'Gabriel Garcia Marquez' },
    ])

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(new URL(String(mockFetch.mock.calls[0][0])).searchParams.get('q')).not.toContain('""')
    expect(matches.map(m => m?.cover_url ?? null)).toEqual([
      'https://covers.openlibrary.org/b/id/1-M.jpg',
      null,
      null,
      'https://covers.openlibrary.org/b/id/3-M.jpg',
    ])
    // The import keeps the title from the member's own file.
    expect(matches[3]?.title).toBe('One Hundred Years of Solitude')
  })

  it('leaves out series names, subtitles and name suffixes', async () => {
    mockFetch.mockResolvedValue(respond({ docs: [] }))
    await matchOpenLibraryBooks([
      { title: 'The Fifth Season (The Broken Earth, #1)', author: 'N.K. Jemisin' },
      { title: 'Sapiens: A Brief History', author: 'Kurt Vonnegut Jr.' },
    ])
    expect(new URL(String(mockFetch.mock.calls[0][0])).searchParams.get('q')).toBe(
      '(title:"the fifth season" AND author:"jemisin") OR (title:"sapiens" AND author:"vonnegut")'
    )
  })

  it('returns no matches when Open Library refuses the request', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 403 })
    expect(await matchOpenLibraryBooks([{ title: 'Circe', author: 'Madeline Miller' }])).toEqual([null])
  })
})

describe('getOpenLibraryDescription', () => {
  it.each([
    ['plain text', 'A novel.'],
    ['an object', { type: '/type/text', value: 'A novel.' }],
  ])('reads a description stored as %s', async (_, description) => {
    mockFetch.mockResolvedValue(respond({ description }))
    expect(await getOpenLibraryDescription('OL1W')).toBe('A novel.')
  })

  it('returns null when there is none, or Open Library is down', async () => {
    mockFetch.mockResolvedValueOnce(respond({}))
    expect(await getOpenLibraryDescription('OL1W')).toBeNull()
    mockFetch.mockRejectedValueOnce(new Error('down'))
    expect(await getOpenLibraryDescription('OL1W')).toBeNull()
  })

  it.each(['../admin', 'OL1W/../../x', 'https://example.com', '', null, undefined, 5])(
    'never sends a request for %s',
    async id => {
      expect(await getOpenLibraryDescription(id)).toBeNull()
      expect(mockFetch).not.toHaveBeenCalled()
    }
  )
})
