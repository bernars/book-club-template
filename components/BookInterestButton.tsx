'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { addBookInterest, removeBookInterest } from '@/lib/data'
import { useMember } from '@/lib/MemberContext'
import SignInPrompt from './SignInPrompt'
import type { BookInterest } from '@/lib/types'

function LinkedNamesList({ members, memberFrom }: { members: { id: string; name: string }[]; memberFrom?: string }) {
  const links = members.map(m => (
    <Link
      key={m.id}
      href={memberFrom ? `/members/${m.id}?from=${memberFrom}` : `/members/${m.id}`}
      className="hover:underline"
      style={{ color: 'inherit' }}
    >
      {m.name}
    </Link>
  ))
  if (links.length === 1) return <>{links[0]}</>
  if (links.length === 2) return <>{links[0]} and {links[1]}</>
  return (
    <>
      {links.slice(0, -1).map((l, i) => <span key={i}>{l}, </span>)}
      and {links[links.length - 1]}
    </>
  )
}

export default function BookInterestButton({
  bookId,
  initialInterests,
  memberFrom,
}: {
  bookId: string
  initialInterests: BookInterest[]
  memberFrom?: string
}) {
  const router = useRouter()
  const { memberId } = useMember()
  const [interests, setInterests] = useState<BookInterest[]>(initialInterests)
  const [loading, setLoading] = useState(false)
  const [toggleError, setToggleError] = useState<string | null>(null)

  const interestedInterests = interests.filter(i => i.is_interested !== false)
  const interestedIds = new Set(interestedInterests.map(i => i.member_id))
  const isInterested = memberId ? interestedIds.has(memberId) : false

  async function handleToggle() {
    if (!memberId || loading) return
    setLoading(true)
    setToggleError(null)
    if (isInterested) {
      const { error } = await removeBookInterest(bookId, memberId)
      if (error) {
        setLoading(false)
        setToggleError('Your interest wasn\'t removed, so you\'re still marked as interested. Select "Interested" again to remove it.')
        return
      }
      setInterests(prev =>
        prev.map(i => (i.member_id === memberId ? { ...i, is_interested: false } : i))
      )
    } else {
      const data = await addBookInterest(bookId, memberId)
      if (!data) {
        setLoading(false)
        setToggleError('Your interest wasn\'t saved, so nothing has changed. Select "We should read this!" again.')
        return
      }
      setInterests(prev => {
        const without = prev.filter(i => i.member_id !== memberId)
        return [...without, data as BookInterest]
      })
    }
    setLoading(false)
    router.refresh()
  }

  const members = interestedInterests.map(i => i.member).filter(Boolean) as { id: string; name: string }[]
  const count = members.length

  return (
    <div className="space-y-1.5">
      {count > 0 && (
        <p className="text-xs" style={{ color: 'var(--muted)' }}>
          {count} interested: <LinkedNamesList members={members} memberFrom={memberFrom} />
        </p>
      )}

      {toggleError && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{toggleError}</p>
      )}
      {!memberId ? (
        <SignInPrompt action="mark your interest" />
      ) : (
        <button
          onClick={handleToggle}
          disabled={loading}
          aria-pressed={isInterested}
          aria-label={isInterested ? 'Remove my interest in this book' : 'Mark my interest in this book'}
          className="text-xs px-2.5 py-1.5 rounded transition-colors disabled:opacity-50"
          style={{
            border: '1px solid var(--border)',
            color: isInterested ? 'var(--foreground)' : 'var(--muted)',
            backgroundColor: isInterested ? 'var(--card)' : 'transparent',
            minHeight: '44px',
          }}
        >
          {loading ? '…' : isInterested ? 'Interested ✓' : '+ We should read this!'}
        </button>
      )}
    </div>
  )
}
