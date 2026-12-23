'use client'

import { useState } from 'react'
import Link from 'next/link'

export type ReadStatusMember = { id: string; name: string }

interface ReadStatusProps {
  members: ReadStatusMember[]
  /** Verb phrase for exactly one member — e.g. "has read this" */
  singular: string
  /** Verb phrase for two or more members — e.g. "have read this" */
  plural: string
  /** If provided, the verb phrase links to this URL (e.g. the book detail page). */
  bookHref?: string
  /** If provided, appended as ?from=… to member profile links (e.g. "club" or "shelf"). */
  memberFrom?: string
}

export default function ReadStatus({ members, singular, plural, bookHref, memberFrom }: ReadStatusProps) {
  const [modalOpen, setModalOpen] = useState(false)

  if (members.length === 0) return null

  const verb = members.length === 1 ? singular : plural
  const verbNode = bookHref ? (
    <Link
      href={bookHref}
      className="hover:underline"
      style={{ color: 'inherit' }}
    >
      {verb}
    </Link>
  ) : (
    <span>{verb}</span>
  )

  let namesPart: React.ReactNode

  if (members.length === 1) {
    namesPart = <MemberLink member={members[0]} memberFrom={memberFrom} />
  } else if (members.length === 2) {
    namesPart = (
      <>
        <MemberLink member={members[0]} memberFrom={memberFrom} /> and <MemberLink member={members[1]} memberFrom={memberFrom} />
      </>
    )
  } else {
    const visible = members.slice(0, 2)
    const overflowCount = members.length - 2
    namesPart = (
      <>
        <MemberLink member={visible[0]} memberFrom={memberFrom} />, <MemberLink member={visible[1]} memberFrom={memberFrom} />, and{' '}
        <button
          onClick={() => setModalOpen(true)}
          className="underline"
          style={{ color: 'inherit' }}
        >
          {overflowCount} {overflowCount === 1 ? 'other' : 'others'}
        </button>
      </>
    )
  }

  return (
    <>
      <p className="text-xs mt-1.5" style={{ color: 'var(--muted)' }}>
        {namesPart} {verbNode}
      </p>

      {modalOpen && (
        <ReadStatusModal
          members={members}
          label={plural}
          memberFrom={memberFrom}
          onClose={() => setModalOpen(false)}
        />
      )}
    </>
  )
}

function MemberLink({ member, memberFrom }: { member: ReadStatusMember; memberFrom?: string }) {
  const href = memberFrom ? `/members/${member.id}?from=${memberFrom}` : `/members/${member.id}`
  return (
    <Link
      href={href}
      className="font-medium hover:underline"
      style={{ color: 'inherit' }}
    >
      {member.name}
    </Link>
  )
}

function ReadStatusModal({
  members,
  label,
  memberFrom,
  onClose,
}: {
  members: ReadStatusMember[]
  label: string
  memberFrom?: string
  onClose: () => void
}) {
  return (
    // Backdrop
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}
      onClick={onClose}
    >
      {/* Panel — stop click propagation so clicking inside doesn't close */}
      <div
        className="w-full max-w-xs rounded-2xl p-5 space-y-3"
        style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold" style={{ color: 'var(--foreground)' }}>
            {label.charAt(0).toUpperCase() + label.slice(1)}
          </h2>
          <button
            onClick={onClose}
            className="text-sm"
            style={{ color: 'var(--muted)', minHeight: '44px', minWidth: '44px' }}
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <ul className="space-y-2">
          {members.map(m => (
            <li key={m.id}>
              <Link
                href={memberFrom ? `/members/${m.id}?from=${memberFrom}` : `/members/${m.id}`}
                onClick={onClose}
                className="text-sm hover:underline"
                style={{ color: 'var(--foreground)' }}
              >
                {m.name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
