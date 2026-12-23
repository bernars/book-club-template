import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EXPECTED_MIGRATIONS } from './expected-tables'

// A controllable Supabase admin stub. `cronData` / `cronReadError` feed
// checkCron; `upsertSpy` captures recordCronRun's write; `missingTables` and
// `missingColumns` shape what checkDatabase's probes see.
let cronData: Array<{ job: string; last_run_at: string; last_status: string }> = []
let lastTest: { data: { tested_at: string | null } | null; error: { message: string } | null } = { data: null, error: null }
let cronReadError: { message: string } | null = null
let upsertResult: { error: { message: string } | null } = { error: null }
const upsertSpy = vi.fn((..._args: unknown[]) => Promise.resolve(upsertResult))
let missingTables = new Set<string>()
let missingColumns = new Set<string>() // "table.column"
let probeError: { code: string; message: string } | null = null
let appliedUpdates: string[] = [...EXPECTED_MIGRATIONS]

vi.mock('@/lib/supabase-admin', () => {
  function from(table: string) {
    return {
      upsert: (...args: unknown[]) => upsertSpy(...args),
      select: (cols: string, opts?: { head?: boolean }) => {
        // What supabase-js really returns, measured against a test project
        // (#252): a head-only select reports no error even for a table that
        // doesn't exist, while an ordinary select fails with PGRST205 (missing
        // table) or 42703 (missing column).
        const probe = () => {
          if (opts?.head) return { data: null, error: null }
          if (probeError) return { data: null, error: probeError }
          if (missingTables.has(table)) return { data: null, error: { code: 'PGRST205', message: 'not found' } }
          const asked = cols.split(',').map(c => c.trim())
          const gone = asked.find(c => missingColumns.has(`${table}.${c}`))
          if (gone) return { data: null, error: { code: '42703', message: `column ${table}.${gone} does not exist` } }
          if (table === 'applied_migrations') return { data: appliedUpdates.map(id => ({ id })), error: null }
          return { data: [], error: null }
        }
        return {
          maybeSingle: () => Promise.resolve(lastTest),
          in: () => Promise.resolve(cronReadError ? { data: null, error: cronReadError } : { data: cronData, error: null }),
          limit: () => Promise.resolve(probe()),
          then: (resolve: (v: unknown) => unknown) => Promise.resolve(probe()).then(resolve),
        }
      },
    }
  }
  return { supabaseAdmin: { from } }
})

import { cronStatus, checkDatabase, checkEmail, checkCron, recordCronRun, CRON_STALE_AFTER_MS } from './setup-checks'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  cronData = []
  cronReadError = null
  upsertResult = { error: null }
  upsertSpy.mockClear()
  missingTables = new Set()
  missingColumns = new Set()
  probeError = null
  appliedUpdates = [...EXPECTED_MIGRATIONS]
})

describe('checkDatabase', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.example'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key'
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true } as Response)))
  })
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
  })

  it('passes when every table and column is there', async () => {
    expect(await checkDatabase()).toEqual({ status: 'ok' })
  })

  // The live club ran without cron_runs for two months while this check said
  // every table was there (#252).
  it('reports a missing table, which a head-only probe never sees', async () => {
    missingTables = new Set(['cron_runs'])
    expect(await checkDatabase()).toEqual({ status: 'incomplete', missingUpdates: [], missingTables: ['cron_runs'], missingColumns: [], updateSql: null })
  })

  it('reports a missing column by table and column name', async () => {
    missingColumns = new Set(['club_settings.join_request_emailed_at', 'members.pending_approval'])
    expect(await checkDatabase()).toEqual({
      status: 'incomplete',
      missingUpdates: [],
      missingTables: [],
      missingColumns: ['club_settings.join_request_emailed_at', 'members.pending_approval'],
      updateSql: null,
    })
  })

  // A rule or policy change, like migration_021's, leaves no table or column
  // behind to probe. Its recorded number is the only trace (#199).
  it('names an update the database has not recorded', async () => {
    appliedUpdates = []
    expect(await checkDatabase()).toEqual({ status: 'incomplete', missingUpdates: [...EXPECTED_MIGRATIONS], missingTables: [], missingColumns: [], updateSql: expect.stringContaining("VALUES ('031')") })
  })

  it('counts every update as missing when the record table itself is missing', async () => {
    missingTables = new Set(['applied_migrations'])
    expect(await checkDatabase()).toEqual({
      status: 'incomplete',
      missingUpdates: [...EXPECTED_MIGRATIONS],
      missingTables: ['applied_migrations'],
      missingColumns: [],
      updateSql: expect.stringContaining("VALUES ('028')"),
    })
  })

  it("calls any other probe failure unreachable, not missing, since it can't tell", async () => {
    probeError = { code: 'PGRST301', message: 'timeout' }
    expect(await checkDatabase()).toEqual({ status: 'unreachable' })
  })
})

describe('cronStatus', () => {
  const now = new Date('2026-08-25T12:00:00Z')

  it('reports "never" when the job has no recorded run', () => {
    expect(cronStatus(null, now)).toBe('never')
  })

  it('reports "ok" for a run inside the two-day window', () => {
    const recent = new Date(now.getTime() - 6 * 60 * 60 * 1000).toISOString()
    expect(cronStatus(recent, now)).toBe('ok')
  })

  it('reports "stale" once the job has been silent past two days', () => {
    const old = new Date(now.getTime() - CRON_STALE_AFTER_MS - 1000).toISOString()
    expect(cronStatus(old, now)).toBe('stale')
  })
})

