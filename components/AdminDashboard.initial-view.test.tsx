import { describe, it, expect, vi } from 'vitest'

// The schedule-poll manager pulls from @/lib/data; keep it inert for imports.
vi.mock('@/lib/data', () => ({ getOpenSchedulePoll: vi.fn() }))

import { initialAdminView } from './AdminDashboard'

// `/admin?tab=members` is the join-request email's link (#226): it has to open
// Club → Members, not the default Meetings → Upcoming.
describe('initialAdminView', () => {
  it('opens Club → Members for ?tab=members', () => {
    expect(initialAdminView('members')).toEqual({ section: 'club', tab: 'members' })
  })

  it('opens any known tab inside its own section', () => {
    expect(initialAdminView('email')).toEqual({ section: 'diagnostics', tab: 'email' })
    expect(initialAdminView('vote')).toEqual({ section: 'meetings', tab: 'vote' })
  })

  it('falls back to Meetings → Upcoming for no tab or an unknown one', () => {
    expect(initialAdminView()).toEqual({ section: 'meetings', tab: 'upcoming' })
    expect(initialAdminView('nonsense')).toEqual({ section: 'meetings', tab: 'upcoming' })
  })
})
