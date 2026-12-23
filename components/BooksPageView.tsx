'use client'

import { Suspense, useState, useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import type { Meeting, Book, VoteRound, ClubStatus, ShelfEntry, Member } from '@/lib/types'
import BooksTabView from './BooksTabView'
import VoteRoundBanner from './VoteRoundBanner'
import ShelfPageView from './ShelfPageView'
import { useMember } from '@/lib/MemberContext'

type Tab = 'shelf' | 'club'

export interface BooksPageViewProps {
  pastReads: Meeting[]
  suggestions: Book[]
  readBookIds: string[]
  meetingBooks: Meeting[]
  activeVoteRound: VoteRound | null
  clubStatuses?: Record<string, ClubStatus>
  clubShelfEntries?: ShelfEntry[]
  members?: Pick<Member, 'id' | 'name'>[]
}

// Inner component — uses useSearchParams, must be inside a Suspense boundary
function BooksPageContent({
  pastReads,
  suggestions,
  readBookIds,
  meetingBooks,
  activeVoteRound,
  clubStatuses = {},
  clubShelfEntries = [],
  members = [],
}: BooksPageViewProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { memberId } = useMember()
  const [membersOpen, setMembersOpen] = useState(false)
  const membersRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!membersOpen) return
    function handleClick(e: MouseEvent) {
      if (membersRef.current && !membersRef.current.contains(e.target as Node)) {
        setMembersOpen(false)
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMembersOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKey)
    }
  }, [membersOpen])
  const tab: Tab = searchParams.get('tab') === 'club' ? 'club' : 'shelf'

  function switchTab(newTab: Tab) {
    const params = new URLSearchParams(searchParams.toString())
    // `fiction` is the one filter param both tabs read. Clear it on a switch so
    // one tab's choice never silently filters the other (#101). Each tab's own
    // keys (within/unweighed for Club, states/ratings/sort for Shelf) are inert
    // on the other tab, so they stay and preserve that tab's view.
    params.delete('fiction')
    if (newTab === 'shelf') {
      params.delete('tab')
    } else {
      params.set('tab', newTab)
      // focus param only applies to shelf search — clear it when switching to Club
      params.delete('focus')
    }
    const query = params.toString()
    router.replace(`/books${query ? `?${query}` : ''}`)
  }

  const clubContent = (
    <div className="space-y-6">
      {activeVoteRound && (
        <VoteRoundBanner
          round={activeVoteRound}
          hideButton={activeVoteRound.status === 'suggesting'}
          clubTab
        />
      )}
      <BooksTabView
        pastReads={pastReads}
        suggestions={suggestions}
        readBookIds={readBookIds}
        clubStatuses={clubStatuses}
        clubShelfEntries={clubShelfEntries}
      />
    </div>
  )

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <div className="hidden lg:block mb-6">
        <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--accent)' }}>
          Books
        </h1>
      </div>

      {/* Tab switcher + Members dropdown */}
      <div className="flex items-center justify-between mb-6">
        <div role="tablist" aria-label="Books sections" className="flex gap-2">
          {(['shelf', 'club'] as const).map(t => (
            <button
              key={t}
              role="tab"
              id={`books-tab-${t}`}
              aria-selected={tab === t}
              aria-controls={`books-panel-${t}`}
              onClick={() => switchTab(t)}
              className="text-xs sm:text-sm px-3 sm:px-4 rounded-full transition-colors"
              style={{
                backgroundColor: tab === t ? 'var(--accent)' : 'transparent',
                color: tab === t ? '#fff' : 'var(--muted)',
                border: tab === t ? 'none' : '1px solid var(--border)',
                minHeight: '44px',
              }}
            >
              {t === 'shelf' ? 'My Book Shelf' : 'Club Books'}
            </button>
          ))}
        </div>

        {memberId && members.length > 0 && (
          <div className="relative" ref={membersRef}>
            <button
              onClick={() => setMembersOpen(prev => !prev)}
              aria-expanded={membersOpen}
              aria-haspopup="menu"
              className="text-sm flex items-center gap-1"
              style={{ color: 'var(--muted)', minHeight: '44px' }}
            >
              Members
              <span aria-hidden="true" style={{ fontSize: '10px' }}>{membersOpen ? '▲' : '▼'}</span>
            </button>
            {membersOpen && (
              <div
                role="menu"
                aria-label="Club members"
                className="absolute right-0 mt-1 rounded-xl py-2 z-10"
                style={{
                  backgroundColor: 'var(--card)',
                  border: '1px solid var(--border)',
                  minWidth: '180px',
                  boxShadow: '0 4px 20px rgba(0,0,0,0.10)',
                }}
              >
                {members.map(m => (
                  <Link
                    key={m.id}
                    href={`/members/${m.id}?from=club`}
                    role="menuitem"
                    onClick={() => setMembersOpen(false)}
                    className="block px-4 py-2 text-sm hover:bg-cyan-50"
                    style={{ color: 'var(--foreground)', minHeight: '44px', display: 'flex', alignItems: 'center' }}
                  >
                    {m.name}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div
        role="tabpanel"
        id="books-panel-shelf"
        aria-labelledby="books-tab-shelf"
        hidden={tab !== 'shelf'}
      >
        {tab === 'shelf' && <ShelfPageView meetingBooks={meetingBooks} suggestions={suggestions} embedded clubStatuses={clubStatuses} clubShelfEntries={clubShelfEntries} />}
      </div>

      <div
        role="tabpanel"
        id="books-panel-club"
        aria-labelledby="books-tab-club"
        hidden={tab !== 'club'}
      >
        {tab === 'club' && clubContent}
      </div>
    </div>
  )
}

// Outer wrapper provides Suspense boundary required by useSearchParams
export default function BooksPageView(props: BooksPageViewProps) {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto px-4 py-8">
          <p className="text-sm" style={{ color: 'var(--muted)' }}>Loading…</p>
        </div>
      }
    >
      <BooksPageContent {...props} />
    </Suspense>
  )
}
