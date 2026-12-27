'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { clubToday } from '@/lib/club-date'
import type { ClubSettings } from '@/lib/types'

/**
 * Club configuration (name, library links, and the meeting schedule) for client
 * components. The value is read once on the server in the root layout via
 * getClubSettings and passed in here, so client components get it with no fetch
 * of their own and no flash of the default. Server components read
 * getClubSettings directly instead of this context.
 *
 * The fallback below is only for a component rendered outside the provider (e.g.
 * in a test); in the running app the provider always supplies a real value. It's
 * defined here rather than imported from lib/utils so that a component test which
 * mocks lib/utils doesn't also have to stub this. Typed as ClubSettings, so a new
 * field is a compile error until it's added here too — it can't drift silently.
 */
const FALLBACK_SETTINGS: ClubSettings = {
  meeting_ordinal: 'first',
  meeting_weekday: 6,
  meeting_interval_months: 1,
  meeting_anchor_month: 0,
  runway_months: 12,
  time_zone: null,
  club_name: null,
  library_name: null,
  library_search_url: null,
  library_author_search_url: null,
  setup_completed_at: null,
}

const ClubSettingsContext = createContext<ClubSettings>(FALLBACK_SETTINGS)

export function ClubSettingsProvider({
  value,
  children,
}: {
  value: ClubSettings
  children: ReactNode
}) {
  return <ClubSettingsContext.Provider value={value}>{children}</ClubSettingsContext.Provider>
}

export function useClubSettings() {
  return useContext(ClubSettingsContext)
}

/** Today's date where the club is, as YYYY-MM-DD. */
export function useClubToday(): string {
  return clubToday(useClubSettings())
}
