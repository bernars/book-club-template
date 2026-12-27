import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { getBookByIdServer, getMeetingsForBookServer, getActiveVoteRoundServer, getClubShelfEntriesForBook, getClubToday } from '@/lib/data-server'
import { computeClubStatuses, isPastMeeting, isUpcomingMeeting } from '@/lib/utils'
import BookPageView from '@/components/BookPageView'

export default async function BookPage({
  params,
}: {
  params: Promise<{ bookId: string }>
}) {
  const { bookId } = await params

  const [book, meetings, activeVoteRound, clubEntries, today] = await Promise.all([
    getBookByIdServer(bookId),
    getMeetingsForBookServer(bookId),
    getActiveVoteRoundServer(),
    getClubShelfEntriesForBook(bookId),
    getClubToday(),
  ])

  if (!book) notFound()

  const upcomingMeeting = meetings.find(m => isUpcomingMeeting(m, today)) ?? null
  const pastMeeting = meetings.find(m => isPastMeeting(m, today)) ?? null

  // Derive the club badge through the same function the Books page uses, so the
  // two surfaces agree by construction. It badges up-for-vote only for a round
  // in voting/extended — a suggesting-phase nomination falls through to the
  // suggestion-pool state instead of a premature "up for a vote" card (#94).
  const poolBookIds = book.suggested_by ? new Set([bookId]) : undefined
  const clubStatus = computeClubStatuses(meetings, activeVoteRound, poolBookIds, today)[bookId]
  const isUpForVote = clubStatus?.type === 'up-for-vote'
  const isInSuggestionPool = clubStatus?.type === 'in-pool'

  return (
    <main>
      <Suspense>
        <BookPageView
          book={book}
          upcomingMeeting={upcomingMeeting}
          pastMeeting={pastMeeting}
          isUpForVote={isUpForVote}
          activeVoteRoundId={activeVoteRound?.id ?? null}
          isInSuggestionPool={isInSuggestionPool}
          clubStatus={clubStatus}
          clubEntries={clubEntries}
        />
      </Suspense>
    </main>
  )
}
