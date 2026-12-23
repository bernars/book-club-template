import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: vi.fn() }))
vi.mock('@/lib/setup-checks', () => ({ runSetupChecks: vi.fn() }))

import { POST } from './route'
import { isAdminGranted } from '@/lib/admin-auth'
import { runSetupChecks } from '@/lib/setup-checks'

const mockedGate = vi.mocked(isAdminGranted)
const mockedRun = vi.mocked(runSetupChecks)

beforeEach(() => vi.clearAllMocks())

describe('POST /api/admin/setup-checks — auth', () => {
  it('rejects a non-admin with 401 and never runs the checks', async () => {
    mockedGate.mockResolvedValue(false)
    const res = await POST()
    expect(res.status).toBe(401)
    expect(mockedRun).not.toHaveBeenCalled()
  })

  it('runs the checks and returns them for an admin', async () => {
    mockedGate.mockResolvedValue(true)
    const result = {
      database: { status: 'ok' as const },
      email: { status: 'ok' as const, domain: 'books.example' },
      cron: { status: 'ok' as const, jobs: [] },
    }
    mockedRun.mockResolvedValue(result)
    const res = await POST()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(result)
  })
})
