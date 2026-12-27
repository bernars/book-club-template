import { notFound, redirect } from 'next/navigation'
import { getMemberProfileServer, getFutureMeetingsServer, getPastMeetingsServer, getActiveVoteRoundServer, getVisibleShelfForMember, getClubToday } from '@/lib/data-server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { computeClubStatuses } from '@/lib/utils'
import MemberShelfView from '@/components/MemberShelfView'

export default async function MemberProfilePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/')

  const [profile, shelf, futureMeetings, pastMeetings, activeVoteRound, today] = await Promise.all([
    getMemberProfileServer(id),
    getVisibleShelfForMember(id),
    getFutureMeetingsServer(),
    getPastMeetingsServer(),
    getActiveVoteRoundServer(),
    getClubToday(),
  ])

  if (!profile) notFound()

  const meetingBooks = [...futureMeetings, ...pastMeetings].filter(m => m.book_id && m.book)
  const clubStatuses = computeClubStatuses(meetingBooks, activeVoteRound, undefined, today)

  return (
    <main className="max-w-lg mx-auto px-4 py-8">
      <MemberShelfView
        member={profile.member}
        shelf={shelf}
        clubStatuses={clubStatuses}
        hosted={profile.hosted}
        suggested={profile.suggested}
      />
    </main>
  )
}
