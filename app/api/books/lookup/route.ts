import { NextResponse } from 'next/server'
import { searchOpenLibrary } from '@/lib/open-library'

export interface BookCandidate {
  title: string
  author: string
  description: string | null
  cover_url: string | null
  is_nonfiction: boolean
  /** Set on Open Library results, whose description is fetched separately. */
  open_library_id?: string
}

interface GoogleBooksItem {
  volumeInfo: {
    title?: string
    authors?: string[]
    description?: string
    imageLinks?: { thumbnail?: string; smallThumbnail?: string }
    categories?: string[]
  }
}

function isUrl(s: string): boolean {
  try {
    const url = new URL(s)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/** Best-effort title extraction from raw HTML via OG tags, LD+JSON, or <title>. */
function extractTitleFromHtml(html: string): string | null {
  // OG title (handles both attribute orders)
  const ogA = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"'<>]+)["']/i)
  const ogB = html.match(/<meta[^>]+content=["']([^"'<>]+)["'][^>]+property=["']og:title["']/i)
  const ogTitle = (ogA ?? ogB)?.[1]?.trim()
  if (ogTitle) return ogTitle

  // LD+JSON structured data (Goodreads, library sites, etc.)
  const ldMatch = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i)
  if (ldMatch) {
    try {
      const ld = JSON.parse(ldMatch[1])
      if (typeof ld.name === 'string' && ld.name) return ld.name.trim()
    } catch { /* malformed JSON — ignore */ }
  }

  // Page <title> as a last resort — strip " | Site Name" suffixes
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)
  if (titleMatch?.[1]) {
    return titleMatch[1].split(/[|–—]/)[0].trim()
  }

  return null
}

// ── Number normalisation ───────────────────────────────────────────────────────
// Converts digit strings (1–999) to English words so that "100 years of
// solitude" scores as an exact match against "One Hundred Years of Solitude".
// Four-digit numbers (years like 1984, 2001) are left unchanged.

const ONES = [
  '', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

function numberToWords(n: number): string {
  if (n < 20) return ONES[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + ONES[n % 10] : '')
  const h = Math.floor(n / 100)
  const rem = n % 100
  return ONES[h] + ' hundred' + (rem !== 0 ? ' ' + numberToWords(rem) : '')
}

/**
 * Replaces standalone 1–3 digit numbers with their English word equivalents.
 * Four-digit numbers (years) are left as-is.
 * Exported for unit testing.
 */
export function normalizeNumbers(s: string): string {
  return s.replace(/\b(\d{1,3})\b/g, (_, digits) => {
    const n = parseInt(digits, 10)
    return n > 0 ? numberToWords(n) : digits
  })
}

/**
 * Scores how closely a book title matches the search query.
 * Normalises number words before comparing so "100" and "one hundred" are
 * treated as equivalent. Exported for unit testing.
 *
 * 3 — exact match (case-insensitive, trimmed)
 * 2 — title starts with query
 * 1 — title contains query
 * 0 — no match
 */
export function scoreTitleMatch(query: string, title: string): number {
  const q = normalizeNumbers(query.trim().toLowerCase())
  const t = normalizeNumbers(title.trim().toLowerCase())
  if (!q || !t) return 0
  if (t === q) return 3
  if (t.startsWith(q)) return 2
  if (t.includes(q)) return 1
  return 0
}

// ── Query parsing ──────────────────────────────────────────────────────────────

/**
 * Splits a "Title by Author" query into its parts, using the last " by " so a
 * title that itself contains "by" still parses when followed by an author
 * ("standing by words by wendell berry" → title "standing by words").
 * A title like "Death by Water" searched alone misparses into
 * {title: "death", author: "water"} — harmless, because the parsed parts only
 * add a third, more precise search arm; the full query is always searched too.
 * Returns author: null when the query has no usable " by " separator.
 * Exported for unit testing.
 */
export function parseTitleAuthorQuery(q: string): { title: string; author: string | null } {
  const idx = q.toLowerCase().lastIndexOf(' by ')
  if (idx <= 0) return { title: q, author: null }
  const title = q.slice(0, idx).trim()
  const author = q.slice(idx + 4).trim()
  if (!title || !author) return { title: q, author: null }
  return { title, author }
}

// ── Knockoff filtering ─────────────────────────────────────────────────────────
// Google Books results for popular titles are polluted with third-party study
// guides and machine-generated "summary" editions that can outrank the primary
// work (searching "ann patchett" has returned only summary knockoffs).

const KNOCKOFF_TITLE =
  /\b(summary|study guide|workbook|analysis of|conversation starters|book club guide|sidekick|cliffsnotes|sparknotes|shortcut edition|key takeaways|trivia|conversations on|discusses the novel)\b/i
const KNOCKOFF_AUTHOR =
  /\b(summar(?:y|ies)|supersummary|instaread|sparknotes|cliffsnotes|bookrags|blinkist|study guides?|trivion books)\b/i

/**
 * True when a candidate looks like a study guide or summary knockoff rather
 * than the primary work. Exported for unit testing.
 */
export function isKnockoff(candidate: Pick<BookCandidate, 'title' | 'author'>): boolean {
  return KNOCKOFF_TITLE.test(candidate.title) || KNOCKOFF_AUTHOR.test(candidate.author)
}

// ── Google Books fetch ─────────────────────────────────────────────────────────

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504])

/**
 * Fetches with one retry on transient failures (rate limits, 5xx, timeouts).
 * Logs every upstream failure so incidents are diagnosable from server logs.
 * Returns null when the request ultimately failed.
 */
async function fetchGoogle(urlStr: string, query: string): Promise<Response | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(urlStr, { signal: AbortSignal.timeout(8000) })
      if (res.ok) return res
      console.error(`Google Books lookup failed with status ${res.status} (attempt ${attempt}) for q="${query}"`)
      if (!RETRYABLE_STATUSES.has(res.status)) return null
    } catch (err) {
      console.error(`Google Books lookup threw (attempt ${attempt}) for q="${query}":`, err)
    }
    if (attempt === 1) await new Promise(resolve => setTimeout(resolve, 300))
  }
  return null
}

