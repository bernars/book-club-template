// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act, waitFor } from '@testing-library/react'
import { MemberProvider, useMember } from './MemberContext'

// ── Mock supabase ──────────────────────────────────────────────────────────────

const mockOnAuthStateChange = vi.fn()
const mockSignOut = vi.fn()
const mockFrom = vi.fn()

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: (cb: unknown) => mockOnAuthStateChange(cb),
      signOut: () => mockSignOut(),
    },
    from: (table: string) => mockFrom(table),
  },
}))

// ── Test helper ───────────────────────────────────────────────────────────────

function TestConsumer() {
  const { memberId, memberName, isLoadingAuth } = useMember()
  return (
    <div>
      <span data-testid="memberId">{memberId}</span>
      <span data-testid="memberName">{memberName}</span>
      <span data-testid="loading">{String(isLoadingAuth)}</span>
    </div>
  )
}

// ── Setup ─────────────────────────────────────────────────────────────────────

// Helper: simulate onAuthStateChange firing with a given session.
// The subscription object must be returned synchronously (as in the real API),
// while the callback fires on the next microtask tick.
function triggerAuthChange(session: { user: { id: string } } | null) {
  mockOnAuthStateChange.mockImplementation((cb: (event: string, session: unknown) => Promise<void>) => {
    Promise.resolve().then(() => cb('INITIAL_SESSION', session))
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  // Default: no session
  triggerAuthChange(null)
  mockSignOut.mockResolvedValue({})
})

function setupFrom(memberId: string, name: string) {
  mockFrom.mockReturnValue({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: memberId, name }, error: null }),
  })
}

function setupFromEmpty() {
  mockFrom.mockReturnValue({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  })
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('MemberContext — no session', () => {
  it('resolves to empty identity when there is no session', async () => {
    triggerAuthChange(null)

    render(
      <MemberProvider>
        <TestConsumer />
      </MemberProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false')
    })
    expect(screen.getByTestId('memberId')).toHaveTextContent('')
    expect(screen.getByTestId('memberName')).toHaveTextContent('')
  })
})

describe('MemberContext — active session', () => {
  it('resolves memberId and memberName from a Supabase session', async () => {
    triggerAuthChange({ user: { id: 'auth-uuid-1' } })
    setupFrom('member-1', 'Alice')

    render(
      <MemberProvider>
        <TestConsumer />
      </MemberProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('memberId')).toHaveTextContent('member-1')
    })
    expect(screen.getByTestId('memberName')).toHaveTextContent('Alice')
    expect(screen.getByTestId('loading')).toHaveTextContent('false')
  })

  it('shows empty identity when session exists but member row is not found', async () => {
    triggerAuthChange({ user: { id: 'auth-uuid-orphan' } })
    setupFromEmpty()

    render(
      <MemberProvider>
        <TestConsumer />
      </MemberProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false')
    })
    expect(screen.getByTestId('memberId')).toHaveTextContent('')
  })
})

describe('MemberContext — clearMember', () => {
  it('calls supabase.auth.signOut when clearMember is invoked', async () => {
    triggerAuthChange(null)

    function ClearButton() {
      const { clearMember } = useMember()
      return <button onClick={clearMember}>Sign out</button>
    }

    render(
      <MemberProvider>
        <ClearButton />
      </MemberProvider>
    )

    await waitFor(() => {
      expect(screen.getByRole('button')).toBeInTheDocument()
    })

    await act(async () => {
      screen.getByRole('button').click()
    })

    expect(mockSignOut).toHaveBeenCalledOnce()
  })
})

// Deactivating someone must end their session, not just hide them from lists:
// the lookup filters on is_active, so it returns nothing and the UI treats them
// as signed out.
describe('MemberContext — deactivated member', () => {
  it('shows empty identity when the member row is no longer active', async () => {
    triggerAuthChange({ user: { id: 'auth-uuid-deactivated' } })
    setupFromEmpty()

    render(
      <MemberProvider>
        <TestConsumer />
      </MemberProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('memberId')).toHaveTextContent('')
    })
  })
})

// A failed lookup used to look like "nobody", so a signed-in member appeared
// signed out during a database outage (#229).
describe('MemberProvider — identity during an outage', () => {
  function OutageConsumer() {
    const { memberId, isLoadingAuth, identityUnavailable } = useMember()
    return (
      <div>
        <span data-testid="memberId">{memberId}</span>
        <span data-testid="loading">{String(isLoadingAuth)}</span>
        <span data-testid="unavailable">{String(identityUnavailable)}</span>
      </div>
    )
  }

  function lookupReturns(result: { data: unknown; error: unknown }) {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue(result),
    })
  }

  it('marks identity unavailable when the lookup fails, instead of signing the person out', async () => {
    triggerAuthChange({ user: { id: 'u-1' } })
    lookupReturns({ data: null, error: { message: 'fetch failed', code: '' } })
    render(<MemberProvider><OutageConsumer /></MemberProvider>)
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))
    expect(screen.getByTestId('unavailable').textContent).toBe('true')
    expect(screen.getByTestId('memberId').textContent).toBe('')
  })

  it('treats a removed member (no row, no error) as signed out, not unavailable', async () => {
    triggerAuthChange({ user: { id: 'u-1' } })
    lookupReturns({ data: null, error: null })
    render(<MemberProvider><OutageConsumer /></MemberProvider>)
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))
    expect(screen.getByTestId('unavailable').textContent).toBe('false')
  })

  it('is not unavailable with no session at all', async () => {
    render(<MemberProvider><OutageConsumer /></MemberProvider>)
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'))
    expect(screen.getByTestId('unavailable').textContent).toBe('false')
  })
})
