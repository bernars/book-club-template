// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Meeting, Member } from '@/lib/types'
import { formatShortDate } from '@/lib/utils'

vi.mock('@/lib/data', () => ({ getOpenSchedulePoll: vi.fn() }))

const mockUseMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/MemberContext', () => ({ useMember: mockUseMember }))

import { MembersManager } from './AdminDashboard'

function makeMember(id: string, name: string, is_active = true, is_admin = false): Member {
  return { id, name, email: `${name.toLowerCase()}@test.com`, is_active, is_admin, auth_user_id: null, created_at: '' }
}

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-1', date: '2026-09-05', start_time: null, date_changed_at: null,
    book_id: null, host_id: null, status: 'upcoming', discussion_notes: null,
    host_notes: null, created_at: '', ...overrides,
  }
}

const MEMBERS = [makeMember('m-1', 'Nora'), makeMember('m-2', 'Alex'), makeMember('m-3', 'Tess', false)]

/** The join-flow endpoints the embedded JoinRequests panel (#214) calls on load.
 *  Returns no pending requests so these fixtures test only the member list. */
function joinRoutes(url: string): Response | null {
  if (url.includes('pending=true')) return { ok: true, json: async () => [] } as Response
  if (url.includes('/api/admin/join-code')) return { ok: true, json: async () => ({ code: 'test-code' }) } as Response
  return null
}

/** Routes by method so the initial load and the actions are order-independent. */
function routeFetch({ actionOk = true, addBody = {} as object } = {}) {
  global.fetch = vi.fn(async (url: string | URL | Request, opts?: RequestInit) => {
    const join = joinRoutes(String(url))
    if (join) return join
    const method = opts?.method ?? 'GET'
    if (method === 'GET') return { ok: true, json: async () => MEMBERS } as Response
    if (method === 'POST') return { ok: actionOk, json: async () => addBody } as Response
    return { ok: actionOk, json: async () => ({}) } as Response
  }) as typeof fetch
}

/** Load an explicit member list (for admin-toggle scenarios). */
function routeFetchMembers(members: Member[], { actionOk = true } = {}) {
  global.fetch = vi.fn(async (url: string | URL | Request, opts?: RequestInit) => {
    const join = joinRoutes(String(url))
    if (join) return join
    const method = opts?.method ?? 'GET'
    if (method === 'GET') return { ok: true, json: async () => members } as Response
    return { ok: actionOk, json: async () => ({}) } as Response
  }) as typeof fetch
}

