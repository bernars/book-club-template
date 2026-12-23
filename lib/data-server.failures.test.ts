import { describe, it, expect, vi, beforeEach } from 'vitest'

// When a read fails, Supabase returns { data: null, error }. Code that reads
// only `data` treats the failure as an empty answer and carries on: closing a
// vote round with no ballots, opening voting with no books, emailing the club
// twice, or reporting an email as sent when nobody got it. Each of these
// functions must stop instead, write nothing, and report the failure.

const db = vi.hoisted(() => {
  type Result = { data?: unknown; error?: unknown; count?: number }
  const writes: { table: string; op: string; payload?: unknown }[] = []
  let results: Record<string, Result | Result[]> = {}
  const next = (key: string): Result => {
    const r = results[key]
    if (Array.isArray(r)) return r.shift() ?? { data: null, error: null }
    return r ?? { data: null, error: null }
  }
  function from(table: string) {
    let op = 'select'
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq', 'in', 'is', 'not', 'gte', 'lte', 'lt', 'order', 'limit', 'ilike']) {
      chain[m] = () => chain
    }
    for (const w of ['insert', 'update', 'delete', 'upsert']) {
      chain[w] = (payload?: unknown) => {
        op = w
        writes.push({ table, op: w, payload })
        return chain
      }
    }
    const finish = () => Promise.resolve(next(`${table}.${op}`))
    chain.single = finish
    chain.maybeSingle = finish
    chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => finish().then(resolve, reject)
    return chain
  }
  return {
    writes,
    from,
    set: (r: Record<string, Result | Result[]>) => { results = r },
  }
})

const sent = vi.hoisted(() => vi.fn(async () => ({ error: null })))

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: db.from } }))
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: sent }
    batch = { send: sent }
  },
}))

import {
  closeVoteRound,
  advanceVoteRoundToVoting,
  createVoteRound,
  extendVoteRound,
  sendVoteEmailDirect,
  sendMeetingCancelledEmail,
  sendMeetingDateChangedEmail,
} from './data-server'

const FAILED = { data: null, error: { message: 'database unreachable' } }
const ok = (data: unknown) => ({ data, error: null })

const nomination = (book_id: string, interest: number) => ({ round_id: 'round-1', book_id, interest_count_snapshot: interest })
const vote = (member_id: string) => ({ round_id: 'round-1', member_id, rank_1_book_id: 'book-a', rank_2_book_id: null, rank_3_book_id: null })

beforeEach(() => {
  db.writes.length = 0
  db.set({})
  sent.mockClear()
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'club@example.com'
})

describe('closeVoteRound', () => {
  const healthy = {
    'vote_round_nominations.select': ok([nomination('book-a', 1), nomination('book-b', 9)]),
    'ranked_votes.select': ok([vote('m1'), vote('m2'), vote('m3'), vote('m4')]),
    'vote_rounds.select': ok({ target_meeting_id: 'meeting-1' }),
    'members.select': { count: 4, error: null },
    'meetings.update': ok(null),
    'vote_rounds.update': ok(null),
  }

  it('closes with the ranked winner and assigns it to the meeting', async () => {
    db.set(healthy)
    expect(await closeVoteRound('round-1')).toBe('book-a')
    expect(db.writes.map(w => `${w.table}.${w.op}`)).toEqual(['meetings.update', 'vote_rounds.update'])
  })

  // Book A leads the votes and book B leads on interest, so the winner shows
  // which rule decided it.
  it.each([
    [4, 3, 'book-a', 'complete'],
    [4, 2, 'book-b', 'fallback'],
    [9, 4, 'book-b', 'fallback'],
    [9, 5, 'book-a', 'complete'],
  ])('in a club of %i with %i votes, picks %s (%s)', async (members, votes, winner, status) => {
    db.set({
      ...healthy,
      'members.select': { count: members, error: null },
      'ranked_votes.select': ok(Array.from({ length: votes }, (_, i) => vote(`m${i}`))),
    })
    expect(await closeVoteRound('round-1')).toBe(winner)
    expect(db.writes.at(-1)?.payload).toMatchObject({ status, winner_book_id: winner })
  })

  // A failed votes read used to look like zero votes, so the round closed on
  // "most interest" and every ballot was discarded.
  it.each([
    ['votes', 'ranked_votes.select'],
    ['nominations', 'vote_round_nominations.select'],
    ['round', 'vote_rounds.select'],
    ['members', 'members.select'],
  ])("doesn't close when the %s read fails", async (_name, key) => {
    db.set({ ...healthy, [key]: FAILED })
    expect(await closeVoteRound('round-1')).toBeNull()
    expect(db.writes).toEqual([])
  })

  it("doesn't close the round when assigning the book fails, so a retry can finish", async () => {
    db.set({ ...healthy, 'meetings.update': FAILED })
    expect(await closeVoteRound('round-1')).toBeNull()
    expect(db.writes.map(w => `${w.table}.${w.op}`)).toEqual(['meetings.update'])
  })
})

