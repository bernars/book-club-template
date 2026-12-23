import { getRequestMember } from '@/lib/member-auth'
import { supabaseAdmin } from '@/lib/supabase-admin'

/** `visible: false` means the notes were withheld, which isn't the same as there being none. */
export type HostNotes = { visible: boolean; notes: string | null }

const HIDDEN: HostNotes = { visible: false, notes: null }

/**
 * A meeting's food notes, for signed-in members only. Meeting pages are open to
 * anyone, and a host could put an address in this free text. The meeting reads
 * in lib/data-server.ts leave the notes out, so this is the only way a page
 * gets them. They're hidden from everyone else, and when the sign-in or the
 * notes can't be checked.
 */
export async function getHostNotesForVisitor(meetingId: string): Promise<HostNotes> {
  try {
    if (!(await getRequestMember())) return HIDDEN
  } catch (error) {
    console.error('Error checking who can see food notes:', error)
    return HIDDEN
  }

  const { data, error } = await supabaseAdmin.from('meetings').select('host_notes').eq('id', meetingId).maybeSingle()
  if (error) {
    console.error('Error fetching food notes:', error)
    return HIDDEN
  }
  return { visible: true, notes: data?.host_notes ?? null }
}
