// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import JoinRequests from './JoinRequests'

afterEach(() => vi.restoreAllMocks())

const PENDING = [
  { id: 'p-1', name: 'Ada Lovelace', email: 'ada@example.com', is_active: false, is_admin: false, auth_user_id: null, created_at: '', pending_approval: true },
]

/** Route fetch by URL + method so the component's parallel loads and its
 *  approve/decline calls each resolve correctly. */
function routeFetch({ actionOk = true } = {}) {
  const mock = vi.fn((url: string | URL | Request, _opts?: RequestInit) => {
    const u = String(url)
    if (u.includes('/api/members?pending=true')) return Promise.resolve({ ok: true, json: async () => PENDING } as Response)
    if (u.includes('/api/admin/join-code')) return Promise.resolve({ ok: true, json: async () => ({ code: 'abc123' }) } as Response)
    return Promise.resolve({ ok: actionOk, json: async () => ({ ok: actionOk }) } as Response) // PATCH / DELETE
  })
  vi.stubGlobal('fetch', mock as unknown as typeof fetch)
  return mock
}

describe('JoinRequests', () => {
  it('lists pending requests and builds the invite link from the join code', async () => {
    routeFetch()
    render(<JoinRequests onApprove={() => {}} />)

    await waitFor(() => expect(screen.getByText('Ada Lovelace')).toBeInTheDocument())
    expect(screen.getByText('ada@example.com')).toBeInTheDocument()
    // window.location.origin is http://localhost:3000 in jsdom.
    expect(screen.getByLabelText('Club join link')).toHaveValue('http://localhost:3000/join?c=abc123')
  })

  it('approves a request: calls PATCH isActive, removes the row, and notifies the parent', async () => {
    const mock = routeFetch()
    const onApprove = vi.fn()
    render(<JoinRequests onApprove={onApprove} />)

    await waitFor(() => expect(screen.getByText('Ada Lovelace')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Approve Ada Lovelace' }))

    await waitFor(() => expect(onApprove).toHaveBeenCalled())
    const patch = mock.mock.calls.find(c => String(c[0]).includes('/api/members/p-1') && (c[1] as RequestInit)?.method === 'PATCH')
    expect(patch).toBeTruthy()
    expect(JSON.parse((patch![1] as RequestInit).body as string)).toEqual({ isActive: true })
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument()
  })

  it('declines a request: calls DELETE and removes the row', async () => {
    const mock = routeFetch()
    render(<JoinRequests onApprove={() => {}} />)

    await waitFor(() => expect(screen.getByText('Ada Lovelace')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Decline Ada Lovelace' }))

    await waitFor(() => expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument())
    const del = mock.mock.calls.find(c => String(c[0]).includes('/api/members/p-1') && (c[1] as RequestInit)?.method === 'DELETE')
    expect(del).toBeTruthy()
  })
})
