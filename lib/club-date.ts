import type { ClubSettings } from '@/lib/types'

/**
 * What day it is for the club (#306, #312, #313).
 *
 * The server runs in UTC and each visitor's device has its own time zone, so
 * neither one's date can decide whether a meeting is today or over. Everything
 * that asks "what's today?" goes through here: getClubToday() on the server
 * (lib/data-server.ts) and useClubToday() in client components
 * (lib/ClubSettingsContext.tsx).
 */

/** Used when a club has no time zone saved, which is only the case during setup. */
export const DEFAULT_TIME_ZONE = 'America/Los_Angeles'

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** Today's date where the club is, as YYYY-MM-DD. */
export function clubToday(settings: Pick<ClubSettings, 'time_zone'>, now: Date = new Date()): string {
  const saved = settings.time_zone
  // An older browser may not know a zone the organizer's browser offered.
  const timeZone = saved && isTimeZone(saved) ? saved : DEFAULT_TIME_ZONE
  // The en-CA locale writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}