interface SearchOutcome {
  candidates: BookCandidate[]
  failed: boolean
}

async function searchGoogleBooks(query: string): Promise<SearchOutcome> {
  const url = new URL('https://www.googleapis.com/books/v1/volumes')
  url.searchParams.set('q', query)
  url.searchParams.set('maxResults', '20')
  url.searchParams.set('printType', 'books')
  url.searchParams.set('langRestrict', 'en')
  // Datacenter IPs (like Vercel's) can get "cannot determine user location"
  // errors from this API without an explicit country.
  url.searchParams.set('country', 'US')
  if (process.env.GOOGLE_BOOKS_API_KEY) {
    url.searchParams.set('key', process.env.GOOGLE_BOOKS_API_KEY)
  }

  const res = await fetchGoogle(url.toString(), query)
  if (!res) return { candidates: [], failed: true }

  const data = await res.json()
  const items: GoogleBooksItem[] = data.items ?? []

  const candidates = items
    .map((item): BookCandidate | null => {
      const info = item.volumeInfo
      if (!info.title || !info.authors?.length) return null

      const categories = info.categories ?? []
      const isFiction = categories.some(c => /\bfiction\b/i.test(c) && !/non.?fiction/i.test(c))
      const isNonfictionExplicit = categories.some(c =>
        /non.?fiction|biography|memoir|history|true crime|science|self.?help/i.test(c)
      )

      const rawCover = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail ?? null
      const cover_url = rawCover ? rawCover.replace('http:', 'https:') : null

      return {
        title: info.title,
        author: info.authors[0],
        description: info.description ?? null,
        cover_url,
        is_nonfiction: isNonfictionExplicit && !isFiction,
      }
    })
    .filter((r): r is BookCandidate => r !== null)

  return { candidates, failed: false }
}

