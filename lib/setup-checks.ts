import { supabaseAdmin } from '@/lib/supabase-admin'
import { supabaseSecretKey } from '@/lib/supabase-keys'
import { getEmailConfig } from '@/lib/email-config'
import { isKeyKeptInVercel } from '@/lib/email-setup'
import { readUpdateSql } from '@/lib/database-updates'
import { bareDomain } from '@/lib/utils'
import { EXPECTED_COLUMNS, EXPECTED_MIGRATIONS, EXPECTED_TABLES } from '@/lib/expected-tables'

// ── Types ─────────────────────────────────────────────────────────────────────

export type DatabaseCheck =
  | { status: 'ok' }
  | { status: 'unreachable' }
  /**
   * Reached the database, but something is missing: database updates by number
   * (#199), tables, or columns as "table.column". `updateSql` is the missing
   * updates' text, or null when none are missing or it couldn't be read.
   */
  | {
      status: 'incomplete'
      missingUpdates: string[]
      missingTables: string[]
      missingColumns: string[]
      updateSql: string | null
    }

export type EmailCheck =
  | { status: 'ok'; domain: string }
  | { status: 'not_configured' }
  | { status: 'invalid_key'; keyInVercel: boolean }
  /** The key can't look up the domain, so the last test email is the evidence. */
  | { status: 'send_only'; testedAt: string | null }
  | { status: 'domain_missing'; domain: string }
  | { status: 'domain_unverified'; domain: string; state: string }
  | { status: 'error'; detail: string }

export type CronJobKey = 'reminders' | 'vote_cron'
export type CronStatus = 'ok' | 'stale' | 'never'
export type CronCheck = {
  job: CronJobKey
  lastRunAt: string | null
  status: CronStatus
  lastStatus: string | null
}

/** `unavailable` means the run records couldn't be read, so nothing is known. */
export type CronChecks = { status: 'ok'; jobs: CronCheck[] } | { status: 'unavailable' }

export type SetupCheckResult = {
  database: DatabaseCheck
  email: EmailCheck
  cron: CronChecks
}

// The scheduled jobs run daily. Warn once a job has been silent for two days —
// long enough that a normal quiet day never trips it, short enough that a truly
// stopped job surfaces fast.
export const CRON_STALE_AFTER_MS = 48 * 60 * 60 * 1000
const CRON_JOBS: CronJobKey[] = ['reminders', 'vote_cron']

// ── Heartbeat (written by the cron routes) ────────────────────────────────────

/**
 * Records that a scheduled job just ran. Called by each cron route right after
 * its authorization check passes, so "ran" means the scheduled invocation
 * reached the handler — whether or not it had anything to send.
 */
