import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockUpsert, mockMaybySingle, mockSendEmail, chain } =
  vi.hoisted(() => {
    const mockMaybySingle = vi.fn().mockResolvedValue({ data: null })
    const mockUpsert = vi.fn().mockResolvedValue({ error: null })
    const mockSendEmail = vi.fn().mockResolvedValue({ error: null })

    // Chainable Supabase mock.
    // All query-builder methods return the chain itself.
    // Terminal methods (maybeSingle, single, insert) return Promises.
    // Awaiting a chain directly (delete/update flows) resolves to the chain,
    // so destructuring { error } from it yields undefined — no error.
    const chain: Record<string, unknown> = {}
    chain.select = vi.fn().mockReturnValue(chain)
    chain.eq = vi.fn().mockReturnValue(chain)
    chain.neq = vi.fn().mockReturnValue(chain)
    chain.lt = vi.fn().mockReturnValue(chain)
    chain.gte = vi.fn().mockReturnValue(chain)
    chain.order = vi.fn().mockReturnValue(chain)
    chain.limit = vi.fn().mockReturnValue(chain)
    chain.not = vi.fn().mockReturnValue(chain)
    chain.in = vi.fn().mockReturnValue(chain)
    chain.update = vi.fn().mockReturnValue(chain)
    chain.delete = vi.fn().mockReturnValue(chain)
    chain.upsert = mockUpsert
    chain.insert = vi.fn().mockResolvedValue({ error: null })
    chain.single = vi.fn().mockResolvedValue({ data: null })
    chain.maybeSingle = mockMaybySingle

    const mockFrom = vi.fn().mockReturnValue(chain)
    return { mockFrom, mockUpsert, mockMaybySingle, mockSendEmail, chain }
  })

vi.mock('./supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('resend', () => ({
  // Must use a regular function (not arrow) so `new Resend()` works in the mock
  Resend: vi.fn().mockImplementation(function () {
    return { emails: { send: mockSendEmail } }
  }),
}))

import { logReminderSent, advanceVoteRoundToVoting, sendVoteEmailDirect, resolveFinishedDate, getActiveVoteRoundServer, getBookByIdServer, getMeetingsForBookServer, updateVoteRoundCloseDate, getPastMeetingsServer, getFutureMeetingsServer } from './data-server'
import { clubToday } from './club-date'

