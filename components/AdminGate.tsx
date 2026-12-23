'use client'

import { useState, useEffect } from 'react'
import { useMember } from '@/lib/MemberContext'
import { ADMIN_PANEL_UNAVAILABLE } from '@/lib/shared-messages'
import AdminDashboard from './AdminDashboard'
import AdminMessage from './AdminMessage'

export default function AdminGate({ initialTab }: { initialTab?: string } = {}) {
  const { memberId, isLoadingAuth } = useMember()
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    fetch('/api/admin/check')
      .then(async r => {
        // 503 means the check couldn't reach the database, not "not an admin".
        // It used to show "You don't have admin access" to the organizer (#229).
        if (r.status === 503) {
          setUnavailable(true)
          setIsAdmin(false)
          return
        }
        const { isAdmin } = await r.json()
        setIsAdmin(isAdmin === true)
      })
      .catch(() => setIsAdmin(false))
  }, [])

  // Wait for both the session and the server check before deciding what to show.
  if (isLoadingAuth || isAdmin === null) return null

  if (unavailable) {
    return (
      <div className="space-y-2">
        <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--accent)' }}>Admin</h1>
        <p className="text-sm" role="alert" style={{ color: 'var(--muted)' }}>
          <AdminMessage>{ADMIN_PANEL_UNAVAILABLE}</AdminMessage>
        </p>
      </div>
    )
  }

  if (isAdmin) {
    return <AdminDashboard initialTab={initialTab} />
  }

  return (
    <div className="space-y-2">
      <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--accent)' }}>Admin</h1>
      {memberId ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          You don&apos;t have admin access. Ask a club admin to grant it to you.
        </p>
      ) : (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Sign in with your member email to continue. If you&apos;re an admin, the panel
          will open once you&apos;re signed in.
        </p>
      )}
    </div>
  )
}
