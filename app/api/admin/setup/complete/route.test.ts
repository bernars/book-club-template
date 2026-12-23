import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SIGNED_OUT } from '@/lib/shared-messages'

const { mockJson, mockIsAdmin, mockCompleteSetup, mockEmailSetup } = vi.hoisted(() => ({
  mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
  mockIsAdmin: vi.fn(() => true),
  mockCompleteSetup: vi.fn(),
  mockEmailSetup: vi.fn(),
}))

vi.mock('next/server', () => ({ NextResponse: { json: mockJson } }))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: mockIsAdmin }))
vi.mock('@/lib/email-setup', () => ({ getEmailSetup: mockEmailSetup }))
vi.mock('@/lib/data-server', () => ({ completeSetup: mockCompleteSetup }))

import { POST } from './route'

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdmin.mockReturnValue(true)
  mockCompleteSetup.mockResolvedValue({ error: null, completedAt: '2026-10-04T12:00:00.000Z' })
  mockEmailSetup.mockResolvedValue({ setup: { ready: true }, error: null })
})

describe('POST /api/admin/setup/complete', () => {
  // Finishing setup creates meetings and changes what every admin sees, so it's
  // admin-only at the API layer, not just hidden in the UI.
  it('rejects a non-admin without creating meetings or marking anything', async () => {
    mockIsAdmin.mockReturnValue(false)
    await POST()

    expect(mockCompleteSetup).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith({ error: SIGNED_OUT.admin, code: 'signed_out' }, { status: 401 })
  })

  it('finishes setup and returns when it was finished', async () => {
    await POST()

    expect(mockCompleteSetup).toHaveBeenCalledTimes(1)
    expect(mockJson).toHaveBeenCalledWith({ setup_completed_at: '2026-10-04T12:00:00.000Z' })
  })

  // Members can't sign in until a test email has gone out (#106), so the wizard's
  // locked invite step has to hold here too.
  it('refuses to finish before a test email has gone out', async () => {
    mockEmailSetup.mockResolvedValue({ setup: { ready: false }, error: null })
    await POST()

    expect(mockCompleteSetup).not.toHaveBeenCalled()
    expect(mockJson.mock.calls[0][1]).toEqual({ status: 409 })
  })

  it('answers 503 when the email setup could not be read', async () => {
    mockEmailSetup.mockResolvedValue({ setup: null, error: 'down' })
    await POST()

    expect(mockCompleteSetup).not.toHaveBeenCalled()
    expect(mockJson.mock.calls[0][1]).toEqual({ status: 503 })
  })

  // A failure must not look like success, or the wizard would close on a club
  // whose meetings were never created.
  it('returns 500 when setup could not be finished', async () => {
    mockCompleteSetup.mockResolvedValue({ error: 'insert failed', completedAt: null })
    await POST()

    expect(mockJson).toHaveBeenCalledWith({ error: 'Setup was not finished' }, { status: 500 })
  })
})
