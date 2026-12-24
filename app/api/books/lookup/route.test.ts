import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { normalizeNumbers, scoreTitleMatch, parseTitleAuthorQuery, isKnockoff } from './route'

// ── normalizeNumbers ───────────────────────────────────────────────────────────

describe('normalizeNumbers', () => {
  it('converts a two-digit number to words', () => {
    expect(normalizeNumbers('21 grams')).toBe('twenty one grams')
  })

  it('converts a round hundred to words', () => {
    expect(normalizeNumbers('100 years of solitude')).toBe('one hundred years of solitude')
  })

  it('converts a non-round hundred to words', () => {
    expect(normalizeNumbers('101 dalmatians')).toBe('one hundred one dalmatians')
  })

  it('converts numbers in the middle of a query', () => {
    expect(normalizeNumbers('the 39 steps')).toBe('the thirty nine steps')
  })

  it('leaves 4-digit numbers (years) unchanged', () => {
    expect(normalizeNumbers('1984')).toBe('1984')
    expect(normalizeNumbers('2001 a space odyssey')).toBe('2001 a space odyssey')
  })

  it('handles a query with no numbers unchanged', () => {
    expect(normalizeNumbers('the year of magical thinking')).toBe('the year of magical thinking')
  })

  it('leaves zero unchanged', () => {
    expect(normalizeNumbers('0 results')).toBe('0 results')
  })
})

// ── scoreTitleMatch ────────────────────────────────────────────────────────────

describe('scoreTitleMatch', () => {
  it('scores 3 for an exact match (case-insensitive)', () => {
    expect(scoreTitleMatch('the year of magical thinking', 'The Year of Magical Thinking')).toBe(3)
  })

  it('scores 3 for an exact match with extra whitespace', () => {
    expect(scoreTitleMatch('  pachinko  ', 'Pachinko')).toBe(3)
  })

  it('scores 2 when the title starts with the query', () => {
    expect(scoreTitleMatch('year of magical', 'Year of Magical Thinking')).toBe(2)
  })

  it('scores 1 when the title contains the query but does not start with it', () => {
    expect(scoreTitleMatch('magical thinking', 'The Year of Magical Thinking')).toBe(1)
  })

  it('scores 0 when the title does not contain the query at all', () => {
    expect(scoreTitleMatch('joan didion', 'Introduction to Music Theory')).toBe(0)
  })

  it('scores 0 for an empty query', () => {
    expect(scoreTitleMatch('', 'The Year of Magical Thinking')).toBe(0)
  })

  it('scores 0 for an empty title', () => {
    expect(scoreTitleMatch('pachinko', '')).toBe(0)
  })

  it('is case-insensitive for starts-with', () => {
    expect(scoreTitleMatch('THE YEAR', 'The Year of Magical Thinking')).toBe(2)
  })

  it('scores 3 when query uses digits and title uses words', () => {
    expect(scoreTitleMatch('100 years of solitude', 'One Hundred Years of Solitude')).toBe(3)
  })

  it('scores 3 when query uses words and title uses digits', () => {
    expect(scoreTitleMatch('one hundred years of solitude', '100 Years of Solitude')).toBe(3)
  })

  it('scores 2 when a digit-form query prefix matches a word-form title', () => {
    expect(scoreTitleMatch('100 years', 'One Hundred Years of Solitude')).toBe(2)
  })

  it('scores 0 when a digit-form title is a year and the query is different', () => {
    // "1984" must not match "one thousand nine hundred eighty four" — years are left as digits
    expect(scoreTitleMatch('one thousand nine hundred eighty four', '1984')).toBe(0)
  })
})

// ── GET handler — reranking and defensive paths ────────────────────────────────

// The GET handler makes parallel field-restricted fetch calls per request:
//   1. intitle:"<query>"  — books whose title matches the quoted phrase
//   2. inauthor:"<query>" — books whose author matches the quoted phrase
//   3. (only for "Title by Author" queries) a combined intitle+inauthor arm
// plus a plain unrestricted fallback query when the arms return < 3 results.
//
// Tests queue arm-specific responses with mockResolvedValueOnce; a default
// empty-OK response covers any remaining calls (retries, fallback).

const mockFetch = vi.fn()

