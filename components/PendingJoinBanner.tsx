'use client'

import { useEffect, useState } from 'react'
import { useMember } from '@/lib/MemberContext'

/**
 * App-wide banner shown to admins when people are waiting to join through the
 * club's invite link (#214). Hidden for non-admins and when the queue is empty,
 * so the organizer notices requests without having to check the panel.
 */
export default function PendingJoinBanner() {
  const { isAdmin } = useMember()
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!isAdmin) return
    let cancelled = false
    fetch('/api/members?pending=true')
      .then(res => (res.ok ? res.json() : []))
      .then(data => {
        if (!cancelled && Array.isArray(data)) setCount(data.length)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isAdmin])

  if (!isAdmin || count === 0) return null

  return (
    <div
      role="status"
      className="px-4 py-2 text-sm text-center"
      style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
    >
      {count === 1 ? '1 person is' : `${count} people are`} waiting to join.{' '}
      <a href="/admin?tab=members" className="underline font-medium">
        Review requests
      </a>
    </div>
  )
}
