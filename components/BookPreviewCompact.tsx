'use client'

import Link from 'next/link'
import type { Book, ClubStatus } from '@/lib/types'
import { libraryAuthorUrl } from '@/lib/utils'
import { useClubSettings } from '@/lib/ClubSettingsContext'
import { NonFictionBadge, ClubStatusBadge } from './BookBadge'

interface BookPreviewCompactProps {
  book: Book
  clubStatus?: ClubStatus
  compact?: boolean        // 28×42 cover (search results), default 40×60
  noLink?: boolean         // disable title link (Google Books candidates without a DB id)
  footer?: React.ReactNode // content below author line
  href?: string            // override default /books/[id] link
}

export default function BookPreviewCompact({
  book,
  clubStatus,
  compact = false,
  noLink = false,
  footer,
  href,
}: BookPreviewCompactProps) {
  const settings = useClubSettings()
  const coverW = compact ? 28 : 40
  const coverH = compact ? 42 : 60
  const linkHref = href ?? `/books/${book.id}`

  const titleNode = noLink ? (
    <span className="font-semibold leading-tight">{book.title}</span>
  ) : (
    <Link
      href={linkHref}
      className="font-semibold leading-tight hover:underline"
      style={{ color: 'inherit' }}
    >
      {book.title}
    </Link>
  )

  return (
    <div className="flex items-start gap-3">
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
          {titleNode}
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
        {footer && <div className="mt-0.5">{footer}</div>}
      </div>
    </div>
  )
}