beforeEach(() => {
  vi.stubEnv('GOOGLE_BOOKS_API_KEY', 'test-key')
  mockFetch.mockReset()
  mockFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [] }) })
  vi.stubGlobal('fetch', mockFetch)
  // Upstream failures are logged intentionally — keep test output clean.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function makeGoogleItem(title: string, authors = ['Some Author'], categories: string[] = []) {
  return {
    volumeInfo: {
      title,
      authors,
      description: null,
      categories,
      imageLinks: {},
    },
  }
}

function makeGoogleResponse(items: object[]) {
  return {
    ok: true,
    json: async () => ({ items }),
  }
}

/** Returns an empty-items response — convenience for the "other" parallel query. */
const emptyResponse = () => makeGoogleResponse([])

/** Decodes a mocked fetch URL, converting + back to spaces for readable assertions. */
function decodeUrl(u: unknown): string {
  return decodeURIComponent(String(u)).replace(/\+/g, ' ')
}

async function callRoute(query: string) {
  // Dynamically import after stubbing fetch so the module sees our mock.
  const { GET } = await import('./route')
  const url = `http://localhost/api/books/lookup?q=${encodeURIComponent(query)}`
  const res = await GET(new Request(url))
  return res.json() as Promise<{
    results: Array<{ title: string; author: string; cover_url: string | null }>
    error?: boolean
  }>
}

// ── reranking ──────────────────────────────────────────────────────────────────

describe('GET /api/books/lookup — reranking', () => {
  it('moves an exact title match to the top even when Google returns it last', async () => {
    // intitle: query returns adversarial order
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Introduction to Music Theory'),
      makeGoogleItem('Magical Thinking for Beginners'),
      makeGoogleItem('The Year of Magical Thinking'),
    ]))
    // inauthor: query returns nothing relevant
    mockFetch.mockResolvedValueOnce(emptyResponse())

    const { results } = await callRoute('The Year of Magical Thinking')
    expect(results[0].title).toBe('The Year of Magical Thinking')
  })

  it('preserves original Google order for results with equal scores', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Pachinko Extra'),
      makeGoogleItem('Pachinko Revisited'),
    ]))
    mockFetch.mockResolvedValueOnce(emptyResponse())

    const { results } = await callRoute('pachinko')
    // Both start with "Pachinko" so score 2 — original order preserved.
    expect(results[0].title).toBe('Pachinko Extra')
    expect(results[1].title).toBe('Pachinko Revisited')
  })

  it('drops a study-guide knockoff entirely and surfaces the real novel', async () => {
    // Simulates searching "100 years of solitude": Google returns the SparkNotes
    // guide first, but knockoff editions are filtered out of the results.
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('100 Years of Solitude (SparkNotes Literature Guide)', ['SparkNotes']),
      makeGoogleItem('One Hundred Years of Solitude', ['Gabriel Garcia Marquez']),
    ]))

    const { results } = await callRoute('100 years of solitude')
    expect(results[0].author).toBe('Gabriel Garcia Marquez')
    expect(results.some(r => r.title.includes('SparkNotes'))).toBe(false)
  })

  it('pushes irrelevant results (score 0) to the bottom', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Counterpoint and Harmony'),
      makeGoogleItem('The Year of Magical Thinking'),
    ]))
    mockFetch.mockResolvedValueOnce(emptyResponse())

    const { results } = await callRoute('The Year of Magical Thinking')
    expect(results[0].title).toBe('The Year of Magical Thinking')
    expect(results[1].title).toBe('Counterpoint and Harmony')
  })
})

// ── dual-query merge behaviour ─────────────────────────────────────────────────

