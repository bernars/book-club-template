'use client'

import { useState } from 'react'
import { useMember } from '@/lib/MemberContext'
import SignInPrompt from './SignInPrompt'
import { ERROR_CODES, MEETING_DELETED, failureBody, failureMessage } from '@/lib/shared-messages'

export default function HostSignUp({ meetingId }: { meetingId: string }) {
  const { memberId, memberName } = useMember()
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSignUp() {
    if (!memberId) return
    setLoading(true)
    setError(null)

    // Identity comes from the session server-side; you can only volunteer yourself.
    const res = await fetch(`/api/meetings/${meetingId}/host`, {
      method: 'POST',
    })

    setLoading(false)

    if (!res.ok) {
      setError(
        failureMessage(await failureBody(res), 'Your offer to host didn\'t go through, so this meeting still has no host. Select "I\'ll host" again.', {
          [ERROR_CODES.meetingHasHost]: 'Someone else volunteered to host while you had this page open. Refresh the page to see who\'s hosting.',
          [ERROR_CODES.meetingNotFound]: MEETING_DELETED,
        }),
      )
      return
    }

    setDone(true)
  }

  if (done) {
    return <p className="text-xl font-semibold">{memberName}</p>
  }

  if (!memberId) {
    return (
      <div className="flex items-center justify-between">
        <p style={{ color: 'var(--muted)' }}>No host yet — want to volunteer?</p>
        <SignInPrompt action="volunteer to host" />
      </div>
    )
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <p style={{ color: 'var(--muted)' }}>No host yet — want to volunteer?</p>
        <button
          onClick={handleSignUp}
          disabled={loading}
          className="text-xs px-3 py-1.5 rounded-full disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
        >
          {loading ? 'Saving…' : "I'll host →"}
        </button>
      </div>
      {error && (
        <p className="text-xs" role="alert" style={{ color: '#dc2626' }}>
          {error}
        </p>
      )}
    </div>
  )
}
