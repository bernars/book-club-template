'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { suggestBook, addBookInterest, isAutoHidden } from '@/lib/data'
import { useMember } from '@/lib/MemberContext'
import SignInPrompt from './SignInPrompt'
import Image from 'next/image'
import type { Book } from '@/lib/types'
import type { BookCandidate } from '@/app/api/books/lookup/route'

// ─── Shared sub-components ────────────────────────────────────────────────────

function SubmissionFields({
  note, onNote,
  alreadyRead, onAlreadyRead,
  readNote, onReadNote,
  inputStyle,
  labelStyle,
}: {
  note: string; onNote: (v: string) => void
  alreadyRead: boolean; onAlreadyRead: (v: boolean) => void
  readNote: string; onReadNote: (v: string) => void
  inputStyle: React.CSSProperties
  labelStyle: React.CSSProperties
}) {
  return (
    <>
      <div>
        <label htmlFor="suggest-note" style={labelStyle}>Why do you recommend it? (optional)</label>
        <input
          id="suggest-note"
          type="text"
          placeholder="e.g. Perfect for the group, loved every page"
          value={note}
          onChange={e => onNote(e.target.value)}
          className="mt-1 w-full rounded-lg px-3 py-2 text-sm"
          style={inputStyle}
        />
      </div>

      <label className="flex items-start gap-2 text-sm" style={{ color: 'inherit' }}>
        <input
          type="checkbox"
          checked={alreadyRead}
          onChange={e => onAlreadyRead(e.target.checked)}
          className="mt-0.5 shrink-0"
        />
        <span>I&apos;ve already read this</span>
      </label>

      {alreadyRead && (
        <div>
          <label htmlFor="suggest-read-note" style={labelStyle}>What did you think? (optional)</label>
          <input
            id="suggest-read-note"
            type="text"
            placeholder="e.g. Beautifully written — everyone should experience it"
            value={readNote}
            onChange={e => onReadNote(e.target.value)}
            className="mt-1 w-full rounded-lg px-3 py-2 text-sm"
            style={inputStyle}
          />
        </div>
      )}
    </>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

type FormPhase = 'collapsed' | 'searching' | 'manual' | 'confirmed'

export default function SuggestBookForm({ allBooks = [] }: { allBooks?: Book[] }) {
  const { memberId } = useMember()
  const router = useRouter()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const queryRef = useRef<HTMLInputElement>(null)
  const selectedIdRef = useRef<string | null>(null)

  const [phase, setPhase] = useState<FormPhase>('collapsed')

  // Search state
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<BookCandidate[]>([])
  const [searching, setSearching] = useState(false)
  const [lookupFailed, setLookupFailed] = useState(false)

  // Book fields — populated from search result or typed manually
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [description, setDescription] = useState('')
  const [coverUrl, setCoverUrl] = useState<string | null>(null)
  const [isNonfiction, setIsNonfiction] = useState(false)
  const [source, setSource] = useState('')

  // Submission fields
  const [note, setNote] = useState('')
  const [alreadyRead, setAlreadyRead] = useState(false)
  const [readNote, setReadNote] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  // Duplicate / revival
  const [reviveStatus, setReviveStatus] = useState<'idle' | 'loading' | 'done'>('idle')
  const [reviveError, setReviveError] = useState<string | null>(null)

  // Duplicate detection — active in 'manual' and 'confirmed' phases. An
  // archived book (a withdrawn suggestion, or one created from a shelf) isn't
  // in the pool, so it isn't a duplicate: submitting brings it back (#233).
  const matchedBook = (phase === 'manual' || phase === 'confirmed') && title.trim().length >= 3
    ? allBooks.find(b => !b.archived && b.title.toLowerCase() === title.trim().toLowerCase())
    : null
  const matchIsDormant = matchedBook ? isAutoHidden(matchedBook) : false
  const alreadyInterested = matchedBook
    ? (matchedBook.interests ?? []).some(i => i.member_id === memberId)
    : false

  // Debounced search — fires 400ms after query changes
  useEffect(() => {
    if (phase !== 'searching') return
    if (query.trim().length < 2) { setResults([]); setLookupFailed(false); return }

    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const res = await fetch(`/api/books/lookup?q=${encodeURIComponent(query.trim())}`)
        const data = await res.json()
        setResults(data.results ?? [])
        setLookupFailed(!!data.error)
      } catch {
        setResults([])
        setLookupFailed(true)
      } finally {
        setSearching(false)
      }
    }, 400)

    return () => clearTimeout(timer)
  }, [query, phase])

  function openForm() {
    setPhase('searching')
    setTimeout(() => queryRef.current?.focus(), 0)
  }

  /** Open Library results arrive without a synopsis, so it's filled in here,
   *  unless the member has typed one or moved on to another book (#304). */
  async function loadDescription(id: string) {
    try {
      const res = await fetch(`/api/books/description?id=${encodeURIComponent(id)}`)
      const data = await res.json()
      if (selectedIdRef.current !== id || !data.description) return
      setDescription(current => current || data.description)
    } catch {
      // The synopsis is optional, so the book can still be added without it.
    }
  }

  function selectResult(book: BookCandidate) {
    selectedIdRef.current = book.open_library_id ?? null
    if (book.open_library_id && !book.description) loadDescription(book.open_library_id)
    setTitle(book.title)
    setAuthor(book.author)
    setDescription(book.description ?? '')
    setCoverUrl(book.cover_url)
    setIsNonfiction(book.is_nonfiction)
    setResults([])
    setPhase('confirmed')
  }

  async function handleSubmit() {
    if (!title.trim() || !author.trim() || !memberId) return
    setLoading(true)
    setSubmitError(null)
    const { error } = await suggestBook({
      title: title.trim(),
      author: author.trim(),
      note: note.trim() || null,
      source: source.trim() || null,
      description: description.trim() || null,
      coverUrl,
      isNonfiction,
      alreadyRead,
      readNote: readNote.trim() || null,
    })
    setLoading(false)
    if (error) {
      setSubmitError('Something went wrong — your book wasn\'t saved. Please try again.')
      return
    }
    reset()
    router.refresh()
    setTimeout(() => triggerRef.current?.focus(), 0)
  }

  async function handleRevive() {
    if (!matchedBook || !memberId) return
    setReviveError(null)
    setReviveStatus('loading')
    const result = await addBookInterest(matchedBook.id, memberId)
    if (!result) {
      setReviveError('Something went wrong — please try again.')
      setReviveStatus('idle')
      return
    }
    setReviveStatus('done')
  }

  function reset() {
    selectedIdRef.current = null
    setPhase('collapsed')
    setQuery('')
    setResults([])
    setTitle('')
    setAuthor('')
    setDescription('')
    setCoverUrl(null)
    setIsNonfiction(false)
    setSource('')
    setNote('')
    setAlreadyRead(false)
    setReadNote('')
    setReviveStatus('idle')
    setReviveError(null)
    setSubmitError(null)
  }

  const inputStyle: React.CSSProperties = { border: '1px solid var(--border)', backgroundColor: 'var(--background)' }
  const labelStyle: React.CSSProperties = { color: 'var(--muted)', fontSize: '0.75rem' }

  // ── Collapsed ──────────────────────────────────────────────────────────────
  if (phase === 'collapsed') {
    if (!memberId) {
      return <SignInPrompt action="suggest a book" />
    }
    return (
      <button
        ref={triggerRef}
        onClick={openForm}
        className="text-sm underline underline-offset-2 inline-flex items-center transition-colors"
        style={{ color: 'var(--accent)', minHeight: '44px' }}
      >
        + Suggest a book
      </button>
    )
  }

  return (
    <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}>
      <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
        Suggest a book
      </p>

      {/* ── Searching phase ──────────────────────────────────────────────── */}
      {phase === 'searching' && (
        <div className="space-y-3">
          <div className="relative">
            <input
              ref={queryRef}
              type="text"
              placeholder="Search by title or paste a URL…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="w-full rounded-lg px-3 py-2 text-sm"
              style={inputStyle}
              autoComplete="off"
              aria-label="Search for a book by title or paste a URL"
            />
            {searching && (
              <>
                <span
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs"
                  style={{ color: 'var(--muted)' }}
                  aria-hidden="true"
                >
                  ···
                </span>
                <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                  Searching…
                </span>
              </>
            )}
          </div>

          {/* Results list */}
          {results.length > 0 && (
            <ul className="space-y-1" role="listbox" aria-label="Book search results">
              {results.map((r, i) => (
                <li key={i}>
                  <button
                    onClick={() => selectResult(r)}
                    className="w-full flex items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors"
                    style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)', minHeight: '44px' }}
                    role="option"
                    aria-selected="false"
                    aria-label={`${r.title} by ${r.author}`}
                  >
                    {r.cover_url ? (
                      <Image
                        src={r.cover_url}
                        alt=""
                        aria-hidden
                        width={28}
                        height={42}
                        className="rounded shrink-0 object-cover"
                        unoptimized
                      />
                    ) : (
                      <div className="w-7 h-10 rounded shrink-0" style={{ backgroundColor: 'var(--border)' }} />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{r.title}</p>
                      <p className="text-xs truncate" style={{ color: 'var(--muted)' }}>{r.author}</p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* No results — or the lookup itself failed (transient upstream errors) */}
          {!searching && query.trim().length >= 2 && results.length === 0 && (
            lookupFailed ? (
              <p role="status" className="text-xs" style={{ color: 'var(--muted)' }}>
                Book search is having trouble — try again in a moment.
              </p>
            ) : (
              <p className="text-xs" style={{ color: 'var(--muted)' }}>No results found.</p>
            )
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              onClick={() => setPhase('manual')}
              className="text-xs underline underline-offset-2"
              style={{ color: 'var(--muted)' }}
            >
              Can&apos;t find it? Add manually →
            </button>
            <button
              onClick={reset}
              className="text-xs px-3 py-1.5 rounded-lg shrink-0"
              style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ── Manual entry phase ───────────────────────────────────────────── */}
      {phase === 'manual' && (
        <div className="space-y-3">
          <div>
            <label htmlFor="suggest-title" style={labelStyle}>
              Title <span aria-hidden="true">*</span><span className="sr-only">(required)</span>
            </label>
            <input
              id="suggest-title"
              type="text"
              placeholder="e.g. The Nightingale"
              value={title}
              onChange={e => { setTitle(e.target.value); setReviveStatus('idle'); setReviveError(null) }}
              className="mt-1 w-full rounded-lg px-3 py-2 text-sm"
              style={inputStyle}
              aria-required="true"
            />
          </div>

          {/* Duplicate / revival card */}
          {matchedBook && (
            <div role="alert" className="rounded-lg p-4 space-y-2" style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a' }}>
              <p className="text-sm font-semibold" style={{ color: '#92400e' }}>
                {matchedBook.title}
                <span className="font-normal"> by {matchedBook.author}</span>
              </p>
              {matchIsDormant ? (
                <p className="text-sm" style={{ color: '#78350f' }}>
                  Someone already suggested this one, but it hasn&apos;t gotten much traction. Want to show interest and bring it back?
                </p>
              ) : (
                <p className="text-sm" style={{ color: '#78350f' }}>
                  This one&apos;s already in the pool! Show your support by marking interest below.
                </p>
              )}
              {reviveStatus === 'done' ? (
                <p className="text-sm font-medium" style={{ color: '#16a34a' }}>
                  ✓ Your interest has been noted — this book is back in the conversation!
                </p>
              ) : alreadyInterested ? (
                <p className="text-sm" style={{ color: '#92400e' }}>✓ You&apos;re already interested in this one!</p>
              ) : matchIsDormant ? (
                <>
                  <button
                    onClick={handleRevive}
                    disabled={reviveStatus === 'loading'}
                    className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                    style={{ backgroundColor: '#d97706', color: '#fff', minHeight: '44px' }}
                  >
                    {reviveStatus === 'loading' ? 'Saving…' : "I'm interested — bring it back!"}
                  </button>
                </>
              ) : null}
              {reviveError && <p className="text-xs" style={{ color: '#dc2626' }}>{reviveError}</p>}
            </div>
          )}

          {!matchedBook && (
            <>
              <div>
                <label htmlFor="suggest-author" style={labelStyle}>
                  Author <span aria-hidden="true">*</span><span className="sr-only">(required)</span>
                </label>
                <input
                  id="suggest-author"
                  type="text"
                  placeholder="e.g. Kristin Hannah"
                  value={author}
                  onChange={e => setAuthor(e.target.value)}
                  className="mt-1 w-full rounded-lg px-3 py-2 text-sm"
                  style={inputStyle}
                  aria-required="true"
                />
              </div>
              <div>
                <label htmlFor="suggest-source" style={labelStyle}>Where did you find it? (optional)</label>
                <input
                  id="suggest-source"
                  type="text"
                  placeholder="e.g. Powell's list, a friend"
                  value={source}
                  onChange={e => setSource(e.target.value)}
                  className="mt-1 w-full rounded-lg px-3 py-2 text-sm"
                  style={inputStyle}
                />
              </div>
              <SubmissionFields
                note={note} onNote={setNote}
                alreadyRead={alreadyRead} onAlreadyRead={setAlreadyRead}
                readNote={readNote} onReadNote={setReadNote}
                inputStyle={inputStyle}
                labelStyle={labelStyle}
              />
              {submitError && (
                <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{submitError}</p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={handleSubmit}
                  disabled={!title.trim() || !author.trim() || loading}
                  className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
                >
                  {loading ? 'Adding…' : 'Add to pool'}
                </button>
                <button
                  onClick={() => { setTitle(''); setPhase('searching') }}
                  className="text-sm px-4 py-2.5 rounded-lg"
                  style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
                >
                  Back to search
                </button>
              </div>
            </>
          )}

          {matchedBook && (
            <button
              onClick={() => { setTitle(''); setReviveStatus('idle'); setReviveError(null) }}
              className="text-sm px-4 py-2.5 rounded-lg"
              style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
            >
              That&apos;s not it — clear and try again
            </button>
          )}
        </div>
      )}

      {/* ── Confirmed phase (book selected from search) ───────────────────── */}
      {phase === 'confirmed' && (
        <div className="space-y-3">
          {/* Duplicate warning */}
          {matchedBook && (
            <div role="alert" className="rounded-lg p-4 space-y-2" style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a' }}>
              <p className="text-sm font-semibold" style={{ color: '#92400e' }}>
                {matchedBook.title} is already in the pool!
              </p>
              <p className="text-sm" style={{ color: '#78350f' }}>
                {alreadyInterested
                  ? "You're already interested in this one."
                  : 'Show your support by marking interest on it below.'}
              </p>
              <button
                onClick={() => { selectedIdRef.current = null; setTitle(''); setPhase('searching'); setReviveStatus('idle') }}
                className="text-sm px-3 py-2 rounded-lg"
                style={{ border: '1px solid #d97706', color: '#92400e', minHeight: '44px' }}
              >
                Search again
              </button>
            </div>
          )}

          {/* Editable book preview */}
          {!matchedBook && (
            <>
              <div className="flex items-start gap-3">
                {coverUrl && (
                  <Image
                    src={coverUrl}
                    alt=""
                    aria-hidden
                    width={52}
                    height={78}
                    className="rounded shadow shrink-0"
                    unoptimized
                  />
                )}
                <div className="flex-1 min-w-0 space-y-2">
                  <div>
                    <label htmlFor="confirmed-title" style={labelStyle}>Title</label>
                    <input
                      id="confirmed-title"
                      type="text"
                      value={title}
                      onChange={e => { setTitle(e.target.value); setReviveStatus('idle') }}
                      className="mt-0.5 w-full rounded-lg px-3 py-1.5 text-sm"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label htmlFor="confirmed-author" style={labelStyle}>Author</label>
                    <input
                      id="confirmed-author"
                      type="text"
                      value={author}
                      onChange={e => setAuthor(e.target.value)}
                      className="mt-0.5 w-full rounded-lg px-3 py-1.5 text-sm"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label htmlFor="confirmed-description" style={labelStyle}>Synopsis (optional)</label>
                    <textarea
                      id="confirmed-description"
                      value={description}
                      onChange={e => setDescription(e.target.value)}
                      placeholder="Add or edit the synopsis…"
                      rows={3}
                      className="mt-0.5 w-full rounded-lg px-3 py-1.5 text-sm resize-none"
                      style={inputStyle}
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--muted)' }}>
                    <input
                      type="checkbox"
                      checked={isNonfiction}
                      onChange={e => setIsNonfiction(e.target.checked)}
                    />
                    Non-fiction
                  </label>
                </div>
              </div>

              <SubmissionFields
                note={note} onNote={setNote}
                alreadyRead={alreadyRead} onAlreadyRead={setAlreadyRead}
                readNote={readNote} onReadNote={setReadNote}
                inputStyle={inputStyle}
                labelStyle={labelStyle}
              />

              {submitError && (
                <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{submitError}</p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={handleSubmit}
                  disabled={!title.trim() || !author.trim() || loading}
                  className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
                >
                  {loading ? 'Adding…' : 'Add to pool'}
                </button>
                <button
                  onClick={() => { selectedIdRef.current = null; setTitle(''); setPhase('searching') }}
                  className="text-sm px-4 py-2.5 rounded-lg"
                  style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
                >
                  Start over
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