describe('GET /api/books/lookup — dual-query merge', () => {
  it('includes books that appear only in the author search, not the title search', async () => {
    // intitle: finds nothing by Joan Didion
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Introduction to Journalism'),
    ]))
    // inauthor: finds her books
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('The Year of Magical Thinking', ['Joan Didion']),
      makeGoogleItem('Slouching Towards Bethlehem', ['Joan Didion']),
    ]))

    const { results } = await callRoute('joan didion')
    const titles = results.map(r => r.title)
    expect(titles).toContain('The Year of Magical Thinking')
    expect(titles).toContain('Slouching Towards Bethlehem')
  })

  it('deduplicates a book that appears in both the title and author results', async () => {
    // Both queries return Pachinko (realistic when the title and author both match).
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Pachinko', ['Min Jin Lee']),
    ]))
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Pachinko', ['Min Jin Lee']),
    ]))

    const { results } = await callRoute('pachinko')
    const pachinkoResults = results.filter(r => r.title === 'Pachinko')
    expect(pachinkoResults).toHaveLength(1)
  })

  it('treats different editions as distinct (same title, different author) — no dedup', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Hamlet', ['William Shakespeare']),
    ]))
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Hamlet', ['Folger Shakespeare Library ed.']),
    ]))

    const { results } = await callRoute('hamlet')
    expect(results).toHaveLength(2)
  })

  it('uses QUOTED intitle: and inauthor: phrases in the Google Books requests', async () => {
    // Unquoted phrases bind only the first word to the field — the root cause
    // of "ann patchett" returning summary knockoffs instead of her books.
    await callRoute('ann patchett')

    const urls: string[] = mockFetch.mock.calls.map((call: unknown[]) => String(call[0]))
    expect(urls.some(u => decodeUrl(u).includes('intitle:"ann patchett"'))).toBe(true)
    expect(urls.some(u => decodeUrl(u).includes('inauthor:"ann patchett"'))).toBe(true)
  })

  it('makes exactly two fetch calls when the field queries return enough results', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Pachinko', ['Min Jin Lee']),
      makeGoogleItem('Pachinko Revisited', ['Author Two']),
      makeGoogleItem('Pachinko Extra', ['Author Three']),
    ]))

    await callRoute('pachinko')

    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('adds a plain fallback query when the field queries return thin results', async () => {
    // Both field arms return nothing — Google relevance gets a shot.
    await callRoute('pachinko')

    expect(mockFetch).toHaveBeenCalledTimes(3)
    const lastUrl = decodeUrl(mockFetch.mock.calls[2][0])
    expect(lastUrl).not.toContain('intitle')
    expect(lastUrl).not.toContain('inauthor')
    expect(lastUrl).toContain('q=pachinko')
  })

  it('adds a combined intitle+inauthor arm for a "Title by Author" query', async () => {
    await callRoute('whistler by ann patchett')

    const urls = mockFetch.mock.calls.map((call: unknown[]) => decodeUrl(call[0]))
    expect(urls.some(u => u.includes('intitle:"whistler" inauthor:"ann patchett"'))).toBe(true)
  })

  it('ranks the parsed title as an exact match for a "Title by Author" query', async () => {
    // Combined arm finds the book; full-query scoring alone would give it 0.
    mockFetch.mockResolvedValueOnce(emptyResponse())
    mockFetch.mockResolvedValueOnce(emptyResponse())
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('The Whistler Companion', ['Someone Else']),
      makeGoogleItem('Whistler', ['Ann Patchett']),
    ]))

    const { results } = await callRoute('whistler by ann patchett')
    expect(results[0].title).toBe('Whistler')
    expect(results[0].author).toBe('Ann Patchett')
  })

  it('ranks the named author above same-title namesakes for a "Title by Author" query', async () => {
    // Reproduces production: intitle:"whistler" returns five books about the
    // painter, all titled "Whistler" — every one ties the Patchett book on
    // title score. Only an author-field match breaks the tie.
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Whistler', ['James McNeill Whistler']),
      makeGoogleItem('Whistler', ['Yvon Bizardel']),
      makeGoogleItem('Whistler', ['Mortimer Menpes']),
    ]))
    mockFetch.mockResolvedValueOnce(emptyResponse())
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Whistler', ['Ann Patchett']),
    ]))

    const { results } = await callRoute('whistler by ann patchett')
    expect(results[0].author).toBe('Ann Patchett')
  })

  it('caps the merged results at 8', async () => {
    const many = Array.from({ length: 12 }, (_, i) => makeGoogleItem(`Book ${i + 1}`, [`Author ${i + 1}`]))
    mockFetch.mockResolvedValueOnce(makeGoogleResponse(many))

    const { results } = await callRoute('book')
    expect(results).toHaveLength(8)
  })
})

// ── defensive paths ────────────────────────────────────────────────────────────