beforeEach(() => {
  vi.clearAllMocks()
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'club@example.test'
  // Re-apply implementations cleared by clearAllMocks
  mockUpsert.mockResolvedValue({ error: null })
  mockMaybySingle.mockResolvedValue({ data: null })
  mockSendEmail.mockResolvedValue({ error: null })
  ;(chain.select as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.eq as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.neq as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.not as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.in as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.update as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.delete as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.insert as ReturnType<typeof vi.fn>).mockResolvedValue({ error: null })
  ;(chain.single as ReturnType<typeof vi.fn>).mockResolvedValue({ data: null })
  ;(chain.lt as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.gte as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.order as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  ;(chain.limit as ReturnType<typeof vi.fn>).mockReturnValue(chain)
  mockFrom.mockReturnValue(chain)
})

// ── getActiveVoteRoundServer ──────────────────────────────────────────────────

describe('getActiveVoteRoundServer', () => {
  // A voting round whose deadline passed but the cron has not closed yet.
  const strandedRound = {
    id: 'round-1',
    status: 'voting',
    vote_closes_at: '2000-01-01T00:00:00Z',
    extended_closes_at: null,
  }

  it('includes nominations and target_meeting in the select', async () => {
    await getActiveVoteRoundServer()
    expect(mockFrom).toHaveBeenCalledWith('vote_rounds')
    expect(chain.select).toHaveBeenCalledWith(
      expect.stringContaining('nominations:vote_round_nominations')
    )
    expect(chain.select).toHaveBeenCalledWith(
      expect.stringContaining('target_meeting:meetings')
    )
  })

  it('hides a stranded (expired-deadline) round by default so pages do not badge it', async () => {
    mockMaybySingle.mockResolvedValue({ data: strandedRound })
    expect(await getActiveVoteRoundServer()).toBeNull()
  })

  it('returns the stranded round when includeStranded is set, so the cron can close it', async () => {
    mockMaybySingle.mockResolvedValue({ data: strandedRound })
    const round = await getActiveVoteRoundServer({ includeStranded: true })
    expect(round?.id).toBe('round-1')
  })
})

// ── getBookByIdServer ─────────────────────────────────────────────────────────

describe('getBookByIdServer', () => {
  it('joins the suggester and the book interests so the pool card can render them', async () => {
    await getBookByIdServer('book-1')
    expect(mockFrom).toHaveBeenCalledWith('books')
    expect(chain.select).toHaveBeenCalledWith(
      expect.stringContaining('suggested_by_member:members')
    )
    expect(chain.select).toHaveBeenCalledWith(
      expect.stringContaining('interests:book_interests')
    )
  })
})

// ── getPastMeetingsServer / getFutureMeetingsServer (#181) ────────────────────
//
// Past and upcoming are derived from the meeting's date, not status. Past means
// the date passed, the meeting isn't cancelled, and it has a book (an empty
// generated slot that ages out is not a meeting the club had). Upcoming means
// the date hasn't passed and it isn't cancelled.

describe('getPastMeetingsServer', () => {
  it('selects past-dated, non-cancelled meetings that have a book', async () => {
    await getPastMeetingsServer()
    expect(mockFrom).toHaveBeenCalledWith('meetings')
    expect(chain.lt).toHaveBeenCalledWith('date', expect.any(String))
    expect(chain.neq).toHaveBeenCalledWith('status', 'cancelled')
    expect(chain.not).toHaveBeenCalledWith('book_id', 'is', null)
    // Not gated on the completion flag anymore.
    expect(chain.eq).not.toHaveBeenCalledWith('status', 'completed')
  })
})

describe('getFutureMeetingsServer', () => {
  it('selects future-dated, non-cancelled meetings regardless of the completion flag', async () => {
    await getFutureMeetingsServer()
    expect(mockFrom).toHaveBeenCalledWith('meetings')
    expect(chain.gte).toHaveBeenCalledWith('date', expect.any(String))
    expect(chain.neq).toHaveBeenCalledWith('status', 'cancelled')
    expect(chain.eq).not.toHaveBeenCalledWith('status', 'upcoming')
  })
})

// ── getMeetingsForBookServer ──────────────────────────────────────────────────

describe('getMeetingsForBookServer', () => {
  it('joins the host and the meeting ratings so the club-read verdict can render', async () => {
    await getMeetingsForBookServer('book-1')
    expect(mockFrom).toHaveBeenCalledWith('meetings')
    expect(chain.select).toHaveBeenCalledWith(
      expect.stringContaining('host:members')
    )
    expect(chain.select).toHaveBeenCalledWith(
      expect.stringContaining('ratings:meeting_ratings')
    )
  })
})

// ── resolveFinishedDate ────────────────────────────────────────────────────────

describe('resolveFinishedDate', () => {
  it('returns the past meeting date when one exists for the book', async () => {
    mockMaybySingle.mockResolvedValueOnce({ data: null }) // club settings: none saved
    mockMaybySingle.mockResolvedValueOnce({ data: { date: '2023-11-04' } })
    const result = await resolveFinishedDate('book-1')
    expect(result).toBe('2023-11-04')
    expect(mockFrom).toHaveBeenCalledWith('meetings')
    expect(chain.eq).toHaveBeenCalledWith('book_id', 'book-1')
    expect(chain.lt).toHaveBeenCalled()   // filters to past dates only
  })

  it('returns today when the book has no past meeting', async () => {
    mockMaybySingle.mockResolvedValueOnce({ data: null }) // club settings: none saved
    mockMaybySingle.mockResolvedValueOnce({ data: null })
    const result = await resolveFinishedDate('book-no-meeting')
    const today = clubToday({ time_zone: null })
    expect(result).toBe(today)
  })
})

// ── logReminderSent ───────────────────────────────────────────────────────────

describe('logReminderSent', () => {
  it('upserts into email_reminders with correct fields and returns { error: null }', async () => {
    const result = await logReminderSent('meeting-1', 'two_weeks')
    expect(result).toEqual({ error: null })
    expect(mockFrom).toHaveBeenCalledWith('email_reminders')
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ meeting_id: 'meeting-1', reminder_type: 'two_weeks' }),
      { onConflict: 'meeting_id,reminder_type' }
    )
    const [payload] = mockUpsert.mock.calls[0] as [Record<string, unknown>]
    expect(payload).toHaveProperty('sent_at')
    expect(typeof payload.sent_at).toBe('string')
  })
})

// ── advanceVoteRoundToVoting ──────────────────────────────────────────────────

