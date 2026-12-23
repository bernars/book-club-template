// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import AdminMessage from './AdminMessage'
import { ADMIN_PANEL_UNAVAILABLE, DATABASE_UNAVAILABLE, SETUP_UNAVAILABLE } from '@/lib/shared-messages'

afterEach(() => vi.unstubAllEnvs())

const PAUSED_MESSAGES = [DATABASE_UNAVAILABLE.admin, ADMIN_PANEL_UNAVAILABLE, ...Object.values(SETUP_UNAVAILABLE)]

describe('AdminMessage', () => {
  // Fails if a message is reworded so its words no longer become a link.
  it.each(PAUSED_MESSAGES)("links to the club's own Supabase project: %s", message => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abc123.supabase.co')
    const { container } = render(<p><AdminMessage>{message}</AdminMessage></p>)
    expect(screen.getByRole('link', { name: /your Supabase dashboard/ })).toHaveAttribute(
      'href',
      'https://supabase.com/dashboard/project/abc123',
    )
    expect(container.textContent?.replace(' (opens in a new tab)', '')).toBe(message)
  })

  it('lets Supabase ask which project when the address is not recognized', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example.com')
    render(<AdminMessage>{ADMIN_PANEL_UNAVAILABLE}</AdminMessage>)
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://supabase.com/dashboard/project/_')
  })

  it('shows any other message as it is', () => {
    render(<p><AdminMessage>{DATABASE_UNAVAILABLE.member}</AdminMessage></p>)
    expect(screen.getByText(DATABASE_UNAVAILABLE.member)).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
