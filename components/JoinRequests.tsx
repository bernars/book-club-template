'use client'

import { useEffect, useState } from 'react'
import type { Member } from '@/lib/types'

/**
 * Admin panel: pending join requests plus the club's shareable invite link
 * (#214). People who used the join link appear here for the admin to approve
 * or decline; approving turns them into an active member who can sign in.
 */

const card = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: '0.75rem',
}

export default function JoinRequests({ onApprove }: { onApprove: () => void }) {
  const [pending, setPending] = useState<Member[]>([])
  const [code, setCode] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetch('/api/members?pending=true'), fetch('/api/admin/join-code')])
      .then(async ([pRes, cRes]) => {
        if (cancelled) return
        if (pRes.ok) setPending(await pRes.json())
        if (cRes.ok) setCode((await cRes.json()).code ?? null)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const link = code ? `${window.location.origin}/join?c=${code}` : ''

  async function copyLink() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard blocked; the field is selectable as a fallback */
    }
  }

  async function approve(member: Member) {
    setBusyId(member.id)
    const res = await fetch(`/api/members/${member.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: true }),
    })
    setBusyId(null)
    if (res.ok) {
      setPending(prev => prev.filter(p => p.id !== member.id))
      onApprove()
    }
  }

  async function decline(member: Member) {
    setBusyId(member.id)
    const res = await fetch(`/api/members/${member.id}`, { method: 'DELETE' })
    setBusyId(null)
    if (res.ok) setPending(prev => prev.filter(p => p.id !== member.id))
  }

  return (
    <div className="space-y-4">
      {pending.length > 0 && (
        <section aria-label="Requests to join" className="p-4 space-y-3" style={card}>
          <h3 className="font-semibold">Requests to join ({pending.length})</h3>
          {pending.map(member => (
            <div key={member.id} className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{member.name}</p>
                <p className="text-sm truncate" style={{ color: 'var(--muted)' }}>
                  {member.email}
                </p>
              </div>
              <button
                onClick={() => approve(member)}
                disabled={busyId === member.id}
                aria-label={`Approve ${member.name}`}
                className="text-sm px-3 py-2 rounded-lg shrink-0 disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
              >
                Approve
              </button>
              <button
                onClick={() => decline(member)}
                disabled={busyId === member.id}
                aria-label={`Decline ${member.name}`}
                className="text-sm px-3 py-2 rounded-lg shrink-0 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--card)',
                  color: 'var(--foreground)',
                  border: '1px solid var(--border)',
                  minHeight: '44px',
                }}
              >
                Decline
              </button>
            </div>
          ))}
        </section>
      )}

      <section aria-label="Club invite link" className="p-4 space-y-2" style={card}>
        <h3 className="font-semibold">Invite link</h3>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Share this link so people can add themselves to the club. New members appear above for you
          to approve before they can sign in.
        </p>
        <div className="flex items-center gap-2">
          <input
            readOnly
            value={link}
            aria-label="Club join link"
            onFocus={e => e.currentTarget.select()}
            className="flex-1 min-w-0 rounded-lg px-3 py-2 text-sm"
            style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)', minHeight: '44px' }}
          />
          <button
            onClick={copyLink}
            disabled={!link}
            className="text-sm px-3 py-2 rounded-lg shrink-0 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--card)',
              color: 'var(--foreground)',
              border: '1px solid var(--border)',
              minHeight: '44px',
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </section>
    </div>
  )
}
