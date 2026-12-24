import type { BookCandidate } from '@/app/api/books/lookup/route'

/**
 * Open Library book search, for clubs with no Google Books key (#304).
 *
 * It needs no key, but allows about one request a second, so a search is one
 * request, not several in parallel like the Google search. It sends no contact
 * details: identifying with an email would raise the limit, but would share the
 * organizer's address.
 */

const BASE = 'https://openlibrary.org'
const HEADERS = { 'User-Agent': 'BookClubApp/1.0' }
const RETRY_DELAY_MS = 1100
const ONE_DAY = 60 * 60 * 24

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504])
const WORK_ID = /^OL\d+W$/

interface OpenLibraryDoc {
  key?: string
  title?: string
  alternative_title?: string[]
  author_name?: string[]
  cover_i?: number
  subject?: string[]
  editions?: { docs?: Array<{ title?: string; cover_i?: number }> }
}

/** Fetches JSON, retrying once. Returns null when Open Library didn't answer. */
async function fetchJson(url: string, attempts: number): Promise<unknown | null> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      // Cached for a day: Open Library asks apps to cache, and repeat searches
      // then don't count toward its limit.
      const res = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(8000),
        next: { revalidate: ONE_DAY },
      })
      if (res.ok) return await res.json()
      console.error(`Open Library request failed with status ${res.status} (attempt ${attempt}): ${url}`)
      if (!RETRYABLE_STATUSES.has(res.status)) return null
    } catch (err) {
      console.error(`Open Library request threw (attempt ${attempt}): ${url}`, err)
    }
    if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS))
  }
  return null
}

/**
 * Makes typed text safe for Open Library's search, which gives some characters
 * a meaning: "Yesteryear: A Novel" would search a field called "Yesteryear".
 * Capitalized AND, OR and NOT are commands too, so the text is lowercased.
 * A trailing "(Series, #1)", as in Goodreads titles, is dropped.
 */
export function cleanQuery(query: string): string {
  return query
    .replace(/\([^)]*#\d[^)]*\)/g, ' ')
    .replace(/[:"()[\]{}^~*?\\/+\-!&|<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** Best guess from the subjects, which are often missing. Fiction wins a tie. */
function isNonfiction(subjects: string[]): boolean {
  if (subjects.some(s => /\bfiction\b|\bnovels?\b|\bstories\b/i.test(s) && !/non.?fiction/i.test(s))) return false
  return subjects.some(s => /non.?fiction|biography|memoir|history|true crime|science|self.?help/i.test(s))
}

const coverUrl = (id: number | undefined) =>
  id && id > 0 ? `https://covers.openlibrary.org/b/id/${id}-M.jpg` : null

export async function searchOpenLibrary(
  query: string
): Promise<{ candidates: BookCandidate[]; failed: boolean }> {
  const cleaned = cleanQuery(query)
  if (!cleaned) return { candidates: [], failed: false }

  const url = new URL('/search.json', BASE)
  url.searchParams.set('q', cleaned)
  url.searchParams.set('limit', '20')
  // `lang` picks the English edition of each book, so a translated book comes
  // back as "One Hundred Years of Solitude", not "Cien años de soledad".
  url.searchParams.set('lang', 'en')
  url.searchParams.set(
    'fields',
    'key,title,author_name,cover_i,subject,editions,editions.title,editions.cover_i'
  )

  const data = (await fetchJson(url.toString(), 2)) as { docs?: OpenLibraryDoc[] } | null
  if (!data) return { candidates: [], failed: true }

  const candidates = (data.docs ?? []).flatMap((doc): BookCandidate[] => {
    const edition = doc.editions?.docs?.[0]
    const title = (edition?.title ?? doc.title)?.trim().replace(/\.$/, '')
    const author = doc.author_name?.[0]?.trim()
    if (!title || !author || author.startsWith('[')) return []

    const workId = doc.key?.replace('/works/', '')
    return [{
      title,
      author,
      description: null,
      cover_url: coverUrl(edition?.cover_i ?? doc.cover_i),
      is_nonfiction: isNonfiction(doc.subject ?? []),
      ...(workId && WORK_ID.test(workId) ? { open_library_id: workId } : {}),
    }]
  })

  return { candidates, failed: false }
}

export type BookToMatch = { title: string; author: string }
export const MAX_BATCH = 10

/** Lowercase letters and digits only, without accents, for comparing names. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

/** The title without its subtitle, which editions often word differently. */
const mainTitle = (title: string) => cleanQuery(title.split(/:\s/)[0])

const surname = (author: string) =>
  cleanQuery(author.replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, '')).split(' ').pop() ?? ''

/**
 * Finds several known books with one request, for the Goodreads import: Open
 * Library asks apps not to make hundreds of single-book requests. Returns one
 * match or null per book, in order.
 *
 * It doesn't ask for English editions like searchOpenLibrary does. That takes
 * up to 10 seconds for a batch, and the import keeps the title from the file.
 */
export async function matchOpenLibraryBooks(books: BookToMatch[]): Promise<(BookCandidate | null)[]> {
  const wanted = books.map(b => ({ title: mainTitle(b.title), surname: surname(b.author) }))
  const clauses = wanted
    .filter(w => w.title && w.surname)
    .map(w => `(title:"${w.title}" AND author:"${w.surname}")`)
  if (clauses.length === 0) return books.map(() => null)

  const url = new URL('/search.json', BASE)
  url.searchParams.set('q', clauses.join(' OR '))
  url.searchParams.set('limit', '100')
  url.searchParams.set('fields', 'title,alternative_title,author_name,cover_i,subject')
  const data = (await fetchJson(url.toString(), 2)) as { docs?: OpenLibraryDoc[] } | null
  const docs = data?.docs ?? []

  return wanted.map((want, i) => {
    const title = fold(want.title)
    const name = fold(want.surname)
    if (!title || !name) return null

    // An exact title beats a longer one, which beats a translated or other
    // title. Between equals, one with a cover wins.
    const score = (doc: OpenLibraryDoc) => {
      const found = fold(doc.title ?? '')
      const rank = found === title ? 3
        : found.startsWith(title) ? 2
        : doc.alternative_title?.some(t => fold(t).startsWith(title)) ? 1
        : 0
      return rank && rank + (doc.cover_i ? 0.5 : 0)
    }
    const best = docs
      .filter(doc => doc.author_name?.some(a => fold(a).includes(name)))
      .map(doc => ({ doc, score: score(doc) }))
      .filter(m => m.score > 0)
      .sort((a, b) => b.score - a.score)[0]?.doc
    if (!best) return null

    return {
      title: books[i].title,
      author: books[i].author,
      description: null,
      cover_url: coverUrl(best.cover_i),
      is_nonfiction: isNonfiction(best.subject ?? []),
    }
  })
}

/**
 * A book's description, which search results don't include. Called for
 * one chosen book. Returns null if there isn't one or Open Library doesn't answer, so
 * a missing description never stops someone from adding a book.
 *
 * The id comes from the browser, so anything that isn't a work id is refused.
 */
export async function getOpenLibraryDescription(workId: unknown): Promise<string | null> {
  if (typeof workId !== 'string' || !WORK_ID.test(workId)) return null

  const work = (await fetchJson(`${BASE}/works/${workId}.json`, 1)) as {
    description?: string | { value?: string }
  } | null
  const description = typeof work?.description === 'string' ? work.description : work?.description?.value
  return description?.trim() || null
}
