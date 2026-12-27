import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireAdmin } from '@/lib/route-auth'
import { getClubToday } from '@/lib/data-server'

/**
 * GET /api/meetings?status=upcoming
 * Fetch meetings by status. Admin only.
 */
export async function GET(request: Request) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { searchParams } = new URL(request.url)
  const status = searchParams.get('status')
  const when = searchParams.get('when')
  const today = await getClubToday()

  let query = supabaseAdmin
    .from('meetings')
    // rsvps join so the admin panel can name the RSVP count on the delete
    // confirmation without a second fetch.
    .select('*, book:books(*), host:members!meetings_host_id_fkey(*), rsvps:meeting_rsvps(status)')
    .order('date', { ascending: true })

  if (when === 'past') {
    // Past is derived from the date, not a completion flag: date passed, not
    // cancelled, and has a book (an empty slot that ages out isn't a meeting the
    // club had). See #181 and lib/utils.isPastMeeting.
    query = query.lt('date', today).neq('status', 'cancelled').not('book_id', 'is', null)
  } else if (when === 'upcoming') {
    query = query.gte('date', today).neq('status', 'cancelled')
  } else if (status) {
    // Accept a comma list (e.g. "upcoming,cancelled") so the admin panel can
    // load active and cancelled meetings together.
    const statuses = status.split(',').map(s => s.trim()).filter(Boolean)
    query = statuses.length > 1 ? query.in('status', statuses) : query.eq('status', statuses[0])
  }

  const { data, error } = await query

  if (error) {
    console.error('Error fetching meetings:', error)
    return NextResponse.json({ error: 'Failed to fetch meetings' }, { status: 500 })
  }

  return NextResponse.json(data)
}

/**
 * POST /api/meetings
 * Create a new upcoming meeting. Admin only.
 * Body: { date, bookId, hostId }
 */
export async function POST(request: Request) {
  const denied = await requireAdmin()
  if (denied) return denied

  const body = await request.json()
  const { date, bookId, hostId } = body

  if (!date) {
    return NextResponse.json({ error: 'date is required' }, { status: 400 })
  }

  const { data: meeting, error } = await supabaseAdmin
    .from('meetings')
    .insert({
      date,
      book_id: bookId ?? null,
      host_id: hostId ?? null,
      status: 'upcoming',
    })
    .select('*, book:books(*), host:members!meetings_host_id_fkey(*)')
    .single()

  if (error) {
    console.error('Error creating meeting:', error)
    return NextResponse.json({ error: 'Failed to create meeting' }, { status: 500 })
  }

  return NextResponse.json(meeting)
}
