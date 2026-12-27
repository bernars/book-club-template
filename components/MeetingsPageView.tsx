'use client'

import { Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useClubToday } from '@/lib/ClubSettingsContext'
import type { Meeting } from '@/lib/types'
import MeetingPreview from './MeetingPreview'

type Tab = 'upcoming' | 'past'

interface MeetingsPageViewProps {
  upcoming: Meeting[]
  past: Meeting[]
}

function MeetingsPageContent({ upcoming, past }: MeetingsPageViewProps) {
  const router = useRouter()
  const today = useClubToday()
  const searchParams = useSearchParams()
  const tab: Tab = searchParams.get('tab') === 'past' ? 'past' : 'upcoming'
  const nextUpcomingId = upcoming.find(m => m.status === 'upcoming')?.id

  function switchTab(newTab: Tab) {
    const params = new URLSearchParams(searchParams.toString())
    if (newTab === 'upcoming') {
      params.delete('tab')
    } else {
      params.set('tab', newTab)
    }
    const query = params.toString()
    router.replace(`/meetings${query ? `?${query}` : ''}`)
  }

  return (
    <div className="space-y-6">
      {/* Header — desktop only */}
      <div className="hidden lg:block">
        <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--accent)' }}>
          Meetings
        </h1>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {past.length} past · {upcoming.length} upcoming
        </p>
      </div>

      {/* Tab bar */}
      <div
        role="tablist"
        aria-label="Meetings sections"
        className="flex gap-1 p-1 rounded-lg"
        style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
      >
        {(['upcoming', 'past'] as const).map(t => (
          <button
            key={t}
            role="tab"
            id={`tab-meetings-${t}`}
            aria-selected={tab === t}
            aria-controls={`panel-meetings-${t}`}
            onClick={() => switchTab(t)}
            className="flex-1 py-2 text-sm rounded transition-colors"
            style={{
              backgroundColor: tab === t ? 'var(--accent)' : 'transparent',
              color: tab === t ? '#fff' : 'var(--muted)',
              minHeight: '44px',
            }}
          >
            {t === 'upcoming'
              ? `Upcoming (${upcoming.length})`
              : `Past (${past.length})`}
          </button>
        ))}
      </div>

      {/* Upcoming panel */}
      <div
        role="tabpanel"
        id="panel-meetings-upcoming"
        aria-labelledby="tab-meetings-upcoming"
        hidden={tab !== 'upcoming'}
      >
        {tab === 'upcoming' && (
          <div className="space-y-3">
            {upcoming.length === 0 ? (
              <p style={{ color: 'var(--muted)' }}>No upcoming meetings.</p>
            ) : (
              upcoming.map(meeting => (
                <MeetingPreview
                  key={meeting.id}
                  meeting={meeting}
                  today={today}
                  // "Next" is the soonest meeting that's actually happening, not
                  // a cancelled one that happens to sort first.
                  isNext={meeting.id === nextUpcomingId}
                />
              ))
            )}
          </div>
        )}
      </div>

      {/* Past panel */}
      <div
        role="tabpanel"
        id="panel-meetings-past"
        aria-labelledby="tab-meetings-past"
        hidden={tab !== 'past'}
      >
        {tab === 'past' && (
          <div className="space-y-3">
            {past.length === 0 ? (
              <p style={{ color: 'var(--muted)' }}>No past meetings yet.</p>
            ) : (
              past.map(meeting => (
                <MeetingPreview key={meeting.id} meeting={meeting} today={today} />
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default function MeetingsPageView(props: MeetingsPageViewProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <h1 className="text-3xl font-bold" style={{ color: 'var(--accent)' }}>Meetings</h1>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>Loading…</p>
        </div>
      }
    >
      <MeetingsPageContent {...props} />
    </Suspense>
  )
}
