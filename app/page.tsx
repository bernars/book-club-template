import { getFutureMeetingsServer, getActiveVoteRoundServer, getClubToday } from '@/lib/data-server'
import VoteRoundBanner from '@/components/VoteRoundBanner'
import MeetingPreview from '@/components/MeetingPreview'
import Link from 'next/link'
import { Search } from 'lucide-react'

export default async function HomePage() {
  const [meetings, activeVoteRound, today] = await Promise.all([
    getFutureMeetingsServer(1),
    getActiveVoteRoundServer(),
    getClubToday(),
  ])
  const meeting = meetings[0] ?? null

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-8">
      {activeVoteRound && <VoteRoundBanner round={activeVoteRound} />}

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--accent)' }}>
            Next Meeting
          </h1>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Your book club at a glance
          </p>
        </div>
        <Link
          href="/books?focus=search"
          className="text-sm shrink-0 hover:underline"
          style={{ color: 'var(--accent)', minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          aria-label="Find a book"
        >
          <Search size={15} aria-hidden />
          Find a book…
        </Link>
      </div>

      {meeting ? (
        <MeetingPreview meeting={meeting} today={today} isNext />
      ) : (
        <div className="rounded-xl p-8 text-center" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}>
          <p className="text-lg" style={{ color: 'var(--muted)' }}>
            No upcoming meeting scheduled yet.
          </p>
          <Link
            href="/admin"
            className="inline-block mt-4 text-sm px-4 py-2 rounded-lg"
            style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
          >
            Schedule a meeting →
          </Link>
        </div>
      )}
    </div>
  )
}
