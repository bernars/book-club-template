'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { Book, ClubStatus } from '@/lib/types'
import { libraryAuthorUrl } from '@/lib/utils'
import { useClubSettings } from '@/lib/ClubSettingsContext'
import { NonFictionBadge, ClubStatusBadge } from './BookBadge'

interface BookPreviewProps {
  book: Book
  clubStatus?: ClubStatus
  meta?: React.ReactNode     // below author: suggester, shelf state, etc.
  actions?: React.ReactNode  // below main content area
  border?: string            // override default card border
  featured?: boolean         // 64×96 cover instead of default 40×60
  noShell?: boolean          // skip card border/bg/padding
  href?: string              // override default /books/[id] link
}

export default function BookPreview({
  book,
  clubStatus,
  meta,
  actions,
  border,
  featured = false,
  noShell = false,
  href,
}: BookPreviewProps) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const settings = useClubSettings()

  const coverW = featured ? 64 : 40
  const coverH = featured ? 96 : 60
  const linkHref = href ?? `/books/${book.id}`

  const content = (
    <div className="flex items-start gap-4">
      {book.cover_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={book.cover_url}
          alt=""
          aria-hidden="true"
          width={coverW}
          height={coverH}
          className="rounded shadow shrink-0 mt-0.5"
          style={{ width: coverW, height: coverH, objectFit: 'cover' }}
        />
      ) : (
        <div
          className="rounded shrink-0 mt-0.5"
          style={{
            width: coverW,
            height: coverH,
            backgroundColor: 'var(--border)',
          }}
          aria-hidden="true"
        />
      )}

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Link
            href={linkHref}
            className="font-semibold leading-tight hover:underline"
            style={{ color: 'inherit' }}
          >
            {book.title}
          </Link>
          {book.is_nonfiction && <NonFictionBadge />}
          {clubStatus && <ClubStatusBadge status={clubStatus} />}
        </div>

        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          by{' '}
          <a
            href={libraryAuthorUrl(settings, book.author) ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline"
            style={{ color: 'inherit' }}
          >
            {book.author}
          </a>
        </p>

        {book.description && (
          <div className="mt-1">
            <button
              onClick={() => setDetailsOpen(o => !o)}
              aria-expanded={detailsOpen}
              className="text-xs"
              style={{ color: 'var(--muted)' }}
            >
              {detailsOpen ? 'Details ▴' : 'Details ▾'}
            </button>
            {detailsOpen && (
              <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--muted)' }}>
                {book.description}
              </p>
            )}
          </div>
        )}

        {meta && <div className="mt-1.5">{meta}</div>}

        {actions && <div className="mt-3">{actions}</div>}
      </div>
    </div>
  )

  if (noShell) {
    return content
  }

  return (
    <div
      className="rounded-xl p-4"
      style={{
        backgroundColor: 'var(--card)',
        border: border ?? '1px solid var(--border)',
      }}
    >
      {content}
    </div>
  )
}
