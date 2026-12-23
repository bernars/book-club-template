// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// The member-only spots say why they're unavailable during an outage, rather
// than offering a sign-in that can't work (#229).
vi.mock('@/lib/MemberContext', () => ({
  useMember: () => ({
    memberId: '', memberName: '', isLoadingAuth: false, isAdmin: false, identityUnavailable: true,
    setMember: vi.fn(), clearMember: vi.fn(),
  }),
}))

import SignInPrompt from './SignInPrompt'

describe('SignInPrompt — identity unavailable', () => {
  it.each([
    ['RSVP', "You can't RSVP right now because the app can't reach the club's records."],
    ["view Dev's shelf", "You can't view Dev's shelf right now because the app can't reach the club's records."],
  ])('explains that you can\'t %s, with nothing to click', (action, text) => {
    render(<SignInPrompt action={action} />)
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
