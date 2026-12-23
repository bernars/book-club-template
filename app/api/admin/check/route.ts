import { NextResponse } from 'next/server'
import { isAdminMember } from '@/lib/admin-auth'
import { MemberLookupError } from '@/lib/member-lookup-error'

/**
 * Reports whether the caller is an admin, for client components that show
 * admin-only affordances (the admin panel, host/meeting controls, discussion
 * question moderation). This is UI only — every privileged action is re-checked
 * server-side in its own API route.
 *
 * When the member lookup can't reach Supabase, answers 503 with isAdmin false,
 * so callers that only read the body still hide admin affordances (#222).
 */
export async function GET() {
  try {
    return NextResponse.json({ isAdmin: await isAdminMember() })
  } catch (error) {
    if (error instanceof MemberLookupError) {
      return NextResponse.json({ isAdmin: false, error: 'Database unavailable' }, { status: 503 })
    }
    throw error
  }
}