describe('advanceVoteRoundToVoting', () => {
  const healthy = {
    'vote_rounds.select': ok({ status: 'suggesting' }),
    'meetings.select': ok([]),
    'books.select': ok([{ id: 'book-a', interests: [{ id: 'i1' }] }]),
    'vote_round_nominations.delete': ok(null),
    'vote_round_nominations.insert': ok(null),
    'vote_rounds.update': ok(null),
  }

  it('refreshes nominations and opens voting', async () => {
    db.set(healthy)
    expect(await advanceVoteRoundToVoting('round-1')).toEqual({ ok: true })
    expect(db.writes.map(w => `${w.table}.${w.op}`)).toEqual([
      'vote_round_nominations.delete',
      'vote_round_nominations.insert',
      'vote_rounds.update',
    ])
  })

  // The nominations used to be deleted before the books were read, so a failed
  // read opened voting with an empty ballot.
  it.each([
    ['round', 'vote_rounds.select'],
    ['meetings', 'meetings.select'],
    ['books', 'books.select'],
  ])("changes nothing when the %s read fails", async (_name, key) => {
    db.set({ ...healthy, [key]: FAILED })
    const result = await advanceVoteRoundToVoting('round-1')
    expect(result.ok).toBe(false)
    expect(db.writes).toEqual([])
  })

  it("doesn't open voting when clearing the old nominations fails", async () => {
    db.set({ ...healthy, 'vote_round_nominations.delete': FAILED })
    expect((await advanceVoteRoundToVoting('round-1')).ok).toBe(false)
    expect(db.writes.map(w => `${w.table}.${w.op}`)).toEqual(['vote_round_nominations.delete'])
  })
})

describe('createVoteRound', () => {
  const args = { targetMeetingId: 'meeting-1', voteOpensAt: '2099-01-01', voteClosesAt: '2099-01-08' }

  it.each([
    ['meetings', 'meetings.select'],
    ['books', 'books.select'],
  ])("creates no round when the %s read fails", async (_name, key) => {
    db.set({
      'meetings.select': ok([]),
      'books.select': ok([{ id: 'book-a', interests: [] }]),
      'vote_rounds.insert': ok({ id: 'round-1' }),
      [key]: FAILED,
    })
    expect(await createVoteRound(args)).toBeNull()
    expect(db.writes).toEqual([])
  })
})

describe('createVoteRound — saving nominations', () => {
  // The insert error used to be logged only, returning a round with nothing
  // to vote on as a success.
  it('removes the new round and reports failure when the nominations fail to save', async () => {
    db.set({
      'meetings.select': ok([]),
      'books.select': ok([{ id: 'book-a', interests: [] }]),
      'vote_rounds.insert': ok({ id: 'round-1' }),
      'vote_round_nominations.insert': FAILED,
      'vote_rounds.delete': ok(null),
    })
    expect(await createVoteRound({ targetMeetingId: null, voteOpensAt: '2099-01-01', voteClosesAt: '2099-01-08' })).toBeNull()
    expect(db.writes.map(w => `${w.table}.${w.op}`)).toEqual(['vote_rounds.insert', 'vote_round_nominations.insert', 'vote_rounds.delete'])
  })
})

describe('extendVoteRound', () => {
  // Used to report success without extending, so the cron moved on.
  it('reports a failure when the round lookup fails', async () => {
    db.set({ 'vote_rounds.select': FAILED })
    expect((await extendVoteRound('round-1')).error).not.toBeNull()
    expect(db.writes).toEqual([])
  })
})

describe('sendVoteEmailDirect', () => {
  const healthy = {
    'vote_emails.select': ok(null),
    'vote_rounds.select': ok({ id: 'round-1', status: 'suggesting', suggestion_closes_at: '2099-01-01', vote_opens_at: '2099-01-02', vote_closes_at: '2099-01-09' }),
    'members.select': ok([{ id: 'm1', name: 'Dev', email: 'dev@example.com' }]),
    'vote_emails.insert': ok(null),
  }

  it('sends to the club when everything loads', async () => {
    db.set(healthy)
    const result = await sendVoteEmailDirect('round-1', 'suggestion_opens')
    expect(result).toMatchObject({ ok: true, sent: true })
    expect(sent).toHaveBeenCalled()
  })

  // A failed "already sent?" check used to read as "not sent", emailing the
  // whole club again.
  it("sends nothing when it can't check whether the email already went out", async () => {
    db.set({ ...healthy, 'vote_emails.select': FAILED })
    const result = await sendVoteEmailDirect('round-1', 'suggestion_opens')
    expect(result.ok).toBe(false)
    expect(sent).not.toHaveBeenCalled()
  })

  it('reports a failure, not success, when the member list fails to load', async () => {
    db.set({ ...healthy, 'members.select': FAILED })
    const result = await sendVoteEmailDirect('round-1', 'suggestion_opens')
    expect(result.ok).toBe(false)
    expect(sent).not.toHaveBeenCalled()
  })
})

describe('meeting emails', () => {
  it.each([
    ['sendMeetingCancelledEmail', () => sendMeetingCancelledEmail('meeting-1')],
    ['sendMeetingDateChangedEmail', () => sendMeetingDateChangedEmail('meeting-1', '2098-12-01')],
  ])('%s emails the club when everything loads', async (_name, send) => {
    db.set({ 'meetings.select': ok({ date: '2099-01-01', start_time: null, book: null }), 'members.select': ok([{ email: 'dev@example.com' }]) })
    expect((await send()).ok).toBe(true)
    expect(sent).toHaveBeenCalled()
  })

  // Used to return ok with no recipients, so the admin was told the club had
  // been emailed when nobody had.
  it.each([
    ['sendMeetingCancelledEmail', () => sendMeetingCancelledEmail('meeting-1')],
    ['sendMeetingDateChangedEmail', () => sendMeetingDateChangedEmail('meeting-1', '2098-12-01')],
  ])('%s reports a failure when the member list fails to load', async (_name, send) => {
    db.set({ 'meetings.select': ok({ date: '2099-01-01', start_time: null, book: null }), 'members.select': FAILED })
    const result = await send()
    expect(result.ok).toBe(false)
    expect(sent).not.toHaveBeenCalled()
  })
})
