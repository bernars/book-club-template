import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockJson, mockSend, mockFrom, mockMeetingResult, mockRsvpResult, mockGetRequestMember } = vi.hoisted(() => {
  const mockMeetingResult = { value: {} as unknown }
  const mockRsvpResult = { value: {} as unknown }
  const query = (table: string) => {
    const chain = {
      eq: () => chain,
      maybeSingle: async () => (table === 'meetings' ? mockMeetingResult.value : mockRsvpResult.value),
    }
    return chain
  }
  return {
    mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
    mockSend: vi.fn(),
    mockMeetingResult,
    mockRsvpResult,
    mockFrom: vi.fn((table: string) => ({ select: () => query(table) })),
    mockGetRequestMember: vi.fn(),
  }
})

vi.mock('next/server', () => ({ NextResponse: { json: mockJson } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
// Who RSVP'd comes from the session, and what they said from their saved RSVP,
// never the body (#227).
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: mockSend }
  },
}))

import { POST } from './route'

function request(body: unknown) {
  return { json: async () => body } as unknown as Request
}

const VALID = { meetingId: 'm1', isChange: false }

describe('POST /api/notify-host-rsvp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.RESEND_API_KEY = 're_test'
    process.env.RESEND_FROM_EMAIL = 'club@example.test'
    mockMeetingResult.value = {
      data: { date: '2026-06-14', host: { name: 'Priya', email: 'priya@example.test' } },
    }
    mockRsvpResult.value = { data: { status: 'yes' } }
    mockGetRequestMember.mockResolvedValue({ id: 'u1', name: 'Dev', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })
    mockSend.mockResolvedValue({ data: { id: 'sent' }, error: null })
  })

  it('sends the host a notification naming the member and date', async () => {
    await POST(request(VALID))

    expect(mockSend).toHaveBeenCalledTimes(1)
    const sent = mockSend.mock.calls[0][0]
    expect(sent.to).toBe('priya@example.test')
    expect(sent.subject).toBe('📚 Dev will attend book club on Jun 14, 2026')
    expect(sent.html).toContain('Hi Priya,')
    expect(mockJson).toHaveBeenCalledWith({ sent: true })
  })

  // #167: the route used to discard the Resend result and report success either
  // way, so a silent delivery failure was indistinguishable from a delivered
  // notification. The member's RSVP has already been saved by this point, so the
  // failure is reported to the caller rather than surfaced to the member.
  it('reports a failure when the send fails, rather than claiming success', async () => {
    mockSend.mockResolvedValue({ data: null, error: { message: 'domain not verified' } })

    await POST(request(VALID))

    expect(mockJson).toHaveBeenCalledWith(
      { sent: false, error: 'Email send failed' },
      { status: 502 }
    )
  })

  it('does not send when the meeting has no host', async () => {
    mockMeetingResult.value = { data: { date: '2026-06-14', host: null } }

    await POST(request(VALID))

    expect(mockSend).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith({ sent: false, reason: 'no host' })
  })

  it('does not send when the meeting is missing', async () => {
    mockMeetingResult.value = { data: null }

    await POST(request(VALID))

    expect(mockSend).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith({ sent: false, reason: 'meeting not found' })
  })

  it("uses the member's saved RSVP, not a status or name in the body", async () => {
    mockRsvpResult.value = { data: { status: 'no' } }

    await POST(request({ ...VALID, memberId: 'someone-else', status: 'yes' }))

    expect(mockFrom).toHaveBeenCalledWith('meeting_rsvps')
    expect(mockSend.mock.calls[0][0].subject).toBe("📚 Dev can't make book club on Jun 14, 2026")
  })

  // Otherwise any signed-in member could email a host a made-up RSVP.
  it('sends nothing when the member has no saved RSVP for the meeting', async () => {
    mockRsvpResult.value = { data: null }

    await POST(request(VALID))

    expect(mockSend).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith({ sent: false, reason: 'no rsvp' })
  })

  it('rejects invalid fields without sending', async () => {
    await POST(request({ meetingId: 'm1', isChange: 'sometimes' }))

    expect(mockSend).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith({ error: 'Invalid fields' }, { status: 400 })
  })
})