describe('GET /api/books/lookup — defensive paths', () => {
  it('returns empty results for a query shorter than 2 characters', async () => {
    const { results } = await callRoute('a')
    expect(results).toEqual([])
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('sets the error flag when queries fail and no results were found', async () => {
    // Non-retryable failure on all three calls (two arms + fallback).
    mockFetch.mockResolvedValue({ ok: false, status: 403 })

    const { results, error } = await callRoute('pachinko')
    expect(results).toEqual([])
    expect(error).toBe(true)
  })

  it('does NOT set the error flag for a genuine no-match (all queries answered)', async () => {
    const { results, error } = await callRoute('zzzz nonexistent book')
    expect(results).toEqual([])
    expect(error).toBeUndefined()
  })

  it('returns results without the error flag when only one parallel query fails', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([makeGoogleItem('Pachinko')]))
    mockFetch.mockResolvedValueOnce({ ok: false, status: 403 })

    const { results, error } = await callRoute('pachinko')
    expect(results).toHaveLength(1)
    expect(results[0].title).toBe('Pachinko')
    expect(error).toBeUndefined()
  })

  it('retries once on a 429 rate-limit response', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 429 })

    await callRoute('pachinko')

    // The intitle arm was attempted twice (429, then the default OK response).
    const intitleCalls = mockFetch.mock.calls.filter((call: unknown[]) =>
      decodeUrl(call[0]).includes('intitle')
    )
    expect(intitleCalls).toHaveLength(2)
  })

  it('filters out items with no title', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      { volumeInfo: { authors: ['An Author'] } },
      makeGoogleItem('Pachinko'),
    ]))
    mockFetch.mockResolvedValueOnce(emptyResponse())

    const { results } = await callRoute('pachinko')
    expect(results).toHaveLength(1)
    expect(results[0].title).toBe('Pachinko')
  })

  it('filters out items with no authors array', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      { volumeInfo: { title: 'Some Book' } },
      makeGoogleItem('Pachinko'),
    ]))
    mockFetch.mockResolvedValueOnce(emptyResponse())

    const { results } = await callRoute('pachinko')
    expect(results).toHaveLength(1)
    expect(results[0].title).toBe('Pachinko')
  })

  it('handles missing categories gracefully (no crash)', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      { volumeInfo: { title: 'Pachinko', authors: ['Min Jin Lee'] } },
    ]))
    mockFetch.mockResolvedValueOnce(emptyResponse())

    const { results } = await callRoute('pachinko')
    expect(results[0].title).toBe('Pachinko')
  })

  it('excludes summary knockoffs so an author search returns real books', async () => {
    // Reproduces the production failure: searching "ann patchett" returned
    // only third-party summaries and study guides.
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Summary of Tom Lake by Ann Patchett', ['GP SUMMARY']),
      makeGoogleItem('Study Guide: Bel Canto', ['Supersummary']),
    ]))
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Tom Lake', ['Ann Patchett']),
      makeGoogleItem('The Dutch House', ['Ann Patchett']),
      makeGoogleItem('Bel Canto', ['Ann Patchett']),
    ]))

    const { results } = await callRoute('ann patchett')
    expect(results.every(r => r.author === 'Ann Patchett')).toBe(true)
    expect(results).toHaveLength(3)
  })

  it('ranks books authored by the queried name above junk editions with the name in the title', async () => {
    // Reproduces the post-fix production quirk: the intitle arm returns junk
    // editions titled "... by Ann Patchett" (by other people), which outscored
    // the author's actual books because only titles were scored.
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Bel Canto by Ann Patchett', ['John O\'Carroll']),
      makeGoogleItem('State of Wonder by Ann Patchett', ['Cecilia Dowling']),
      makeGoogleItem('Cultural Evolution in Ann Patchett\'s Bel Canto', ['Kari Fisk']),
    ]))
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Tom Lake', ['Ann Patchett']),
      makeGoogleItem('The Dutch House', ['Ann Patchett']),
    ]))

    const { results } = await callRoute('ann patchett')
    expect(results[0].author).toBe('Ann Patchett')
    expect(results[1].author).toBe('Ann Patchett')
  })

  it('keeps knockoff-pattern results when the user explicitly searches for one', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      makeGoogleItem('Bel Canto Study Guide', ['Supersummary']),
    ]))

    const { results } = await callRoute('bel canto study guide')
    expect(results.some(r => r.title === 'Bel Canto Study Guide')).toBe(true)
  })

  it('converts http cover URLs to https', async () => {
    mockFetch.mockResolvedValueOnce(makeGoogleResponse([
      {
        volumeInfo: {
          title: 'Pachinko',
          authors: ['Min Jin Lee'],
          imageLinks: { thumbnail: 'http://books.google.com/cover.jpg' },
        },
      },
    ]))
    mockFetch.mockResolvedValueOnce(emptyResponse())

    const { results } = await callRoute('pachinko')
    expect(results[0].cover_url).toBe('https://books.google.com/cover.jpg')
  })
})