describe('advanceVoteRoundToVoting', () => {
  it('does nothing when the round is not in suggesting state', async () => {
    // maybeSingle returns { data: null } by default — round not found
    const result = await advanceVoteRoundToVoting('round-1')
    expect(result).toEqual({ ok: true })
    expect(chain.delete).not.toHaveBeenCalled()
  })

  it('excludes books on any non-cancelled meeting (upcoming or already read) from eligibility', async () => {
    // Round is in suggesting state so it proceeds to rebuild nominations
    mockMaybySingle.mockResolvedValue({ data: { status: 'suggesting' } })
    await advanceVoteRoundToVoting('round-1')
    // The meetings query must filter out completed (already-read) and upcoming
    // books, keeping only cancelled-meeting books eligible.
    expect(chain.neq).toHaveBeenCalledWith('status', 'cancelled')
    expect(chain.eq).not.toHaveBeenCalledWith('status', 'upcoming')
  })
})

// ── updateVoteRoundCloseDate ──────────────────────────────────────────────────

describe('updateVoteRoundCloseDate', () => {
  const future = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()
  const past = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

  it('rejects a date in the past without touching the database', async () => {
    const result = await updateVoteRoundCloseDate('round-1', past)
    expect(result).toEqual({ ok: false, error: 'Close date must be in the future' })
    expect(chain.update).not.toHaveBeenCalled()
  })

  it('rejects an unparseable date', async () => {
    const result = await updateVoteRoundCloseDate('round-1', 'not-a-date')
    expect(result).toEqual({ ok: false, error: 'Invalid date' })
    expect(chain.update).not.toHaveBeenCalled()
  })

  it('returns not found when the round does not exist', async () => {
    mockMaybySingle.mockResolvedValueOnce({ data: null })
    const result = await updateVoteRoundCloseDate('round-1', future)
    expect(result).toEqual({ ok: false, error: 'Round not found' })
  })

  it('refuses to edit a round that is not active', async () => {
    mockMaybySingle.mockResolvedValueOnce({ data: { status: 'complete' } })
    const result = await updateVoteRoundCloseDate('round-1', future)
    expect(result.ok).toBe(false)
    expect(chain.update).not.toHaveBeenCalled()
  })

  it('writes vote_closes_at for a voting round', async () => {
    mockMaybySingle.mockResolvedValueOnce({ data: { status: 'voting' } })
    const result = await updateVoteRoundCloseDate('round-1', future)
    expect(result).toEqual({ ok: true })
    expect(chain.update).toHaveBeenCalledWith({ vote_closes_at: future })
  })

  it('writes extended_closes_at for an extended round, leaving vote_closes_at alone', async () => {
    mockMaybySingle.mockResolvedValueOnce({ data: { status: 'extended' } })
    const result = await updateVoteRoundCloseDate('round-1', future)
    expect(result).toEqual({ ok: true })
    expect(chain.update).toHaveBeenCalledWith({ extended_closes_at: future })
  })
})

// ── sendVoteEmailDirect ───────────────────────────────────────────────────────

describe('sendVoteEmailDirect', () => {
  // Without this, creating the Resend client throws instead of reporting back.
  it("returns an error, and doesn't throw, when email isn't set up", async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    delete process.env.RESEND_API_KEY
    expect(await sendVoteEmailDirect('round-1', 'vote_opens')).toEqual({ ok: false, error: "Email isn't set up" })
  })

  it('returns skipped when the email type has already been sent', async () => {
    // hasVoteEmailBeenSent → data is truthy → already sent
    mockMaybySingle.mockResolvedValueOnce({ data: { id: 'email-1' } })
    const result = await sendVoteEmailDirect('round-1', 'vote_opens')
    expect(result).toEqual({ ok: true, skipped: true, reason: 'Already sent' })
    expect(mockSendEmail).not.toHaveBeenCalled()
  })

  it('returns error when the round does not exist', async () => {
    // hasVoteEmailBeenSent → not sent; round fetch → { data: null }
    mockMaybySingle.mockResolvedValueOnce({ data: null }) // hasVoteEmailBeenSent: not sent
    ;(chain.single as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ data: null }) // round fetch
    const result = await sendVoteEmailDirect('round-1', 'vote_opens')
    expect(result).toEqual({ ok: false, error: 'Round not found' })
    expect(mockSendEmail).not.toHaveBeenCalled()
  })
})
