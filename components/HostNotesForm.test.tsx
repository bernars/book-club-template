// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import HostNotesForm from './HostNotesForm'
import { useMember } from '@/lib/MemberContext'

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(),
}))

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => {
  const router = { refresh }
  return { useRouter: () => router }
})

vi.mock('@/lib/data', () => ({
  saveHostNotes: vi.fn().mockResolvedValue(undefined),
}))

function mockMemberCtx(memberId = '') {
  vi.mocked(useMember).mockReturnValue({
    memberId,
    memberName: '',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
}

beforeEach(() => {
  refresh.mockClear()
  mockMemberCtx()
})

// ── Non-host ──────────────────────────────────────────────────────────────────

describe('HostNotesForm — non-host', () => {
  it('renders nothing when there are no notes', () => {
    const { container } = render(
      <HostNotesForm meetingId="m1" hostId="host-1" existingNotes={null} />
    )
    expect(container.firstChild).toBeNull()
  })

  it('shows existing notes', () => {
    render(
      <HostNotesForm meetingId="m1" hostId="host-1" existingNotes="Bring a snack" />
    )
    expect(screen.getByText('Bring a snack')).toBeInTheDocument()
  })
})

// ── Withheld by the server ────────────────────────────────────────────────────

describe('HostNotesForm — notes withheld', () => {
  it('shows a visitor nothing, with no hint that notes exist', () => {
    const { container } = render(<HostNotesForm meetingId="m1" hostId="host-1" existingNotes={null} hidden />)
    expect(container.firstChild).toBeNull()
    expect(refresh).not.toHaveBeenCalled()
  })

  // An empty box here would let the host save over notes they can't see.
  it('gets the notes, rather than an empty box, when the host signs in from another tab', () => {
    mockMemberCtx('host-1')
    const { container } = render(<HostNotesForm meetingId="m1" hostId="host-1" existingNotes={null} hidden />)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(container.firstChild).toBeNull()
  })
})

// ── Host ──────────────────────────────────────────────────────────────────────

describe('HostNotesForm — host', () => {
  beforeEach(() => {
    mockMemberCtx('host-1')
  })

  it('shows "+ Add food notes" button when no notes exist', () => {
    render(<HostNotesForm meetingId="m1" hostId="host-1" existingNotes={null} />)
    expect(screen.getByText(/Add food notes/)).toBeInTheDocument()
  })

  it('shows "✎ Edit food notes" button when notes exist', () => {
    render(<HostNotesForm meetingId="m1" hostId="host-1" existingNotes="Bring a drink" />)
    expect(screen.getByText(/Edit food notes/)).toBeInTheDocument()
  })

  it('opens a textarea with Save and Cancel buttons when the add button is clicked', async () => {
    render(<HostNotesForm meetingId="m1" hostId="host-1" existingNotes={null} />)
    await userEvent.click(screen.getByText(/Add food notes/))
    expect(screen.getByRole('textbox', { name: /food notes/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('closes the form when Cancel is clicked', async () => {
    render(<HostNotesForm meetingId="m1" hostId="host-1" existingNotes={null} />)
    await userEvent.click(screen.getByText(/Add food notes/))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByText(/Add food notes/)).toBeInTheDocument()
  })
})