describe('recordCronRun', () => {
  it('upserts the heartbeat keyed on job and returns no error on success', async () => {
    const result = await recordCronRun('reminders')
    expect(upsertSpy).toHaveBeenCalledTimes(1)
    const [row, opts] = upsertSpy.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>]
    expect(row.job).toBe('reminders')
    expect(row.last_status).toBe('ok')
    expect(typeof row.last_run_at).toBe('string')
    expect(opts).toEqual({ onConflict: 'job' })
    expect(result.error).toBeNull()
  })

  it('surfaces a write failure to the caller', async () => {
    upsertResult = { error: { message: 'boom' } }
    const result = await recordCronRun('vote_cron', 'error')
    expect(result.error).toBe('boom')
  })
})

describe('checkCron', () => {
  it('maps both jobs, defaulting a job with no row to "never"', async () => {
    const now = new Date('2026-08-25T12:00:00Z')
    cronData = [
      { job: 'reminders', last_run_at: new Date(now.getTime() - 3600e3).toISOString(), last_status: 'ok' },
      // vote_cron intentionally absent
    ]
    const result = await checkCron(now)
    if (result.status !== 'ok') throw new Error('expected the run records to be read')
    expect(result.jobs.map(c => c.job)).toEqual(['reminders', 'vote_cron'])
    expect(result.jobs.find(c => c.job === 'reminders')?.status).toBe('ok')
    expect(result.jobs.find(c => c.job === 'vote_cron')?.status).toBe('never')
  })

  it('carries a run that recorded errors through as its last status', async () => {
    const now = new Date('2026-08-25T12:00:00Z')
    cronData = [{ job: 'reminders', last_run_at: new Date(now.getTime() - 3600e3).toISOString(), last_status: 'error' }]
    const result = await checkCron(now)
    if (result.status !== 'ok') throw new Error('expected the run records to be read')
    expect(result.jobs.find(c => c.job === 'reminders')).toMatchObject({ status: 'ok', lastStatus: 'error' })
  })

  // A failed read used to come back as "no run recorded yet" for both jobs (#252).
  it('reports the records as unavailable when they cannot be read', async () => {
    cronReadError = { message: 'relation "cron_runs" does not exist' }
    expect(await checkCron()).toEqual({ status: 'unavailable' })
  })
})

describe('checkEmail', () => {
  beforeEach(() => {
    process.env.RESEND_API_KEY = 're_test'
    process.env.RESEND_FROM_EMAIL = 'club@books.example'
  })
  afterEach(() => {
    delete process.env.RESEND_API_KEY
    delete process.env.RESEND_FROM_EMAIL
  })

  const stubFetch = (res: Partial<Response> & { json?: () => Promise<unknown> }) =>
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(res as Response)))

  it('is not_configured when the key or from-address is missing', async () => {
    delete process.env.RESEND_API_KEY
    expect((await checkEmail()).status).toBe('not_configured')
  })

  it('flags an invalid key from a 401', async () => {
    stubFetch({ ok: false, status: 401, json: () => Promise.resolve({ message: 'nope' }) })
    expect((await checkEmail()).status).toBe('invalid_key')
  })

  it('flags an invalid key from a 400 whose body blames the API key', async () => {
    stubFetch({ ok: false, status: 400, json: () => Promise.resolve({ message: 'API key is invalid' }) })
    expect((await checkEmail()).status).toBe('invalid_key')
  })

  it('goes by the last test email for a send-only key, which is valid despite the 401', async () => {
    stubFetch({
      ok: false,
      status: 401,
      json: () =>
        Promise.resolve({
          name: 'restricted_api_key',
          message: 'This API key is restricted to only send emails.',
        }),
    })
    lastTest = { data: null, error: null }
    expect(await checkEmail()).toEqual({ status: 'send_only', testedAt: null })
    lastTest = { data: { tested_at: '2026-12-21T18:00:00Z' }, error: null }
    expect(await checkEmail()).toEqual({ status: 'send_only', testedAt: '2026-12-21T18:00:00Z' })
    // A failed read isn't "never tested".
    vi.spyOn(console, 'error').mockImplementation(() => {})
    lastTest = { data: null, error: { message: 'down' } }
    expect((await checkEmail()).status).toBe('error')
  })

  it('flags a from-domain that is not in the account', async () => {
    stubFetch({ ok: true, status: 200, json: () => Promise.resolve({ data: [{ name: 'other.example', status: 'verified' }] }) })
    const result = await checkEmail()
    expect(result.status).toBe('domain_missing')
  })

  it('flags a from-domain that exists but is not verified', async () => {
    stubFetch({ ok: true, status: 200, json: () => Promise.resolve({ data: [{ name: 'books.example', status: 'pending' }] }) })
    const result = await checkEmail()
    expect(result).toMatchObject({ status: 'domain_unverified', domain: 'books.example', state: 'pending' })
  })

  it('passes when the from-domain is verified', async () => {
    stubFetch({ ok: true, status: 200, json: () => Promise.resolve({ data: [{ name: 'books.example', status: 'verified' }] }) })
    expect(await checkEmail()).toEqual({ status: 'ok', domain: 'books.example' })
  })
})