/** Who the admin viewing the panel is (drives the self vs. other distinction). */
function signedInAs(memberId: string) {
  mockUseMember.mockReturnValue({
    memberId, memberName: 'Me', isAdmin: true, isLoadingAuth: false,
    setMember: vi.fn(), clearMember: vi.fn(),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  signedInAs('m-1')
  routeFetch()
})

async function renderTab(meetings: Meeting[] = []) {
  render(<MembersManager meetings={meetings} />)
  await screen.findByText('Nora')
}

describe('MembersManager — listing', () => {
  it('lists active members and separates removed ones', async () => {
    await renderTab()
    expect(screen.getByText('Nora')).toBeInTheDocument()
    expect(screen.getByText('Alex')).toBeInTheDocument()
    expect(screen.getByText('Removed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add tess back/i })).toBeInTheDocument()
  })

  it('asks for everyone, not just the active club', async () => {
    await renderTab()
    expect(global.fetch).toHaveBeenCalledWith('/api/members?includeInactive=true')
  })
})

describe('MembersManager — adding', () => {
  it('posts the new member and clears the form', async () => {
    routeFetch({ addBody: makeMember('m-9', 'Robin') })
    await renderTab()

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Robin')
    await userEvent.type(screen.getByLabelText(/^email$/i), 'robin@test.com')
    await userEvent.click(screen.getByRole('button', { name: /add member/i }))

    await waitFor(() => expect(screen.getByText('Robin')).toBeInTheDocument())
  })

  it('surfaces the server message when the email is taken', async () => {
    global.fetch = vi.fn(async (_u: string | URL | Request, opts?: RequestInit) => {
      if ((opts?.method ?? 'GET') === 'GET') return { ok: true, json: async () => MEMBERS } as Response
      return { ok: false, json: async () => ({ error: 'Someone in the club already uses that email address.', code: 'member_email_in_use', memberName: 'Ada Lovelace' }) } as Response
    }) as typeof fetch
    await renderTab()

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Robin')
    await userEvent.type(screen.getByLabelText(/^email$/i), 'nora@test.com')
    await userEvent.click(screen.getByRole('button', { name: /add member/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Ada Lovelace is already a member with that email address.')
  })
})

describe('MembersManager — removing', () => {
  it('confirms first, and keeps them if you back out', async () => {
    await renderTab()
    await userEvent.click(screen.getByRole('button', { name: /remove nora from club/i }))
    expect(screen.getByText(/won't be able to sign back in/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /keep them/i }))
    expect(screen.getByRole('button', { name: /remove nora from club/i })).toBeInTheDocument()
  })

  // The one real consequence, so the confirmation names the meeting.
  // The date is computed relative to now (not hardcoded) so the meeting stays
  // "upcoming" whenever the suite runs — a fixed 2026-09-05 rotted once that
  // date passed and turned CI red (#210).
  it('warns when they are hosting an upcoming meeting', async () => {
    const futureDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    await renderTab([makeMeeting({ host_id: 'm-1', date: futureDate })])
    await userEvent.click(screen.getByRole('button', { name: /remove nora from club/i }))
    expect(
      screen.getByText(
        new RegExp(`hosting the ${formatShortDate(futureDate)} meeting, which will be left without a host`, 'i'),
      ),
    ).toBeInTheDocument()
  })

  it('says nothing about hosting when they host nothing upcoming', async () => {
    await renderTab([makeMeeting({ host_id: 'm-2' })])
    await userEvent.click(screen.getByRole('button', { name: /remove nora from club/i }))
    expect(screen.queryByText(/left without a host/i)).not.toBeInTheDocument()
  })

  it('moves them to Removed once the server confirms', async () => {
    await renderTab()
    await userEvent.click(screen.getByRole('button', { name: /remove nora from club/i }))
    await userEvent.click(screen.getByRole('button', { name: /^remove from club$/i }))

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /add nora back/i })).toBeInTheDocument()
    )
  })

  it('says nothing changed when removal fails', async () => {
    routeFetch({ actionOk: false })
    await renderTab()
    await userEvent.click(screen.getByRole('button', { name: /remove nora from club/i }))
    await userEvent.click(screen.getByRole('button', { name: /^remove from club$/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/wasn't removed, so nothing has changed/i)
  })
})

// When removing someone doesn't fully take them off upcoming meetings (the
// database dropped out partway), the panel says so and offers to finish (#245).
describe('MembersManager — unfinished removal', () => {
  /** Removal answers `removal`; "Finish removing" answers each of `finishes` in turn. */
  function routeRemoval(removal: object, finishes: Array<{ ok: boolean; body: object }> = []) {
    const finishCalls: unknown[] = []
    global.fetch = vi.fn(async (url: string | URL | Request, opts?: RequestInit) => {
      const join = joinRoutes(String(url))
      if (join) return join
      const method = opts?.method ?? 'GET'
      if (method === 'GET') return { ok: true, json: async () => MEMBERS } as Response
      const body = JSON.parse(String(opts?.body ?? '{}'))
      if (body.finishRemoval) {
        finishCalls.push(body)
        const next = finishes.shift() ?? { ok: true, body: { ok: true, unfinished: false } }
        return { ok: next.ok, json: async () => next.body } as Response
      }
      return { ok: true, json: async () => removal } as Response
    }) as typeof fetch
    return finishCalls
  }

  async function removeJane() {
    await renderTab()
    await userEvent.click(screen.getByRole('button', { name: /remove nora from club/i }))
    await userEvent.click(screen.getByRole('button', { name: /^remove from club$/i }))
  }

  it('says nothing extra when the removal finished', async () => {
    routeRemoval({ ok: true, deactivated: true, unfinished: false })
    await removeJane()
    await screen.findByRole('button', { name: /add nora back/i })
    expect(screen.queryByRole('button', { name: /finish removing/i })).not.toBeInTheDocument()
  })

  it('says it was only partly done and offers to finish', async () => {
    routeRemoval({ ok: true, deactivated: true, unfinished: true })
    await removeJane()
    expect(await screen.findByText(
      "Nora has been removed, but the app couldn't reach its database to take them off upcoming meetings.",
    )).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish removing Nora' })).toBeInTheDocument()
  })

  it('finishes, then briefly confirms', async () => {
    const calls = routeRemoval({ ok: true, deactivated: true, unfinished: true })
    await removeJane()
    await userEvent.click(await screen.findByRole('button', { name: 'Finish removing Nora' }))
    expect(await screen.findByText('Nora has been fully removed')).toBeInTheDocument()
    expect(calls).toEqual([{ finishRemoval: true }])
    expect(screen.queryByRole('button', { name: 'Finish removing Nora' })).not.toBeInTheDocument()
  })

  it('keeps the notice and shows the server message when finishing fails', async () => {
    const outage = "This didn't go through because the app can't reach its database. If your Supabase project is paused, resume it from your Supabase dashboard, then try again."
    routeRemoval({ ok: true, deactivated: true, unfinished: true }, [{ ok: false, body: { error: outage, code: 'database_unavailable' } }])
    await removeJane()
    await userEvent.click(await screen.findByRole('button', { name: 'Finish removing Nora' }))
    expect(await screen.findByText(/^This didn't go through because the app can't reach its database/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /your Supabase dashboard/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish removing Nora' })).toBeInTheDocument()
  })

  it('keeps the notice when finishing runs but still doesn\'t complete', async () => {
    routeRemoval({ ok: true, deactivated: true, unfinished: true }, [{ ok: true, body: { ok: true, unfinished: true } }])
    await removeJane()
    await userEvent.click(await screen.findByRole('button', { name: 'Finish removing Nora' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finish removing Nora' })).toBeEnabled())
    expect(screen.queryByText('Nora has been fully removed')).not.toBeInTheDocument()
  })
})

describe('MembersManager — editing', () => {
  // The message was a JS string holding `&apos;`, which only JSX turns into an
  // apostrophe, so the panel showed "Nora&apos;s details weren&apos;t saved".
  it("shows a readable message when saving someone's details fails", async () => {
    routeFetch({ actionOk: false })
    await renderTab()
    await userEvent.click(screen.getByRole('button', { name: /edit nora/i }))
    await userEvent.click(screen.getByRole('button', { name: /^save/i }))
    expect(await screen.findByText("Nora's details weren't saved, so nothing has changed.")).toBeInTheDocument()
  })

  it('warns that changing the email signs them out', async () => {
    await renderTab()
    await userEvent.click(screen.getByRole('button', { name: /edit nora/i }))
    expect(screen.getByText(/changing it will sign them out/i)).toBeInTheDocument()
  })
})

describe('MembersManager — admin toggle', () => {
  it('badges admins and offers Make / Remove per member', async () => {
    // Nora (self) is an admin; Alex is not.
    routeFetchMembers([makeMember('m-1', 'Nora', true, true), makeMember('m-2', 'Alex')])
    render(<MembersManager meetings={[]} />)
    await screen.findByText('Nora')

    expect(screen.getByText('Admin')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /remove nora's admin access/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /make alex a club admin/i })).toBeInTheDocument()
  })

  it('grants admin to another member', async () => {
    routeFetchMembers([makeMember('m-1', 'Nora', true, true), makeMember('m-2', 'Alex')])
    render(<MembersManager meetings={[]} />)
    await screen.findByText('Alex')

    await userEvent.click(screen.getByRole('button', { name: /make alex a club admin/i }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /remove alex's admin access/i })).toBeInTheDocument()
    )
  })

  it("revokes another member's admin directly, no confirm", async () => {
    routeFetchMembers([makeMember('m-1', 'Nora', true, true), makeMember('m-2', 'Alex', true, true)])
    render(<MembersManager meetings={[]} />)
    await screen.findByText('Alex')

    await userEvent.click(screen.getByRole('button', { name: /remove alex's admin access/i }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /make alex a club admin/i })).toBeInTheDocument()
    )
  })

  it('confirms before you remove your own admin access, and Keep it backs out', async () => {
    // Two admins, so removing your own is a simple confirm.
    routeFetchMembers([makeMember('m-1', 'Nora', true, true), makeMember('m-2', 'Alex', true, true)])
    render(<MembersManager meetings={[]} />)
    await screen.findByText('Nora')

    await userEvent.click(screen.getByRole('button', { name: /remove nora's admin access/i }))
    expect(screen.getByText(/remove your own admin access\?/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /keep it/i }))
    expect(screen.getByRole('button', { name: /remove nora's admin access/i })).toBeInTheDocument()
  })

  it('makes the sole admin appoint a successor before stepping down', async () => {
    // Nora is the only admin. Removing her own access should ask for a successor.
    routeFetchMembers([makeMember('m-1', 'Nora', true, true), makeMember('m-2', 'Alex')])
    render(<MembersManager meetings={[]} />)
    await screen.findByText('Nora')

    await userEvent.click(screen.getByRole('button', { name: /remove nora's admin access/i }))
    expect(screen.getByText(/only club admin/i)).toBeInTheDocument()

    // Appoint Alex, and the flow advances to the actual removal confirm.
    await userEvent.selectOptions(screen.getByLabelText(/new admin/i), 'm-2')
    await userEvent.click(screen.getByRole('button', { name: /make them admin/i }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /remove my admin access/i })).toBeInTheDocument()
    )
  })
})

describe('MembersManager — adding a removed member (#247)', () => {
  it('names the removed member and points to Add back under Removed', async () => {
    global.fetch = vi.fn(async (_u: string | URL | Request, opts?: RequestInit) => {
      if ((opts?.method ?? 'GET') === 'GET') return { ok: true, json: async () => MEMBERS } as Response
      return {
        ok: false,
        json: async () => ({ error: 'That email belongs to a removed member.', code: 'member_email_removed', memberName: 'Pat Doe' }),
      } as Response
    }) as typeof fetch
    await renderTab()

    await userEvent.type(screen.getByLabelText(/^name$/i), 'Pat')
    await userEvent.type(screen.getByLabelText(/^email$/i), 'pat@test.com')
    await userEvent.click(screen.getByRole('button', { name: /add member/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That email belongs to Pat Doe, who was removed from the club. To bring them back, select Add back next to their name under Removed.',
    )
  })
})
