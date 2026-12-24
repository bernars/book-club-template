'use client'

import { useState, useRef, useCallback } from 'react'
import type { ShelfEntry, ShelfState, RatingTier } from '@/lib/types'
import type { ImportEntry, ImportResult } from '@/app/api/shelf/import/route'
import { failureBody, failureMessage } from '@/lib/shared-messages'

// ── CSV parsing ───────────────────────────────────────────────────────────────

const SHELF_MAP: Record<string, ShelfState> = {
  'read': 'read',
  'currently-reading': 'currently_reading',
  'to-read': 'want_to_read',
}

type ParsedRow = {
  title: string
  author: string
  state: ShelfState
  rating_tier: RatingTier | null
  finished_date: string | null // YYYY-MM-DD or null
}

function parseCSVLine(line: string): string[] {
  const cols: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++ // skip escaped quote
      } else {
        inQuotes = !inQuotes
      }
    } else if (char === ',' && !inQuotes) {
      cols.push(current)
      current = ''
    } else {
      current += char
    }
  }
  cols.push(current)
  return cols
}

export function parseGoodreadsCSV(text: string): ParsedRow[] {
  const lines = text.split(/\r?\n/)
  if (lines.length < 2) return []

  const headers = parseCSVLine(lines[0]).map(h => h.trim())
  const idx = (name: string) => headers.indexOf(name)

  const titleIdx = idx('Title')
  const authorIdx = idx('Author')
  const ratingIdx = idx('My Rating')
  const dateReadIdx = idx('Date Read')
  const shelfIdx = idx('Exclusive Shelf')

  if (titleIdx === -1 || authorIdx === -1 || shelfIdx === -1) return []

  const rows: ParsedRow[] = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue

    const cols = parseCSVLine(line)
    const shelfRaw = cols[shelfIdx]?.trim() ?? ''
    const state = SHELF_MAP[shelfRaw]
    if (!state) continue

    const title = cols[titleIdx]?.trim() ?? ''
    const author = cols[authorIdx]?.trim() ?? ''
    if (!title || !author) continue

    const ratingRaw = parseInt(cols[ratingIdx] ?? '0', 10)
    const rating_tier: RatingTier | null =
      ratingRaw >= 1 && ratingRaw <= 5 ? (ratingRaw as RatingTier) : null

    const dateRaw = cols[dateReadIdx]?.trim() ?? ''
    // Goodreads exports dates as YYYY/MM/DD
    const finished_date = dateRaw ? dateRaw.replace(/\//g, '-') : null

    rows.push({ title, author, state, rating_tier, finished_date })
  }

  return rows
}

// ── Enrichment ────────────────────────────────────────────────────────────────

type EnrichedBook = {
  title: string
  author: string
  cover_url: string | null
  description: string | null
  is_nonfiction: boolean
  state: ShelfState
  rating_tier: RatingTier | null
  finished_date: string | null
  // set after enrichment resolves
  enriched: boolean
}

/** `onLimited` is called when the search source allows about one search a second. */
async function enrichRow(row: ParsedRow, onLimited: () => void): Promise<EnrichedBook> {
  const base: EnrichedBook = {
    ...row,
    cover_url: null,
    description: null,
    is_nonfiction: false,
    enriched: false,
  }

  try {
    const q = encodeURIComponent(`${row.title} ${row.author}`)
    const res = await fetch(`/api/books/lookup?q=${q}`)
    if (!res.ok) return base

    const json = await res.json() as { limited?: boolean; results: Array<{ title: string; author: string; cover_url: string | null; description: string | null; is_nonfiction: boolean }> }
    if (json.limited) onLimited()
    const results = json.results ?? []

    // Find the best match: title and author both roughly match
    const titleNorm = row.title.trim().toLowerCase()
    const authorNorm = row.author.trim().toLowerCase()

    for (const candidate of results) {
      const cTitle = candidate.title.trim().toLowerCase()
      const cAuthor = candidate.author.trim().toLowerCase()

      const titleMatch =
        cTitle === titleNorm ||
        cTitle.startsWith(titleNorm) ||
        titleNorm.startsWith(cTitle)
      const authorMatch =
        cAuthor.includes(authorNorm.split(' ').at(-1) ?? '') ||
        authorNorm.includes(cAuthor.split(' ').at(-1) ?? '')

      if (titleMatch && authorMatch) {
        return {
          ...base,
          cover_url: candidate.cover_url,
          description: candidate.description,
          is_nonfiction: candidate.is_nonfiction,
          enriched: true,
        }
      }
    }

    // Looser fallback: just title starts-with
    const loose = results[0]
    if (loose && loose.title.trim().toLowerCase().startsWith(titleNorm.slice(0, 8))) {
      return {
        ...base,
        cover_url: loose.cover_url,
        description: loose.description,
        is_nonfiction: loose.is_nonfiction,
        enriched: true,
      }
    }
  } catch {
    // Network error — fall through to base
  }

  return base
}

