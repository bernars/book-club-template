'use client'

import { useState, type ReactNode } from 'react'

/**
 * Guided setup for a library search link. Rather than asking the organizer to
 * hand-edit a URL and insert a {query} placeholder, it asks them to run a real
 * search for a known word, paste the results-page address, and swaps that word
 * for {query} — so the template matches whatever search parameter their catalog
 * uses. Used for the catalog search link and the author search link (#220).
 */

/** Whole-word match, so the word can't match inside a longer word. A plain \b
 *  won't do: URL encodings like %20 and %3D end in a digit or letter, so
 *  "%20Eliot" has no \b before "Eliot". An encoding counts as a separator. */
function wholeWord(word: string, flags: string) {
  return new RegExp(`(?<=^|[^A-Za-z0-9]|%[0-9A-Fa-f]{2})${word}(?=$|[^A-Za-z0-9])`, flags)
}

export type SearchDerivation = { template: string } | { problem: 'not-found' | 'extra-words' }

/**
 * Turn a pasted results URL into a search template, or say why it can't be.
 * `extraWord` is the word someone would add by searching more than asked (the
 * author's name alongside a title, a given name alongside a surname). Only
 * `searchWord` is swapped for {query}, so extra words would be appended to every
 * search and find nothing.
 */
function deriveSearchTemplate(
  pastedUrl: string,
  searchWord: string,
  extraWord: string
): SearchDerivation {
  const trimmed = pastedUrl.trim()
  // The catalog may not put searches in the address at all.
  if (!wholeWord(searchWord, 'i').test(trimmed)) return { problem: 'not-found' }
  if (wholeWord(extraWord, 'i').test(trimmed)) return { problem: 'extra-words' }
  return { template: trimmed.replace(wholeWord(searchWord, 'gi'), '{query}') }
}

const fieldStyle = {
  border: '1px solid var(--border)',
  backgroundColor: 'var(--background)',
  color: 'var(--foreground)',
  borderRadius: '0.5rem',
  padding: '0.5rem 0.75rem',
  minHeight: '44px',
  width: '100%',
}

const primaryBtn = {
  backgroundColor: 'var(--accent)',
  color: '#fff',
  border: '1px solid var(--accent)',
  borderRadius: '0.5rem',
  padding: '0.5rem 0.75rem',
  minHeight: '44px',
  fontSize: '0.875rem',
}

const secondaryBtn = {
  backgroundColor: 'var(--background)',
  color: 'var(--foreground)',
  border: '1px solid var(--border)',
  borderRadius: '0.5rem',
  padding: '0.5rem 0.75rem',
  minHeight: '44px',
  fontSize: '0.875rem',
}

type Props = {
  id: string
  label: string
  /** Accessible name for the paste field. */
  pasteLabel: string
  instruction: ReactNode
  searchWord: string
  extraWord: string
  extraWordsMessage: ReactNode
  previewLabel: string
  /** What the Test button searches for, in place of {query}. */
  testQuery: string
  placeholder: string
  /** The saved template, or null when none is set. */
  value: string | null
  onUse: (template: string) => void
  /** When given, a saved link shows a Remove button that calls this. */
  onRemove?: () => void
}

export default function GuidedSearchLink({
  id,
  label,
  pasteLabel,
  instruction,
  searchWord,
  extraWord,
  extraWordsMessage,
  previewLabel,
  testQuery,
  placeholder,
  value,
  onUse,
  onRemove,
}: Props) {
  const [pasted, setPasted] = useState('')
  const [flowOpen, setFlowOpen] = useState(false)

  // For button names: "Test author search link", without "(optional)".
  const subject = label.replace(/\s*\(optional\)$/i, '').toLowerCase()
  const derivation = deriveSearchTemplate(pasted, searchWord, extraWord)
  const derived = 'template' in derivation ? derivation.template : null

  /** Build a real search URL from a template and open it, so the person can
   *  see whether it lands on results before saving. */
  function openTest(template: string) {
    const url = template.replace('{query}', encodeURIComponent(testQuery))
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  function close() {
    setFlowOpen(false)
    setPasted('')
  }

  if (value && !flowOpen) {
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-sm break-all" style={{ color: 'var(--muted)', fontFamily: 'monospace' }}>
          {value}
        </p>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => openTest(value)}
            aria-label={`Test ${subject}`}
            style={secondaryBtn}
          >
            Test
          </button>
          <button
            type="button"
            onClick={() => {
              setFlowOpen(true)
              setPasted('')
            }}
            aria-label={`Change ${subject}`}
            style={secondaryBtn}
          >
            Change
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={`Remove ${subject}`}
              style={secondaryBtn}
            >
              Remove
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        {instruction}
      </p>
      <label htmlFor={id} className="sr-only">
        {pasteLabel}
      </label>
      <input
        id={id}
        type="url"
        value={pasted}
        onChange={e => setPasted(e.target.value)}
        placeholder={placeholder}
        style={fieldStyle}
      />
      {pasted.trim() &&
        (derived ? (
          <div className="space-y-2">
            <p className="text-sm">{previewLabel}</p>
            <p className="text-sm break-all" style={{ color: 'var(--muted)', fontFamily: 'monospace' }}>
              {derived}
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <button type="button" onClick={() => openTest(derived)} style={secondaryBtn}>
                Test
              </button>
              <button
                type="button"
                onClick={() => {
                  onUse(derived)
                  close()
                }}
                style={primaryBtn}
              >
                Use this link
              </button>
              {value && (
                <button type="button" onClick={close} style={secondaryBtn}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        ) : 'problem' in derivation && derivation.problem === 'extra-words' ? (
          <p className="text-sm" role="alert" style={{ color: '#dc2626' }}>
            {extraWordsMessage}
          </p>
        ) : (
          <p className="text-sm" role="alert" style={{ color: '#dc2626' }}>
            That address doesn&apos;t include your search, so it can&apos;t be used. Your catalog may
            not put searches in the web address.
          </p>
        ))}
    </div>
  )
}
