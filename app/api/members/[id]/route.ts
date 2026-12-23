import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { createSupabaseAdminClient } from '@/lib/supabase-server'
import { databaseUnavailable, requireAdmin } from '@/lib/route-auth'

/**
 * PATCH /api/members/[id]
 * Update a member. Admin only.
 * Body: { isActive?: boolean, name?: string, email?: string, isAdmin?: boolean }
 *
 * `isAdmin` grants or revokes elevated (club admin) access. The club must always
 * keep at least one active admin: demoting or deactivating the last one is
 * refused with 409 `last_admin`, so no one can lock everybody out. The UI guides
 * a sole admin to appoint a successor first; this is the server-side backstop.
 *
 * Deactivating is how someone leaves the club, since deleting the member row
 * isn't available — it's referenced by ratings, RSVPs, votes, hosting records
 * and suggestions, so a delete would either be refused or tear holes in the
 * club's history.
 *
 * Deactivation therefore means: revoke access, clear the future, preserve the
 * past. Their name still appears on meetings they hosted and books they rated;
 * it stops appearing on anything that hasn't happened yet.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: memberId } = await params
  const body = await request.json().catch(() => null)
  if (!body) {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const { data: member, error: memberError } = await supabaseAdmin
    .from('members')
    .select('id, auth_user_id, is_active, is_admin')
    .eq('id', memberId)
    .maybeSingle()

  // A failed read isn't a missing member (#245).
  if (memberError) {
    console.error('Read failed in members/[id]:', memberError)
    return databaseUnavailable('admin')
  }
  if (!member) {
    return NextResponse.json({ error: 'Member not found' }, { status: 404 })
  }

  // Guard the club against admin lockout: refuse to demote or deactivate the
  // last remaining active admin. Only applies when this member is currently an
  // active admin and the change would strip that.
  const demotingAdmin = body.isAdmin === false && member.is_admin
  const deactivatingAdmin = body.isActive === false && member.is_active && member.is_admin
  if (demotingAdmin || deactivatingAdmin) {
    const { count, error: countError } = await supabaseAdmin
      .from('members')
      .select('id', { count: 'exact', head: true })
      .eq('is_active', true)
      .eq('is_admin', true)
    // A failed count isn't "you're the last admin" (#245).
    if (countError) {
      console.error('Could not count admins:', countError)
      return databaseUnavailable('admin')
    }
    if ((count ?? 0) <= 1) {
      return NextResponse.json(
        {
          error: 'last_admin',
          message: 'At least one club admin is required. Make someone else an admin first.',
        },
        { status: 409 }
      )
    }
  }

  // "Finish removing": rerun the clean-up for someone already removed, after it
  // didn't complete the first time (#245). Their row isn't touched.
  if (body.finishRemoval === true) {
    if (member.is_active) {
      return NextResponse.json({ error: "They're still a member, so there's nothing to finish." }, { status: 409 })
    }
    return NextResponse.json({ ok: true, unfinished: !(await clearUpcoming(memberId)) })
  }

  const updates: Record<string, unknown> = {}
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return NextResponse.json({ error: 'name must be a non-empty string' }, { status: 400 })
    }
    updates.name = body.name.trim()
  }
  if (body.email !== undefined) {
    if (typeof body.email !== 'string' || !body.email.trim()) {
      return NextResponse.json({ error: 'email must be a non-empty string' }, { status: 400 })
    }
    updates.email = body.email.trim().toLowerCase()
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') {
      return NextResponse.json({ error: 'isActive must be a boolean' }, { status: 400 })
    }
    updates.is_active = body.isActive
    // Activating a member clears any pending-join state: approving a join
    // request, or reactivating a removed member, both make them a real member.
    if (body.isActive === true) updates.pending_approval = false
  }
  if (body.isAdmin !== undefined) {
    if (typeof body.isAdmin !== 'boolean') {
      return NextResponse.json({ error: 'isAdmin must be a boolean' }, { status: 400 })
    }
    updates.is_admin = body.isAdmin
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }

  const { error } = await supabaseAdmin.from('members').update(updates).eq('id', memberId)
  if (error) {
    console.error('Error updating member:', error)
    return NextResponse.json({ error: 'Failed to update member' }, { status: 500 })
  }

  const isDeactivating = body.isActive === false && member.is_active
  if (!isDeactivating) {
    return NextResponse.json({ ok: true })
  }

  // ── Clear the future ────────────────────────────────────────────────────────
  const cleared = await clearUpcoming(memberId)

  // ── Revoke access ───────────────────────────────────────────────────────────
  // Filtering is_active during identity resolution already makes their session
  // useless in the app. Deleting the auth user closes the remaining gap: RLS
  // policies say `to authenticated`, so their existing JWT could otherwise still
  // read data directly. members.auth_user_id is ON DELETE SET NULL, so the
  // member row and all their history survive this.
  if (member.auth_user_id) {
    try {
      const admin = createSupabaseAdminClient()
      const { error: authError } = await admin.auth.admin.deleteUser(member.auth_user_id as string)
      if (authError) console.error('Could not delete auth user for', memberId, ':', authError)
    } catch (e) {
      console.error('Could not delete auth user for', memberId, ':', e)
    }
  }

  // `unfinished` drives the panel's "Finish removing" notice. Revoking access
  // isn't part of it: a removed member is already treated as signed out.
  return NextResponse.json({ ok: true, deactivated: true, unfinished: !cleared })
}

/**
 * Takes a removed member off upcoming meetings: unassigns them as host and
 * drops their RSVPs. Returns false if any part didn't complete, so the admin
 * can be told and finish it later; safe to run again.
 */