/** Looks up several books with one request, for clubs whose searches are limited. */
async function enrichBatch(rows: ParsedRow[]): Promise<EnrichedBook[]> {
  let matches: Array<Pick<EnrichedBook, 'cover_url' | 'description' | 'is_nonfiction'> | null> = []
  try {
    const res = await fetch('/api/books/lookup/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ books: rows.map(({ title, author }) => ({ title, author })) }),
    })
    if (res.ok) matches = (await res.json()).matches ?? []
  } catch {
    // Network error: these books are imported without covers
  }
  return rows.map((row, i) => ({
    ...row,
    cover_url: matches[i]?.cover_url ?? null,
    description: matches[i]?.description ?? null,
    is_nonfiction: matches[i]?.is_nonfiction ?? false,
    enriched: !!matches[i],
  }))
}

// ── Duplicate detection ───────────────────────────────────────────────────────

function isDuplicateBook(
  book: EnrichedBook,
  shelf: ShelfEntry[]
): ShelfEntry | null {
  const titleNorm = book.title.trim().toLowerCase()
  const authorNorm = book.author.trim().toLowerCase()

  return (
    shelf.find(e => {
      const b = e.book
      if (!b) return false
      return (
        b.title.trim().toLowerCase() === titleNorm &&
        b.author.trim().toLowerCase() === authorNorm
      )
    }) ?? null
  )
}

// ── State labels ──────────────────────────────────────────────────────────────

const STATE_LABEL: Record<ShelfState, string> = {
  read: 'Read',
  currently_reading: 'Reading',
  want_to_read: 'Want to read',
  on_pause: 'On pause',
  left_behind: 'Left behind',
}

const STATE_COLOR: Record<ShelfState, { bg: string; text: string }> = {
  read: { bg: '#dcfce7', text: '#166534' },
  currently_reading: { bg: '#dbeafe', text: '#1e40af' },
  want_to_read: { bg: '#f3f4f6', text: '#374151' },
  on_pause: { bg: '#fef9c3', text: '#854d0e' },
  left_behind: { bg: '#fee2e2', text: '#991b1b' },
}

const ENRICHMENT_CONCURRENCY = 5
// For clubs whose searches are limited to about one a second (#304)
const LIMITED_BATCH = 10
const LIMITED_INTERVAL_MS = 1100

// ── Component ─────────────────────────────────────────────────────────────────

type FlowState =
  | { step: 'idle' }
  | { step: 'enriching'; books: EnrichedBook[]; enrichedCount: number }
  | { step: 'reviewing'; books: EnrichedBook[] }
  | { step: 'importing' }
  | { step: 'done'; imported: number; merged: number; failed: number }
  | { step: 'error'; message: string }

