import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireAdmin } from '@/lib/route-auth'
import { getClubSettings } from '@/lib/data-server'
import { isTimeZone } from '@/lib/club-date'
import { MEETING_ORDINALS, MEETING_INTERVALS } from '@/lib/utils'
import type { ClubSettings } from '@/lib/types'

/**
 * GET /api/admin/settings
 * The club's settings. Admin only.
 *
 * Reads through getClubSettings so a missing row returns the defaults rather
 * than null — the settings form should render populated on a fresh install.
 */
export async function GET() {
  const denied = await requireAdmin()
  if (denied) return denied
  return NextResponse.json(await getClubSettings())
}

/**
 * Validates one submitted settings payload.
 *
 * The database has check constraints on every one of these, but a constraint
 * violation surfaces as an opaque 500 with a Postgres message. Validating here
 * means a bad value gets a 400 naming the field, which is what the form needs
 * to say something useful.
 */
// What the general settings save may write. setup_completed_at is deliberately
// absent: this route upserts the whole object it validates, so including it
// would let every ordinary settings save wipe the setup-finished marker.
//
// time_zone is written only when it's sent, so a page left open since before the
// setting existed can't clear it.
type EditableSettings = Omit<ClubSettings, 'setup_completed_at' | 'time_zone'> &
  Partial<Pick<ClubSettings, 'time_zone'>>

function validate(body: unknown): { settings: EditableSettings } | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Invalid request body' }
  const b = body as Record<string, unknown>

  const ordinal = b.meeting_ordinal
  if (typeof ordinal !== 'string' || !MEETING_ORDINALS.includes(ordinal as never)) {
    return { error: `meeting_ordinal must be one of: ${MEETING_ORDINALS.join(', ')}` }
  }

  const weekday = b.meeting_weekday
  if (!Number.isInteger(weekday) || (weekday as number) < 0 || (weekday as number) > 6) {
    return { error: 'meeting_weekday must be an integer from 0 (Sunday) to 6 (Saturday)' }
  }

  const interval = b.meeting_interval_months
  if (!Number.isInteger(interval) || !MEETING_INTERVALS.includes(interval as never)) {
    // Divisors of 12 only, so the anchor month repeats cleanly each year.
    return { error: `meeting_interval_months must be one of: ${MEETING_INTERVALS.join(', ')}` }
  }

  const anchor = b.meeting_anchor_month
  if (!Number.isInteger(anchor) || (anchor as number) < 0 || (anchor as number) > 11) {
    return { error: 'meeting_anchor_month must be an integer from 0 (January) to 11 (December)' }
  }

  const runway = b.runway_months
  if (!Number.isInteger(runway) || (runway as number) < 1 || (runway as number) > 24) {
    return { error: 'runway_months must be an integer from 1 to 24' }
  }

  const timeZoneResult = optionalText(b.time_zone, 'time_zone')
  if ('error' in timeZoneResult) return timeZoneResult
  if (timeZoneResult.value && !isTimeZone(timeZoneResult.value)) {
    return { error: 'time_zone must be a time zone name like America/Los_Angeles' }
  }

  // Free-text club config. Optional and nullable: an empty or absent value
  // stores null, which the helpers read as "not configured".
  const clubNameResult = optionalText(b.club_name, 'club_name')
  if ('error' in clubNameResult) return clubNameResult
  const libraryNameResult = optionalText(b.library_name, 'library_name')
  if ('error' in libraryNameResult) return libraryNameResult
  const searchUrlResult = optionalUrlTemplate(b.library_search_url, 'library_search_url')
  if ('error' in searchUrlResult) return searchUrlResult
  const authorSearchUrlResult = optionalUrlTemplate(
    b.library_author_search_url,
    'library_author_search_url'
  )
  if ('error' in authorSearchUrlResult) return authorSearchUrlResult

  return {
    settings: {
      meeting_ordinal: ordinal as ClubSettings['meeting_ordinal'],
      meeting_weekday: weekday as number,
      meeting_interval_months: interval as number,
      meeting_anchor_month: anchor as number,
      runway_months: runway as number,
      ...(b.time_zone !== undefined && { time_zone: timeZoneResult.value }),
      club_name: clubNameResult.value,
      library_name: libraryNameResult.value,
      library_search_url: searchUrlResult.value,
      library_author_search_url: authorSearchUrlResult.value,
    },
  }
}

/**
 * An optional free-text field. Missing, null, or blank all become null; a real
 * value is trimmed. A non-string that isn't null is rejected so a malformed
 * payload gets a clear 400 rather than storing something odd.
 */
function optionalText(raw: unknown, field: string): { value: string | null } | { error: string } {
  if (raw === undefined || raw === null) return { value: null }
  if (typeof raw !== 'string') return { error: `${field} must be text` }
  const trimmed = raw.trim()
  return { value: trimmed === '' ? null : trimmed }
}

/**
 * An optional catalog search URL template. Same null handling as optionalText,
 * but a real value must be an http(s) URL carrying the {query} placeholder the
 * link builder substitutes, so a template that could never build a working link
 * is refused with a message naming the problem.
 */
function optionalUrlTemplate(
  raw: unknown,
  field: string
): { value: string | null } | { error: string } {
  const base = optionalText(raw, field)
  if ('error' in base || base.value === null) return base
  const value = base.value
  if (!/^https?:\/\//i.test(value)) {
    return { error: `${field} must start with http:// or https://` }
  }
  if (!value.includes('{query}')) {
    return { error: `${field} must include {query} where the search terms go` }
  }
  return { value }
}

/**
 * PUT /api/admin/settings
 * Replace the club's settings. Admin only.
 *
 * Upserts the single row rather than updating it, so a database that has never
 * had the row seeded still saves. id is always true — see migration_016.
 */
export async function PUT(request: Request) {
  const denied = await requireAdmin()
  if (denied) return denied

  const body = await request.json().catch(() => null)
  const result = validate(body)
  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('club_settings')
    .upsert(
      { id: true, ...result.settings, updated_at: new Date().toISOString() },
      { onConflict: 'id' }
    )
    .select('meeting_ordinal, meeting_weekday, meeting_interval_months, meeting_anchor_month, runway_months, time_zone, club_name, library_name, library_search_url, library_author_search_url, setup_completed_at')
    .single()

  if (error) {
    console.error('Error saving club settings:', error)
    return NextResponse.json({ error: 'Settings were not saved' }, { status: 500 })
  }

  return NextResponse.json(data)
}
