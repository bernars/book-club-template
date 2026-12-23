'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useMember } from '@/lib/MemberContext'
import { useClubSettings } from '@/lib/ClubSettingsContext'

/**
 * Sends an admin to the setup wizard while first-run setup is unfinished (#216),
 * at most once per browser visit. Without the once-per-visit limit, "Save and
 * come back later" would land them on the home page and immediately bounce them
 * back into the wizard. Members never see it.
 */

const SHOWN_KEY = 'setup-wizard-shown'

// Backup for when sessionStorage is blocked (some private-browsing modes): if
// only storage were checked, a blocked write would redirect on every page and
// trap the organizer in the wizard. This lasts until a full page reload.
let shownInMemory = false

export function wasSetupShownThisVisit(): boolean {
  if (shownInMemory) return true
  try {
    return sessionStorage.getItem(SHOWN_KEY) === '1'
  } catch {
    return false
  }
}

export function markSetupShownThisVisit() {
  shownInMemory = true
  try {
    sessionStorage.setItem(SHOWN_KEY, '1')
  } catch {
    // Storage blocked; the in-memory flag still prevents repeat redirects.
  }
}

/**
 * Forget that the wizard was shown this visit, so the next page load sends the
 * admin back to it. Used when setup fails because their sign-in may have
 * expired: after signing in again, setup opens as the message promises.
 */
export function clearSetupShownThisVisit() {
  shownInMemory = false
  try {
    sessionStorage.removeItem(SHOWN_KEY)
  } catch {
    // Storage blocked; nothing persisted to clear.
  }
}

/** Test-only: forget the in-memory flag between tests. */
export function resetSetupShownForTests() {
  shownInMemory = false
}

/** `waitingForOrganizer`: nobody runs the club yet, so anyone who opens the app goes to setup (#106). */
export default function SetupRedirect({ waitingForOrganizer = false }: { waitingForOrganizer?: boolean }) {
  const { isAdmin, isLoadingAuth } = useMember()
  const { setup_completed_at } = useClubSettings()
  const pathname = usePathname()
  const router = useRouter()

  // Not once per visit: until the organizer signs in, there's nothing else to see.
  useEffect(() => {
    if (isLoadingAuth || isAdmin || !waitingForOrganizer) return
    if (pathname?.startsWith('/setup') || pathname?.startsWith('/auth')) return
    router.replace('/setup')
  }, [isLoadingAuth, isAdmin, waitingForOrganizer, pathname, router])

  useEffect(() => {
    if (isLoadingAuth || !isAdmin || setup_completed_at) return
    if (pathname?.startsWith('/setup')) return
    if (wasSetupShownThisVisit()) return
    markSetupShownThisVisit()
    router.replace('/setup')
  }, [isLoadingAuth, isAdmin, setup_completed_at, pathname, router])

  return null
}
