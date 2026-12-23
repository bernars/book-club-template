'use client'

import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { upsertPollResponse } from '@/lib/data'
import { useMember } from '@/lib/MemberContext'
import SignInPrompt from './SignInPrompt'
import type { SchedulePoll } from '@/lib/types'

export default function SchedulePollResponse({ poll }: { poll: SchedulePoll }) {
  const { memberId, isLoadingAuth } = useMember()
  const [selected, setSelected] = useState<string[]>([])
  const [noneWork, setNoneWork] = useState(false)
  const [loading, setLoading] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const alreadyResponded = memberId
    ? (poll.responses ?? []).some(r => r.member_id === memberId)
    : false

  function toggleDate(date: string) {
    setNoneWork(false)
    setSelected(prev =>
      prev.includes(date) ? prev.filter(d => d !== date) : [...prev, date]
    )
  }

  function toggleNone() {
    setSelected([])
    setNoneWork(prev => !prev)
  }

  async function handleSubmit() {
    if (!memberId) return
    setLoading(true)
    setSubmitError(null)
    try {
      const { error } = await upsertPollResponse(poll.id, memberId, selected)
      if (error) {
        setSubmitError('Something went wrong — your availability wasn\'t saved. Please try again.')
        return
      }
      setSuccessMessage(noneWork ? 'Got it, we\'ll miss you!' : 'Response saved — thanks!')
      setOpen(false)
    } catch {
      setSubmitError('Something went wrong — your availability wasn\'t saved. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (successMessage || alreadyResponded) {
    return (
      <div className="rounded-xl px-5 py-4" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}>
        <p className="text-sm" style={{ color: '#16a34a' }}>
          ✓ {successMessage ?? 'You\'ve already responded to this poll.'}
        </p>
      </div>
    )
  }

  // Don't show sign-in prompt while session is still being verified
  if (isLoadingAuth) {
    return null
  }

  if (!memberId) {
    return (
      <div className="rounded-xl px-5 py-4" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}>
        <SignInPrompt action="mark your availability" />
      </div>
    )
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="w-full rounded-xl px-5 py-4 text-sm text-left"
        style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', minHeight: '44px' }}
      >
        Mark your availability →
      </button>
    )
  }

  const canSubmit = selected.length > 0 || noneWork

  return (
    <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}>
      <div>
        <p className="text-xs mb-2" style={{ color: 'var(--muted)' }}>
          Check all dates that work for you:
        </p>
        <div className="space-y-2">
          {poll.proposed_dates.map(date => (
            <label key={date} className="flex items-center gap-3 cursor-pointer" style={{ minHeight: '44px' }}>
              <input
                type="checkbox"
                checked={selected.includes(date)}
                onChange={() => toggleDate(date)}
                disabled={noneWork}
                className="rounded"
              />
              <span className="text-sm" style={{ opacity: noneWork ? 0.4 : 1 }}>
                {format(parseISO(date), 'EEE, MMM d, yyyy')}
              </span>
            </label>
          ))}
          <label
            className="flex items-center gap-3 cursor-pointer"
            style={{ minHeight: '44px', borderTop: '1px solid var(--border)', paddingTop: '0.5rem', marginTop: '0.25rem' }}
          >
            <input
              type="checkbox"
              checked={noneWork}
              onChange={toggleNone}
              className="rounded"
            />
            <span className="text-sm">None of these dates work for me</span>
          </label>
        </div>
      </div>

      {submitError && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{submitError}</p>
      )}

      <div className="flex items-center gap-3">
        <button
          onClick={handleSubmit}
          disabled={loading || !canSubmit}
          className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
        >
          {loading ? 'Saving…' : 'Submit availability'}
        </button>
        <button
          onClick={() => { setOpen(false); setSelected([]); setNoneWork(false); setSubmitError(null) }}
          disabled={loading}
          className="text-sm"
          style={{ color: 'var(--muted)', minHeight: '44px' }}
        >
          Cancel
        </button>
      </div>

      {!canSubmit && (
        <p className="text-xs" style={{ color: 'var(--muted)' }}>
          Make a selection to submit.
        </p>
      )}
    </div>
  )
}