async function clearUpcoming(memberId: string): Promise<boolean> {
  const { data: upcoming, error: upcomingError } = await supabaseAdmin
    .from('meetings')
    .select('id')
    .eq('status', 'upcoming')
  if (upcomingError) {
    console.error('Could not load upcoming meetings to clear for', memberId, ':', upcomingError)
    return false
  }

  const upcomingIds = (upcoming ?? []).map(m => m.id as string)
  if (upcomingIds.length === 0) return true

  // Someone who has left shouldn't still be hosting next month
  const { error: hostError } = await supabaseAdmin
    .from('meetings')
    .update({ host_id: null, host_notes: null })
    .eq('host_id', memberId)
    .in('id', upcomingIds)
  if (hostError) console.error('Could not unassign hosting for', memberId, ':', hostError)

  // ...nor still counted as attending it
  const { error: rsvpError } = await supabaseAdmin
    .from('meeting_rsvps')
    .delete()
    .eq('member_id', memberId)
    .in('meeting_id', upcomingIds)
  if (rsvpError) console.error('Could not clear RSVPs for', memberId, ':', rsvpError)

  return !hostError && !rsvpError
}

/**
 * DELETE /api/members/[id]
 * Decline a pending join request by removing its row. Admin only.
 *
 * Allowed only for members still awaiting approval (#214). A real member is
 * never hard-deleted: their row is referenced across the club's history (see
 * PATCH), so deactivation, not deletion, is how someone leaves. A pending
 * member has no history yet, so declining them can safely remove the row.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: memberId } = await params

  const { data: member, error: memberError } = await supabaseAdmin
    .from('members')
    .select('id, pending_approval')
    .eq('id', memberId)
    .maybeSingle()

  // A failed read isn't a missing member (#245).
  if (memberError) {
    console.error('Read failed in members/[id]:', memberError)
    return databaseUnavailable('admin')
  }
  if (!member) {
    return NextResponse.json({ error: 'Member not found' }, { status: 404 })
  }
  if (!member.pending_approval) {
    return NextResponse.json(
      { error: 'Only a pending join request can be removed. Deactivate a member instead.' },
      { status: 409 }
    )
  }

  const { error } = await supabaseAdmin.from('members').delete().eq('id', memberId)
  if (error) {
    console.error('Error declining pending member:', error)
    return NextResponse.json({ error: 'Failed to decline the request' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
