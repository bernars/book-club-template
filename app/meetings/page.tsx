import {
  ensureFutureMeetings,
  getPastMeetingsServer,
  getFutureMeetingsServer,
  getCancelledUpcomingMeetingsServer,
} from '@/lib/data-server'
import MeetingsPageView from '@/components/MeetingsPageView'

export default async function MeetingsPage() {
  // Generating future slots is best-effort: if it fails, the page still renders
  // the meetings that already exist. Logged rather than surfaced, since a member
  // can't act on it and the reads below are what the page actually needs.
  const { error: ensureError } = await ensureFutureMeetings()
  if (ensureError) {
    console.error('Could not generate future meetings:', ensureError)
  }

  const [past, upcoming, cancelled] = await Promise.all([
    getPastMeetingsServer(),
    getFutureMeetingsServer(),
    getCancelledUpcomingMeetingsServer(),
  ])

  // Cancelled meetings sit in the upcoming list at their date, flagged, until
  // the date passes. Upcoming (real) meetings sort ahead of a cancelled one on
  // the same day.
  const upcomingWithCancelled = [...upcoming, ...cancelled].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date)
    return a.status === 'cancelled' ? 1 : -1
  })

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <MeetingsPageView upcoming={upcomingWithCancelled} past={past} />
    </div>
  )
}