// ── parseTitleAuthorQuery ──────────────────────────────────────────────────────

describe('parseTitleAuthorQuery', () => {
  it('splits a simple "Title by Author" query', () => {
    expect(parseTitleAuthorQuery('whistler by ann patchett')).toEqual({
      title: 'whistler',
      author: 'ann patchett',
    })
  })

  it('splits on the LAST " by " when the title itself contains "by"', () => {
    expect(parseTitleAuthorQuery('standing by words by wendell berry')).toEqual({
      title: 'standing by words',
      author: 'wendell berry',
    })
  })

  it('returns null author when there is no " by " separator', () => {
    expect(parseTitleAuthorQuery('pachinko')).toEqual({ title: 'pachinko', author: null })
  })

  it('returns null author when the query starts with "by"', () => {
    expect(parseTitleAuthorQuery('by the sea')).toEqual({ title: 'by the sea', author: null })
  })

  it('returns null author when "by" ends the query', () => {
    expect(parseTitleAuthorQuery('whistler by')).toEqual({ title: 'whistler by', author: null })
  })

  it('is case-insensitive about the separator', () => {
    expect(parseTitleAuthorQuery('Whistler BY Ann Patchett')).toEqual({
      title: 'Whistler',
      author: 'Ann Patchett',
    })
  })
})

// ── isKnockoff ─────────────────────────────────────────────────────────────────

describe('isKnockoff', () => {
  it('flags summary titles', () => {
    expect(isKnockoff({ title: 'Summary of Tom Lake by Ann Patchett', author: 'GP SUMMARY' })).toBe(true)
  })

  it('flags study guide titles', () => {
    expect(isKnockoff({ title: 'Bel Canto (SparkNotes Literature Guide)', author: 'SparkNotes' })).toBe(true)
  })

  it('flags knockoff publishers posing as authors', () => {
    expect(isKnockoff({ title: 'Tom Lake', author: 'Instaread Summaries' })).toBe(true)
  })

  it('flags trivia and companion knockoff titles', () => {
    expect(isKnockoff({ title: 'Trivia: Commonwealth by Ann Patchett', author: 'Trivion Books' })).toBe(true)
    expect(isKnockoff({ title: 'Conversations on Commonwealth by Ann Patchett', author: 'Daily Books' })).toBe(true)
    expect(isKnockoff({ title: 'Bookclub in a Box Discusses the Novel Bel Canto', author: 'Marilyn Herbert' })).toBe(true)
  })

  it('does not flag a real novel', () => {
    expect(isKnockoff({ title: 'Tom Lake', author: 'Ann Patchett' })).toBe(false)
  })

  it('does not flag a real book with "guide" in a non-knockoff sense', () => {
    expect(isKnockoff({ title: 'The Hitchhiker\'s Guide to the Galaxy', author: 'Douglas Adams' })).toBe(false)
  })
})

// ── Clubs with no Google key ──────────────────────────────────────────────────

describe('GET /api/books/lookup — without a Google key (#304)', () => {
  const doc = (title: string, author: string, id = 'OL1W') => ({ key: `/works/${id}`, title, author_name: [author] })

  beforeEach(() => vi.stubEnv('GOOGLE_BOOKS_API_KEY', ''))

  it('makes one Open Library request, never Google, and says searches are limited', async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ docs: [doc('Pachinko', 'Min Jin Lee')] }) })

    const body = await callRoute('pachinko by min jin lee')

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const url = new URL(String(mockFetch.mock.calls[0][0]))
    expect(url.hostname).toBe('openlibrary.org')
    expect(url.searchParams.get('q')).toBe('pachinko min jin lee')
    expect(body).toMatchObject({ results: [{ title: 'Pachinko', open_library_id: 'OL1W' }], limited: true })
  })

  it('ranks an exact title above books that only mention it, and drops study guides', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ docs: [
        doc('Whistler in the Dark', 'Kathleen Ernst'),
        doc('Summary of Whistler', 'Quick Reads'),
        doc('Whistler', 'Ann Patchett'),
      ] }),
    })

    const { results } = await callRoute('whistler')
    expect(results.map((r: { title: string }) => r.title)).toEqual(['Whistler', 'Whistler in the Dark'])
  })

  it('sets the error flag when Open Library refuses the search', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 403 })
    expect(await callRoute('pachinko')).toEqual({ results: [], error: true, limited: true })
  })
})