export async function recordCronRun(
  job: CronJobKey,
  status: 'ok' | 'error' = 'ok',
): Promise<{ error: string | null }> {
  const { error } = await supabaseAdmin
    .from('cron_runs')
    .upsert(
      { job, last_run_at: new Date().toISOString(), last_status: status },
      { onConflict: 'job' },
    )
  if (error) console.error(`Failed to record cron run for ${job}:`, error)
  return { error: error ? error.message : null }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function fetchWithTimeout(
  url: string,
  opts: RequestInit,
  ms = 6000,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { ...opts, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** Pure classifier so the staleness rule can be tested without a database. */
export function cronStatus(lastRunAt: string | null, now: Date = new Date()): CronStatus {
  if (!lastRunAt) return 'never'
  const age = now.getTime() - new Date(lastRunAt).getTime()
  return age > CRON_STALE_AFTER_MS ? 'stale' : 'ok'
}

// ── Checks ────────────────────────────────────────────────────────────────────

export async function checkDatabase(): Promise<DatabaseCheck> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = supabaseSecretKey()
  if (!url || !key) return { status: 'unreachable' }

  // Reachability first, separate from schema: a bare probe of the REST root
  // tells us the service answers, so a later table error means "missing", not
  // "the whole database is down".
  try {
    await fetchWithTimeout(`${url}/rest/v1/`, {
      method: 'HEAD',
      headers: { apikey: key },
    })
  } catch {
    return { status: 'unreachable' }
  }

  // Ask each table for its expected columns, reading no rows. This must be an
  // ordinary select: a head-only one (`{ head: true }`) comes back with no error
  // even for a table that doesn't exist, which let the live club run for two
  // months without cron_runs while this check passed (#252). Service role
  // bypasses RLS, so only a missing table or column makes these fail.
  const results = await Promise.all(EXPECTED_TABLES.map(table => probeTable(table)))
  if (results.some(r => r === 'unreachable')) return { status: 'unreachable' }

  const missingTables = EXPECTED_TABLES.filter((_t, i) => results[i] === 'missing_table')
  const missingColumns = results.flatMap(r => (Array.isArray(r) ? r : []))

  const missingUpdates = await findMissingUpdates(missingTables.includes('applied_migrations'))
  if (missingUpdates === 'unreachable') return { status: 'unreachable' }

  if (missingUpdates.length === 0 && missingTables.length === 0 && missingColumns.length === 0) return { status: 'ok' }
  const updateSql = missingUpdates.length > 0 ? await readUpdateSql(missingUpdates) : null
  return { status: 'incomplete', missingUpdates, missingTables, missingColumns, updateSql }
}

/**
 * The expected database updates this database hasn't recorded (#199). Each
 * migration in supabase/migrations/ records its own number when it runs. This
 * catches what a table or column probe can't, like a changed rule or policy:
 * the gap that let migration_021 go unrun for two months (#252).
 */
async function findMissingUpdates(recordTableMissing: boolean): Promise<string[] | 'unreachable'> {
  // The record table arrives with update 028, so without it none are recorded.
  if (recordTableMissing) return [...EXPECTED_MIGRATIONS]
  const { data, error } = await supabaseAdmin.from('applied_migrations').select('id')
  if (error) return 'unreachable'
  const applied = new Set((data ?? []).map((row: { id: string }) => row.id))
  return EXPECTED_MIGRATIONS.filter(id => !applied.has(id))
}

/** PostgREST's "table not found", and Postgres's own for the same. */
const MISSING_TABLE_CODES = new Set(['PGRST205', '42P01'])
/** Postgres's "column does not exist". */
const MISSING_COLUMN_CODE = '42703'

/**
 * Checks one table. Returns 'missing_table', 'unreachable' for any other
 * failure (it can't tell what's wrong, so it doesn't claim something is
 * missing), or the "table.column" names that are missing, empty when all are there.
 */
async function probeTable(table: (typeof EXPECTED_TABLES)[number]): Promise<'missing_table' | 'unreachable' | string[]> {
  const columns = EXPECTED_COLUMNS[table]
  const { error } = await supabaseAdmin.from(table).select(columns.join(',')).limit(0)
  if (!error) return []
  if (MISSING_TABLE_CODES.has(error.code)) return 'missing_table'
  if (error.code !== MISSING_COLUMN_CODE) return 'unreachable'

  // Postgres names only the first missing column, so ask about each one.
  const missing: string[] = []
  for (const column of columns) {
    const { error: colError } = await supabaseAdmin.from(table).select(column).limit(0)
    if (colError?.code === MISSING_COLUMN_CODE) missing.push(`${table}.${column}`)
    else if (colError) return 'unreachable'
  }
  return missing
}

export async function checkEmail(): Promise<EmailCheck> {
  const { apiKey: key, from } = await getEmailConfig()
  if (!key || !from) return { status: 'not_configured' }

  const domain = bareDomain(from)
  if (!domain) return { status: 'not_configured' }

  let res: Response
  try {
    res = await fetchWithTimeout('https://api.resend.com/domains', {
      headers: { Authorization: `Bearer ${key}` },
    })
  } catch {
    return { status: 'error', detail: 'It couldn’t reach Resend. Select Check again in a few minutes.' }
  }

  if (!res.ok) {
    let name = ''
    let message = ''
    try {
      const body = (await res.json()) as { name?: string; message?: string }
      name = body?.name ?? ''
      message = body?.message ?? ''
    } catch {
      /* no body */
    }
    // A send-only (restricted) key is valid — Resend just refuses to list domains
    // with it. Report that rather than mistaking it for a bad key. This 401 must
    // be checked before the generic invalid-key case, which also matches 401.
    if (name === 'restricted_api_key' || /restricted to only send/i.test(message)) {
      return checkLastTest()
    }
    if (res.status === 401 || res.status === 403 || /api key/i.test(message)) {
      return { status: 'invalid_key', keyInVercel: await isKeyKeptInVercel() }
    }
    return { status: 'error', detail: `Resend had a problem (error ${res.status}). Select Check again in a few minutes.` }
  }

  let body: unknown
  try {
    body = await res.json()
  } catch {
    return { status: 'error', detail: 'It couldn’t read Resend’s answer. Select Check again in a few minutes.' }
  }

  const domains = Array.isArray((body as { data?: unknown })?.data)
    ? ((body as { data: Array<{ name?: string; status?: string }> }).data)
    : []
  const match = domains.find(d => (d.name ?? '').toLowerCase() === domain)

  if (!match) return { status: 'domain_missing', domain }
  if (match.status !== 'verified') {
    return { status: 'domain_unverified', domain, state: match.status ?? 'unknown' }
  }
  return { status: 'ok', domain }
}

async function checkLastTest(): Promise<EmailCheck> {
  const { data, error } = await supabaseAdmin.from('email_settings').select('tested_at').maybeSingle()
  // Not "never tested": the app doesn't know.
  if (error) {
    console.error('Setup checks: could not read the last test email:', error)
    return { status: 'error', detail: 'It couldn’t find out when the last test email was sent.' }
  }
  return { status: 'send_only', testedAt: data?.tested_at ?? null }
}

export async function checkCron(now: Date = new Date()): Promise<CronChecks> {
  const { data, error } = await supabaseAdmin
    .from('cron_runs')
    .select('job, last_run_at, last_status')
    .in('job', CRON_JOBS)

  // A failed read used to look like "no run recorded yet" for both jobs (#252).
  if (error) {
    console.error('Setup checks: could not read cron_runs:', error)
    return { status: 'unavailable' }
  }

  const rows = (data ?? []) as Array<{ job: string; last_run_at: string; last_status: string }>

  const jobs = CRON_JOBS.map(job => {
    const row = rows.find(r => r.job === job)
    const lastRunAt = row?.last_run_at ?? null
    return {
      job,
      lastRunAt,
      status: cronStatus(lastRunAt, now),
      lastStatus: row?.last_status ?? null,
    }
  })
  return { status: 'ok', jobs }
}

export async function runSetupChecks(): Promise<SetupCheckResult> {
  const [database, email, cron] = await Promise.all([checkDatabase(), checkEmail(), checkCron()])
  return { database, email, cron }
}
