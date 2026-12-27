import { getSuggestionsServer, getFutureMeetingsServer, getActiveVoteRoundServer, getPastMeetingsServer, getMembersServer, getAllClubShelfEntries, getClubToday } from '@/lib/data-server'
import BooksPageView from '@/components/BooksPageView'
import { computeClubStatuses } from '@/lib/utils'

export default async function BooksPage() {
  const [pastMeetings, suggestions, futureMeetings, activeVoteRound, clubShelfEntries, members, today] = await Promise.all([
    getPastMeetingsServer(),
    getSuggestionsServer(),
    getFutureMeetingsServer(),
    getActiveVoteRoundServer(),
    getAllClubShelfEntries(),
    getMembersServer(),
    getClubToday(),
  ])
  const pastReads = pastMeetings.filter(m => m.book_id && m.book)

  // IDs of books already used: either read at a past meeting, or assigned to an upcoming one.
  // Both should be hidden from the suggestion pool.
  const readBookIds = [
    ...pastReads.map(m => m.book?.id),
    ...futureMeetings.map(m => m.book?.id),
  ].filter(Boolean) as string[]

  // Only pass meetings that have a book assigned — used for the "Book club reads" shelf search section
  const meetingBooks = [...futureMeetings, ...pastMeetings].filter(m => m.book_id && m.book)

  // Books actively in the suggestion pool (not archived, not meeting-assigned)
  const readBookIdSet = new Set(readBookIds)
  const poolBookIds = new Set(
    suggestions
      .filter(b => !b.archived && !readBookIdSet.has(b.id))
      .map(b => b.id)
  )

  const clubStatuses = computeClubStatuses(meetingBooks, activeVoteRound, poolBookIds, today)

  return (
    <BooksPageView
      pastReads={pastReads}
      suggestions={suggestions}
      readBookIds={readBookIds}
      activeVoteRound={activeVoteRound}
      meetingBooks={meetingBooks}
      clubStatuses={clubStatuses}
      clubShelfEntries={clubShelfEntries}
      members={members}
    />
  )
}