/**
 * GET /api/books/lookup?q=<title or URL>
 * Returns up to 8 book candidates, from Google Books when the club has a
 * GOOGLE_BOOKS_API_KEY and from Open Library when it doesn't (#304). Google
 * refuses searches without a key.
 * For URLs, extracts the title from the page first.
 *
 * Response: { results: BookCandidate[], error?: true, limited?: true }
 * error: true means the upstream lookup failed and the empty results are NOT
 * a genuine no-match — the UI should say "try again", not "no results".
 * limited: true means the source allows about one search a second, so a caller
 * making many (the Goodreads import) must slow down.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const q = searchParams.get('q')?.trim() ?? ''

  if (q.length < 2) {
    return NextResponse.json({ results: [] })
  }

  let searchQuery = q

  if (isUrl(q)) {
    try {
      const res = await fetch(q, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BookClubApp/1.0)' },
        signal: AbortSignal.timeout(6000),
      })
      const html = await res.text()
      const extracted = extractTitleFromHtml(html)
      if (extracted) searchQuery = extracted
    } catch {
      // URL fetch failed — fall through to using the raw URL string as a query
    }
  }

  // Strip double quotes so user input can't break the quoted field syntax below.
  searchQuery = searchQuery.replace(/"/g, '').trim()
  if (searchQuery.length < 2) {
    return NextResponse.json({ results: [] })
  }

  // Normalise numbers in the search query so "100 years" finds
  // "One Hundred Years of Solitude" rather than solitaire books.
  const normalizedQuery = normalizeNumbers(searchQuery)
  const { title: parsedTitle, author: parsedAuthor } = parseTitleAuthorQuery(searchQuery)
  const normalizedTitle = normalizeNumbers(parsedTitle)

  const useGoogle = !!process.env.GOOGLE_BOOKS_API_KEY

  // Run field-restricted searches in parallel, then merge.
  // The phrases are quoted — without quotes Google binds only the first word
  // to the field, so inauthor:ann patchett matched summary knockoffs with
  // "Patchett" in the title instead of the author's actual books.
  // A "Title by Author" query adds a third, more precise combined arm.
  // Open Library gets one plain search instead, because of its limit.
  const arms = useGoogle
    ? [
        searchGoogleBooks(`intitle:"${normalizedQuery}"`),
        searchGoogleBooks(`inauthor:"${searchQuery}"`),
      ]
    : [searchOpenLibrary(parsedAuthor ? `${parsedTitle} ${parsedAuthor}` : searchQuery)]
  if (useGoogle && parsedAuthor) {
    arms.push(searchGoogleBooks(`intitle:"${normalizedTitle}" inauthor:"${parsedAuthor}"`))
  }
  const outcomes = await Promise.all(arms)

  // Merge and deduplicate by title+author (a book can appear in several arms).
  // Unless the user is explicitly searching for a study guide, drop knockoffs.
  const wantsKnockoff = isKnockoff({ title: searchQuery, author: searchQuery })
  const seen = new Set<string>()
  const merged: BookCandidate[] = []
  const addCandidates = (candidates: BookCandidate[]) => {
    for (const candidate of candidates) {
      if (!wantsKnockoff && isKnockoff(candidate)) continue
      const key = `${candidate.title.toLowerCase()}|${candidate.author.toLowerCase()}`
      if (!seen.has(key)) {
        seen.add(key)
        merged.push(candidate)
      }
    }
  }
  for (const outcome of outcomes) addCandidates(outcome.candidates)

  // Fallback: when the strict field queries come up thin (new releases and
  // mixed title+author phrasings often miss), let Google's own relevance
  // ranking have a shot with a plain unrestricted query.
  if (useGoogle && merged.length < 3) {
    const fallback = await searchGoogleBooks(searchQuery)
    outcomes.push(fallback)
    addCandidates(fallback.candidates)
  }

  // Rerank by similarity so the most relevant result surfaces first.
  // A "Title by Author" query is also scored against just its title part, so
  // "whistler by ann patchett" ranks the book "Whistler" as an exact match.
  // The query is also scored against the AUTHOR field: an author-shaped query
  // ("ann patchett") must rank books she wrote above junk editions that merely
  // carry her name in the title ("Trivia: Commonwealth by Ann Patchett").
  // Ties preserve the merged order (title arm first, plain fallback last).
  const titleScore = (candidate: BookCandidate) =>
    Math.max(
      scoreTitleMatch(normalizedQuery, candidate.title),
      parsedAuthor ? scoreTitleMatch(normalizedTitle, candidate.title) : 0,
      scoreTitleMatch(normalizedQuery, candidate.author)
    )
  // When the query explicitly names an author ("whistler by ann patchett"),
  // a candidate actually written by that author must outrank same-title
  // namesakes (five books titled "Whistler" about the painter). Every one of
  // those ties on titleScore, so without this the real book sinks below them.
  // The bonus exceeds the max titleScore (3) so an author match wins decisively.
  const AUTHOR_MATCH_BONUS = 10
  const score = (candidate: BookCandidate) =>
    titleScore(candidate) +
    (parsedAuthor && scoreTitleMatch(parsedAuthor, candidate.author) > 0 ? AUTHOR_MATCH_BONUS : 0)
  const results = [...merged].sort((a, b) => score(b) - score(a)).slice(0, 8)

  const limited = useGoogle ? {} : { limited: true }

  // Distinguish "the book isn't there" from "the lookup failed": only claim
  // no-match when every arm actually answered.
  if (results.length === 0 && outcomes.some(o => o.failed)) {
    return NextResponse.json({ results: [], error: true, ...limited })
  }

  return NextResponse.json({ results, ...limited })
}
