'use client'

import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'

// ── Types ──────────────────────────────────────────────────────────────────────

interface MemberIdentity {
  id: string
  name: string
}

interface MemberContextValue {
  memberId: string
  memberName: string
  // Drives admin-only UI (the nav link, the /admin view). NOT a security
  // boundary — every privileged action is re-checked server-side in the API
  // route, so a tampered isAdmin here grants nothing.
  isAdmin: boolean
  isLoadingAuth: boolean
  /**
   * Signed in, but the member lookup failed, so who they are is unknown (#229).
   * Distinct from signed out: signing in again needs the same database, so
   * screens explain the outage instead of offering a sign-in.
   */
  identityUnavailable: boolean
  setMember: (identity: MemberIdentity) => void
  clearMember: () => void
}

// ── Context ────────────────────────────────────────────────────────────────────

const MemberContext = createContext<MemberContextValue>({
  memberId: '',
  memberName: '',
  isAdmin: false,
  isLoadingAuth: true,
  identityUnavailable: false,
  setMember: () => {},
  clearMember: () => {},
})

// ── Provider ───────────────────────────────────────────────────────────────────

export function MemberProvider({ children }: { children: ReactNode }) {
  const [memberId, setMemberId] = useState('')
  const [memberName, setMemberName] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [isLoadingAuth, setIsLoadingAuth] = useState(true)
  const [identityUnavailable, setIdentityUnavailable] = useState(false)

  async function resolveIdentity(userId: string | undefined) {
    console.log('[MemberContext] resolveIdentity called with userId:', userId)
    if (!userId) {
      setMemberId('')
      setMemberName('')
      setIsAdmin(false)
      setIdentityUnavailable(false)
      return
    }
    const { data, error } = await supabase
      .from('members')
      .select('id, name, is_admin')
      .eq('auth_user_id', userId)
      // Deactivated members resolve to nobody, so a live session stops working
      // the moment they're removed rather than lasting until it expires.
      .eq('is_active', true)
      .maybeSingle()
    // A failed lookup isn't "nobody": the person is signed in, and the app just
    // can't tell who they are right now (#229). No row with no error is a
    // removed member, who really is signed out.
    setIdentityUnavailable(!!error)
    if (error) console.error('[MemberContext] member lookup failed:', error)
    if (data) {
      setMemberId(data.id)
      setMemberName(data.name)
      setIsAdmin(data.is_admin === true)
    } else {
      setMemberId('')
      setMemberName('')
      setIsAdmin(false)
    }
  }

  useEffect(() => {
    // onAuthStateChange fires INITIAL_SESSION on mount with the current session
    // (if any), so a separate getSession() call is not needed. Having both run
    // concurrently causes a Web Lock conflict on the auth token cookie, which
    // aborts the member lookup query.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        // Defer the database query to the next event loop tick.
        // onAuthStateChange holds the Web Lock on the auth token while invoking
        // this callback; making a Supabase query here (which also needs that
        // lock to attach the session token) causes a deadlock and AbortError.
        setTimeout(async () => {
          await resolveIdentity(session?.user?.id)
          setIsLoadingAuth(false)
        }, 0)
      }
    )

    return () => subscription.unsubscribe()
  }, [])

  // setMember is a no-op stub — identity is now derived from Supabase Auth.
  // Kept in context to avoid breaking any components that still reference it
  // before Phase 6 gating is complete.
  function setMember(_identity: MemberIdentity) {}

  async function clearMember() {
    await supabase.auth.signOut()
    setMemberId('')
    setMemberName('')
    setIsAdmin(false)
    setIdentityUnavailable(false)
  }

  return (
    <MemberContext.Provider value={{ memberId, memberName, isAdmin, isLoadingAuth, identityUnavailable, setMember, clearMember }}>
      {children}
    </MemberContext.Provider>
  )
}

// ── Hook ───────────────────────────────────────────────────────────────────────

export function useMember() {
  return useContext(MemberContext)
}
