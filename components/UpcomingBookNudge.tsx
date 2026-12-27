'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useClubToday } from '@/lib/ClubSettingsContext'
import { useMember } from '@/lib/MemberContext'
import { getShelfForMember } from '@/lib/data'
import type { Book, ShelfState } from '@/lib/types'

// States where the nudge should be hidden — member is already engaged with the book
const ACTIVE_STATES: ShelfState[] = ['currently_reading', 'on_pause', 'read', 'left_behind']

/**
 * Shown on the home page inside the "We're reading" card when the member is
 * signed in and hasn't meaningfully engaged with the upcoming club book on
 * their shelf. Disappears if they're currently reading it, on pause, have
 * read it, or left it behind. Also disappears after the meeting date passes.
 */
export default function UpcomingBookNudge({
  book,
  meetingDate,
}: {
  book: Book
  meetingDate: string
}) {
  const { memberId } = useMember()
  const today = useClubToday()
  const [shelfState, setShelfState] = useState<ShelfState | 'not_on_shelf' | 'loading'>('loading')

  useEffect(() => {
    if (!memberId) { setShelfState('not_on_shelf'); return }
    getShelfForMember(memberId, { bookId: book.id }).then(entries => {
      const entry = entries[0] ?? null
      setShelfState(entry ? entry.state : 'not_on_shelf')
    })
  }, [memberId, book.id])

  // Don't show if: not signed in, still loading, actively engaged, or meeting has passed
  if (!memberId) return null
  if (shelfState === 'loading') return null
  if (ACTIVE_STATES.includes(shelfState as ShelfState)) return null
  if (meetingDate < today) return null

  const isQueued = shelfState === 'want_to_read'

  return (
    <div className="flex items-center justify-between gap-4 mt-3 pt-3" style={{ borderTop: '1px solid var(--border)' }}>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        {isQueued ? 'Have you started this?' : 'Add it to your shelf'}
      </p>
      <Link
        href={`/books/${book.id}?from=home`}
        className="text-sm px-3 py-2 rounded-lg shrink-0"
        style={{
          backgroundColor: 'var(--accent)',
          color: '#fff',
          minHeight: '44px',
          display: 'inline-flex',
          alignItems: 'center',
        }}
      >
        {isQueued ? 'Track your reading →' : 'Add to shelf →'}
      </Link>
    </div>
  )
}
