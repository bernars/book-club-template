import { describe, it, expect, vi, beforeEach } from 'vitest'

// Food notes are free text beside a host's name and a date, so a host could put
// an address there. Pages are open to anyone, so only a signed-in member's page
// may include them, and no other server read may carry them.

const NOTES = 'Soup and bread. Door code 1234.'
const meeting = { id: 'm1', date: '2027-01-02', host_notes: NOTES, ratings: [], rsvps: [] }

const { mockGetRequestMember, mockFrom } = vi.hoisted(() => ({ mockGetRequestMember: vi.fn(), mockFrom: vi.fn() }))
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))

import {
  getCancelledUpcomingMeetingsServer,
  getFutureMeetingsServer,
  getMeetingServer,
  getMeetingsForBookServer,
  getMemberProfileServer,
  getPastMeetingsServer,
} from './data-server'
import { getHostNotesForVisitor } from './host-notes'
import { MemberLookupError } from './member-lookup-error'

/** Answers every query with the meeting: one row from maybeSingle, a list otherwise. */
function query() {
  const q: Record<string, unknown> = {
    maybeSingle: async () => ({ data: meeting, error: null }),
    then: (resolve: (r: unknown) => unknown) => resolve({ data: [meeting], error: null }),
  }
  for (const m of ['select', 'eq', 'neq', 'gte', 'lt', 'not', 'order', 'limit']) q[m] = () => q
  return q
}

beforeEach(() => {
  vi.clearAllMocks()
  mockFrom.mockImplementation(query)
})

describe('food notes', () => {
  it('reach a signed-in member', async () => {
    mockGetRequestMember.mockResolvedValue({ id: 'member-1' })
    expect(await getHostNotesForVisitor('m1')).toEqual({ visible: true, notes: NOTES })
  })

  it("aren't read for someone who isn't signed in as a member", async () => {
    mockGetRequestMember.mockResolvedValue(null)
    expect(await getHostNotesForVisitor('m1')).toEqual({ visible: false, notes: null })
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('stay hidden when the app cannot tell who is asking', async () => {
    mockGetRequestMember.mockRejectedValue(new MemberLookupError('down'))
    expect(await getHostNotesForVisitor('m1')).toEqual({ visible: false, notes: null })
  })

  it.each([
    ['getMeetingServer', () => getMeetingServer('m1')],
    ['getFutureMeetingsServer', () => getFutureMeetingsServer()],
    ['getCancelledUpcomingMeetingsServer', () => getCancelledUpcomingMeetingsServer()],
    ['getPastMeetingsServer', () => getPastMeetingsServer()],
    ['getMeetingsForBookServer', () => getMeetingsForBookServer('b1')],
    ['getMemberProfileServer', async () => (await getMemberProfileServer('member-1'))?.hosted],
  ])('are left out of %s', async (_name, read) => {
    const result = JSON.stringify(await read())
    expect(result).toContain('2027-01-02')
    expect(result).not.toContain('Door code')
  })
})
