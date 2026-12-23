// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Screens own their error wording (#247): a labeled rule shows the screen's
// approved message, and server text never reaches the screen. Covers the
// screens with no test file of their own, plus each rule a person can hit.

const mockUseMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/MemberContext', () => ({ useMember: mockUseMember }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('@/lib/data', () => ({ getTagsForMember: vi.fn(async () => []) }))

import HostSignUp from './HostSignUp'
import HostRemoveButton from './HostRemoveButton'
import TagInput from './TagInput'
import CancelMeetingSection from './CancelMeetingSection'
import ReinstateMeetingSection from './ReinstateMeetingSection'
import DeleteMeetingSection from './DeleteMeetingSection'
import type { Meeting } from '@/lib/types'

const MEETING_DELETED = "This meeting has been deleted. Go to Meetings to see what's coming up."

function respond(status: number, body: unknown) {
  return { ok: status < 400, status, json: async () => body } as Response
}

function meeting(over: Partial<Meeting> = {}): Meeting {
  return {
    id: 'mtg-1', date: '2099-08-01', book_id: null, host_id: null, start_time: null,
    date_changed_at: null, status: 'upcoming', discussion_notes: null, host_notes: null,
    created_at: '', ...over,
  } as Meeting
}

beforeEach(() => {
  mockUseMember.mockReturnValue({ memberId: 'm-1', memberName: 'Ada', isAdmin: true, isLoadingAuth: false, identityUnavailable: false })
})
afterEach(() => vi.unstubAllGlobals())

describe("HostSignUp — I'll host", () => {
  it.each([
    [409, { error: 'Meeting already has a host', code: 'meeting_has_host' },
      "Someone else volunteered to host while you had this page open. Refresh the page to see who's hosting."],
    [404, { error: 'Meeting not found', code: 'meeting_not_found' }, MEETING_DELETED],
    [500, { error: 'Failed to assign host' },
      'Your offer to host didn\'t go through, so this meeting still has no host. Select "I\'ll host" again.'],
  ])('a %i shows the approved wording, not the server text', async (status, body, text) => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(status, body)))
    render(<HostSignUp meetingId="mtg-1" />)
    await userEvent.click(screen.getByRole('button', { name: /I'll host/ }))
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByText(body.error)).not.toBeInTheDocument()
  })
})

describe('HostRemoveButton — Remove me', () => {
  it.each([
    [403, { error: 'Not authorized', code: 'not_host' }, "You're no longer this meeting's host. Refresh the page to see who's hosting."],
    [500, { error: 'Failed to remove host' },
      'Your request to step down didn\'t go through, so you\'re still hosting this meeting. Select "Remove me" again.'],
  ])('a %i shows the approved wording', async (status, body, text) => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(status, body)))
    render(<HostRemoveButton meetingId="mtg-1" hostId="m-1" />)
    await userEvent.click(screen.getByRole('button', { name: 'Remove me' }))
    expect(await screen.findByText(text)).toBeInTheDocument()
  })
})

describe('TagInput', () => {
  // A tag that was created but couldn't be added to the book used to leave the
  // form open, so selecting Add tag again created a duplicate tag (#247).
  it('keeps a created tag and closes the form when adding it to the book fails', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === '/api/shelf/tags'
        ? respond(200, { tag: { id: 't-1', name: 'Cozy', is_public: true, member_id: 'm-1' } })
        : respond(500, { error: 'Failed to add tag' }),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<TagInput shelfEntryId="se-1" memberId="m-1" />)

    await userEvent.type(screen.getByRole('combobox', { name: 'Add a tag' }), 'Cozy')
    await userEvent.click(await screen.findByText(/Create .Cozy./))
    await userEvent.click(screen.getByRole('button', { name: 'Add tag' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Your new tag was created, but it wasn't added to this book. Select it from your tags to add it.",
    )
    expect(screen.queryByRole('textbox', { name: 'New tag name' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add tag' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/shelf/tags')).toHaveLength(1)
  })

  it('names a book that left the shelf, not the server text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(404, { error: 'Shelf entry not found', code: 'shelf_entry_not_found' })))
    render(<TagInput shelfEntryId="se-1" memberId="m-1" initialTags={[{ id: 't-1', name: 'Cozy', is_public: true, member_id: 'm-1' } as never]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Remove tag Cozy' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This book isn't on your shelf anymore, so its tags can't be changed.",
    )
  })
})

describe('Admin meeting sections — rules', () => {
  it('cancel: an already-cancelled meeting says nothing has changed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(409, { error: 'This meeting is already cancelled.', code: 'meeting_already_cancelled' })))
    render(<CancelMeetingSection meeting={meeting()} onCancelled={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^cancel this meeting$/i }))
    fireEvent.click(screen.getByRole('button', { name: /cancel and email the club/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This meeting was already cancelled, so nothing has changed.')
  })

  it('cancel: a deleted meeting points to Meetings', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(404, { error: 'Meeting not found', code: 'meeting_not_found' })))
    render(<CancelMeetingSection meeting={meeting()} onCancelled={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^cancel this meeting$/i }))
    fireEvent.click(screen.getByRole('button', { name: /cancel and email the club/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(MEETING_DELETED)
  })

  it('reinstate: a meeting that is no longer cancelled has nothing to reinstate', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(409, { error: 'Only a cancelled meeting can be reinstated.', code: 'meeting_not_cancelled' })))
    render(<ReinstateMeetingSection meeting={meeting({ status: 'cancelled' })} onReinstated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /reinstate meeting/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent("This meeting isn't cancelled anymore, so there's nothing to reinstate.")
  })

  it("delete: a meeting that already happened can't be deleted", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(409, {
      error: "This meeting has already happened and is part of the club's record, so it can't be deleted.",
      code: 'meeting_in_past',
    })))
    render(<DeleteMeetingSection meeting={meeting()} onDeleted={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /remove this month/i }))
    const confirm = screen.queryByRole('button', { name: /yes, delete it permanently/i })
    if (confirm) fireEvent.click(confirm)
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent("This meeting has already happened and is part of the club's record, so it can't be deleted."),
    )
  })
})
