// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import HideOnSetup from './HideOnSetup'

const mockPathname = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ usePathname: mockPathname }))

describe('HideOnSetup', () => {
  it('shows the app chrome on ordinary pages', () => {
    mockPathname.mockReturnValue('/meetings')
    render(<HideOnSetup><nav>Site navigation</nav></HideOnSetup>)
    expect(screen.getByText('Site navigation')).toBeInTheDocument()
  })

  // Not rendered at all, so screen readers and keyboard users don't land in
  // navigation hidden behind the wizard.
  it('removes the app chrome on the setup page', () => {
    mockPathname.mockReturnValue('/setup')
    render(<HideOnSetup><nav>Site navigation</nav></HideOnSetup>)
    expect(screen.queryByText('Site navigation')).not.toBeInTheDocument()
  })

  // The report button sends the page's address, which holds the sign-in token here.
  it('removes the app chrome on the page a sign-in email opens', () => {
    mockPathname.mockReturnValue('/auth/confirm')
    render(<HideOnSetup><nav>Site navigation</nav></HideOnSetup>)
    expect(screen.queryByText('Site navigation')).not.toBeInTheDocument()
  })
})