export default function GoodreadsImportFlow({
  currentShelf,
  onImportComplete,
  onDismiss,
}: {
  currentShelf: ShelfEntry[]
  onImportComplete: (imported: number, merged: number) => void
  onDismiss: () => void
}) {
  const [flow, setFlow] = useState<FlowState>({ step: 'idle' })
  // checked[i] = whether book i is selected for import
  const [checked, setChecked] = useState<boolean[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  const handleFile = useCallback(
    async (file: File) => {
      const text = await file.text()
      const rows = parseGoodreadsCSV(text)

      if (rows.length === 0) {
        setFlow({
          step: 'error',
          message:
            "This doesn't look like a Goodreads export file. Make sure you're uploading the CSV downloaded from Goodreads.",
        })
        return
      }

      // Seed enriched list with unenriched placeholders so the UI appears immediately
      const placeholders: EnrichedBook[] = rows.map(r => ({
        ...r,
        cover_url: null,
        description: null,
        is_nonfiction: false,
        enriched: false,
      }))

      setFlow({ step: 'enriching', books: placeholders, enrichedCount: 0 })

      // Enrich in sliding-window chunks so the UI updates as results come in
      const enriched = [...placeholders]
      // The first book goes alone, to learn whether searches are limited. If
      // they are, the rest go ten to a request, about a second apart (#304).
      let limited = false
      let size = 1
      for (let i = 0; i < rows.length; i += size) {
        size = i === 0 ? 1 : limited ? LIMITED_BATCH : ENRICHMENT_CONCURRENCY
        const chunk = rows.slice(i, i + size)
        const startedAt = Date.now()
        const results = limited
          ? await enrichBatch(chunk)
          : await Promise.all(chunk.map(row => enrichRow(row, () => { limited = true })))
        results.forEach((r, j) => {
          enriched[i + j] = r
        })
        const enrichedCount = Math.min(i + size, rows.length)
        setFlow(prev =>
          prev.step === 'enriching'
            ? { ...prev, books: [...enriched], enrichedCount }
            : prev
        )
        const wait = startedAt + LIMITED_INTERVAL_MS - Date.now()
        if (limited && enrichedCount < rows.length && wait > 0) {
          await new Promise(resolve => setTimeout(resolve, wait))
        }
      }

      // Determine which are duplicates and set default checked state
      const defaultChecked = enriched.map(
        b => isDuplicateBook(b, currentShelf) === null // new = checked, dup = unchecked
      )
      setChecked(defaultChecked)
      setFlow({ step: 'reviewing', books: enriched })
    },
    [currentShelf]
  )

  async function handleImport(books: EnrichedBook[]) {
    const selected = books
      .map((book, i) => ({ book, selected: checked[i] }))
      .filter(({ selected }) => selected)
      .map(({ book }) => book)

    if (selected.length === 0) return

    setFlow({ step: 'importing' })

    const entries: ImportEntry[] = selected.map(book => ({
      bookData: {
        title: book.title,
        author: book.author,
        cover_url: book.cover_url,
        description: book.description,
        is_nonfiction: book.is_nonfiction,
      },
      state: book.state,
      rating_tier: book.rating_tier,
      finished_date: book.finished_date,
      isDuplicate: isDuplicateBook(book, currentShelf) !== null,
    }))

    try {
      const res = await fetch('/api/shelf/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries }),
      })

      // "Try again" returns to the upload step, and re-importing is safe: books
      // already on the shelf are updated or skipped, never added twice (#247).
      if (!res.ok) {
        setFlow({
          step: 'error',
          message: failureMessage(
            await failureBody(res),
            'Your books weren\'t imported, so your shelf hasn\'t changed. Select Try again to start the import over with your Goodreads file.',
          ),
        })
        return
      }

      const result = (await res.json()) as ImportResult

      if (result.errors.length > 0 && result.imported === 0 && result.merged === 0) {
        setFlow({
          step: 'error',
          message: 'None of your books could be imported, so your shelf hasn\'t changed. Select Try again to start the import over with your Goodreads file.',
        })
        return
      }

      // Some books can fail while others land. That used to go unmentioned.
      setFlow({ step: 'done', imported: result.imported, merged: result.merged, failed: result.errors.length })
      onImportComplete(result.imported, result.merged)
    } catch {
      setFlow({
        step: 'error',
        message: 'The connection dropped, so the app can\'t tell whether your books were imported. Select Try again to start the import over. Books that already made it won\'t be added twice.',
      })
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import from Goodreads"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: 'var(--background)',
          maxHeight: '90dvh',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 shrink-0"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <h2 className="text-base font-semibold">Import from Goodreads</h2>
          <button
            onClick={onDismiss}
            aria-label="Close import dialog"
            className="text-2xl leading-none"
            style={{ color: 'var(--muted)', minHeight: '44px', minWidth: '44px' }}
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-5 py-5 space-y-5">
          {flow.step === 'idle' && (
            <IdleStep
              fileRef={fileRef}
              onFile={handleFile}
            />
          )}

          {flow.step === 'enriching' && (
            <EnrichingStep
              total={flow.books.length}
              enrichedCount={flow.enrichedCount}
              books={flow.books}
            />
          )}

          {flow.step === 'reviewing' && (
            <ReviewingStep
              books={flow.books}
              currentShelf={currentShelf}
              checked={checked}
              onToggle={i =>
                setChecked(prev => prev.map((v, j) => (j === i ? !v : v)))
              }
              onToggleAll={(indices, value) =>
                setChecked(prev =>
                  prev.map((v, i) => (indices.includes(i) ? value : v))
                )
              }
              onImport={() => handleImport(flow.books)}
            />
          )}

          {flow.step === 'importing' && (
            <div className="py-8 text-center">
              <p className="text-sm" style={{ color: 'var(--muted)' }}>
                Importing your books…
              </p>
            </div>
          )}

          {flow.step === 'done' && (
            <DoneStep
              imported={flow.imported}
              merged={flow.merged}
              failed={flow.failed}
              onDismiss={onDismiss}
            />
          )}

          {flow.step === 'error' && (
            <ErrorStep
              message={flow.message}
              onRetry={() => setFlow({ step: 'idle' })}
              onDismiss={onDismiss}
            />
          )}
        </div>
      </div>
    </div>
  )
}

// ── Sub-steps ─────────────────────────────────────────────────────────────────

function IdleStep({
  fileRef,
  onFile,
}: {
  fileRef: React.RefObject<HTMLInputElement | null>
  onFile: (f: File) => void
}) {
  return (
    <div className="space-y-4">
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Export your library from Goodreads, then upload the CSV file here. Your ratings and read dates come along for the ride.
      </p>

      <ol className="text-sm space-y-1.5 list-decimal list-inside" style={{ color: 'var(--muted)' }}>
        <li>Go to <strong style={{ color: 'inherit' }}>goodreads.com/review/import</strong></li>
        <li>Click <strong style={{ color: 'inherit' }}>Export Library</strong></li>
        <li>Download the CSV file when it&apos;s ready</li>
        <li>Upload it below</li>
      </ol>

      <label
        htmlFor="goodreads-csv"
        className="flex flex-col items-center justify-center gap-2 rounded-xl cursor-pointer"
        style={{
          border: '2px dashed var(--border)',
          padding: '2rem 1rem',
        }}
      >
        <span className="text-2xl" aria-hidden>📂</span>
        <span className="text-sm font-medium">Choose CSV file</span>
        <span className="text-xs" style={{ color: 'var(--muted)' }}>
          goodreads_library_export.csv
        </span>
        <input
          id="goodreads-csv"
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={e => {
            const file = e.target.files?.[0]
            if (file) onFile(file)
          }}
        />
      </label>
    </div>
  )
}

function EnrichingStep({
  total,
  enrichedCount,
  books,
}: {
  total: number
  enrichedCount: number
  books: EnrichedBook[]
}) {
  const pct = Math.round((enrichedCount / total) * 100)

  return (
    <div className="space-y-4">
      <div>
        <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--muted)' }}>
          <span>Looking up cover images…</span>
          <span>{enrichedCount} of {total}</span>
        </div>
        <div
          className="rounded-full overflow-hidden"
          style={{ height: 6, backgroundColor: 'var(--border)' }}
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Enriching book data: ${enrichedCount} of ${total}`}
        >
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }}
          />
        </div>
      </div>

      <div className="space-y-2">
        {books.slice(0, 5).map((book, i) => (
          <BookRow key={i} book={book} dim={!book.enriched} />
        ))}
        {books.length > 5 && (
          <p className="text-xs text-center" style={{ color: 'var(--muted)' }}>
            +{books.length - 5} more
          </p>
        )}
      </div>
    </div>
  )
}

function ReviewingStep({
  books,
  currentShelf,
  checked,
  onToggle,
  onToggleAll,
  onImport,
}: {
  books: EnrichedBook[]
  currentShelf: ShelfEntry[]
  checked: boolean[]
  onToggle: (i: number) => void
  onToggleAll: (indices: number[], value: boolean) => void
  onImport: () => void
}) {
  const newIndices = books
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => isDuplicateBook(b, currentShelf) === null)
    .map(({ i }) => i)

  const dupIndices = books
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => isDuplicateBook(b, currentShelf) !== null)
    .map(({ i }) => i)

  const selectedCount = checked.filter(Boolean).length
  const allNewChecked = newIndices.length > 0 && newIndices.every(i => checked[i])
  const allDupsChecked = dupIndices.length > 0 && dupIndices.every(i => checked[i])

  return (
    <div className="space-y-5">
      {/* New books */}
      {newIndices.length > 0 && (
        <section aria-label="New books to add">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
              New to your shelf ({newIndices.length})
            </h3>
            <button
              onClick={() => onToggleAll(newIndices, !allNewChecked)}
              className="text-xs"
              style={{ color: 'var(--accent)', minHeight: '44px' }}
            >
              {allNewChecked ? 'Deselect all' : 'Select all'}
            </button>
          </div>
          <div className="space-y-1">
            {newIndices.map(i => (
              <CheckableBookRow
                key={i}
                book={books[i]}
                checked={checked[i]}
                onToggle={() => onToggle(i)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Duplicates */}
      {dupIndices.length > 0 && (
        <section aria-label="Books already on your shelf">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
              Already on your shelf ({dupIndices.length})
            </h3>
            <button
              onClick={() => onToggleAll(dupIndices, !allDupsChecked)}
              className="text-xs"
              style={{ color: 'var(--accent)', minHeight: '44px' }}
            >
              {allDupsChecked ? 'Deselect all' : 'Select all'}
            </button>
          </div>
          <p className="text-xs mb-2" style={{ color: 'var(--muted)' }}>
            Selecting these will fill in any missing rating or read date — nothing already saved will be overwritten.
          </p>
          <div className="space-y-1">
            {dupIndices.map(i => (
              <CheckableBookRow
                key={i}
                book={books[i]}
                checked={checked[i]}
                onToggle={() => onToggle(i)}
                existingEntry={isDuplicateBook(books[i], currentShelf)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Import button */}
      <button
        onClick={onImport}
        disabled={selectedCount === 0}
        className="w-full rounded-xl py-3 text-sm font-semibold"
        style={{
          backgroundColor: selectedCount > 0 ? 'var(--accent)' : 'var(--border)',
          color: selectedCount > 0 ? '#fff' : 'var(--muted)',
          minHeight: '48px',
        }}
      >
        {selectedCount === 0
          ? 'Select books to import'
          : `Import ${selectedCount} book${selectedCount === 1 ? '' : 's'}`}
      </button>
    </div>
  )
}

/** Exported for tests. */
export function DoneStep({
  imported,
  merged,
  failed,
  onDismiss,
}: {
  imported: number
  merged: number
  failed: number
  onDismiss: () => void
}) {
  const lines: string[] = []
  if (imported > 0) lines.push(`${imported} book${imported === 1 ? '' : 's'} added to your shelf`)
  if (merged > 0) lines.push(`${merged} existing ${merged === 1 ? 'entry' : 'entries'} updated`)

  return (
    <div className="py-6 text-center space-y-4">
      <p className="text-3xl" aria-hidden>✓</p>
      <div>
        <p className="font-semibold">Import complete</p>
        {lines.map((l, i) => (
          <p key={i} className="text-sm mt-1" style={{ color: 'var(--muted)' }}>{l}</p>
        ))}
        {failed > 0 && (
          <p className="text-sm mt-3" role="status">
            {failed} book{failed === 1 ? '' : 's'} couldn&apos;t be imported. To try {failed === 1 ? 'it' : 'them'} again, run the import again with the same Goodreads file. Books already on your shelf won&apos;t be added twice.
          </p>
        )}
      </div>
      <button
        onClick={onDismiss}
        className="w-full rounded-xl py-3 text-sm font-semibold"
        style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '48px' }}
      >
        Done
      </button>
    </div>
  )
}

function ErrorStep({
  message,
  onRetry,
  onDismiss,
}: {
  message: string
  onRetry: () => void
  onDismiss: () => void
}) {
  return (
    <div className="space-y-4">
      <div
        className="rounded-xl p-4 text-sm"
        role="alert"
        style={{ backgroundColor: '#fee2e2', color: '#991b1b' }}
      >
        {message}
      </div>
      <div className="flex gap-2">
        <button
          onClick={onRetry}
          className="flex-1 rounded-xl py-3 text-sm font-semibold"
          style={{ border: '1px solid var(--border)', minHeight: '48px' }}
        >
          Try again
        </button>
        <button
          onClick={onDismiss}
          className="flex-1 rounded-xl py-3 text-sm font-semibold"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '48px' }}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

// ── Book row variants ─────────────────────────────────────────────────────────

function BookRow({ book, dim }: { book: EnrichedBook; dim?: boolean }) {
  const colors = STATE_COLOR[book.state]
  return (
    <div
      className="flex items-center gap-3"
      style={{ opacity: dim ? 0.5 : 1 }}
    >
      {book.cover_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={book.cover_url}
          alt=""
          aria-hidden
          width={28}
          height={42}
          className="rounded shadow shrink-0 object-cover"
        />
      ) : (
        <div
          className="rounded shrink-0"
          style={{ width: 28, height: 42, backgroundColor: 'var(--border)' }}
          aria-hidden
        />
      )}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{book.title}</p>
        <p className="text-xs truncate" style={{ color: 'var(--muted)' }}>{book.author}</p>
      </div>
      <span
        className="text-xs px-2 py-0.5 rounded-full shrink-0"
        style={{ backgroundColor: colors.bg, color: colors.text }}
      >
        {STATE_LABEL[book.state]}
      </span>
    </div>
  )
}

function CheckableBookRow({
  book,
  checked,
  onToggle,
  existingEntry,
}: {
  book: EnrichedBook
  checked: boolean
  onToggle: () => void
  existingEntry?: ShelfEntry | null
}) {
  const colors = STATE_COLOR[book.state]

  return (
    <label
      className="flex items-center gap-3 rounded-xl px-3 py-2 cursor-pointer"
      style={{
        border: '1px solid var(--border)',
        backgroundColor: checked ? 'var(--card)' : 'transparent',
        opacity: checked ? 1 : 0.6,
        minHeight: '52px',
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="shrink-0"
        style={{ width: 18, height: 18 }}
      />
      {book.cover_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={book.cover_url}
          alt=""
          aria-hidden
          width={28}
          height={42}
          className="rounded shadow shrink-0 object-cover"
        />
      ) : (
        <div
          className="rounded shrink-0"
          style={{ width: 28, height: 42, backgroundColor: 'var(--border)' }}
          aria-hidden
        />
      )}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{book.title}</p>
        <p className="text-xs truncate" style={{ color: 'var(--muted)' }}>{book.author}</p>
        {existingEntry && (
          <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
            Currently: {existingEntry.state.replace(/_/g, ' ')}
            {existingEntry.rating_tier ? ` · ${existingEntry.rating_tier}★` : ''}
          </p>
        )}
      </div>
      <span
        className="text-xs px-2 py-0.5 rounded-full shrink-0"
        style={{ backgroundColor: colors.bg, color: colors.text }}
      >
        {STATE_LABEL[book.state]}
      </span>
    </label>
  )
}
