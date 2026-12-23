// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import AdminDashboard from './AdminDashboard'

vi.mock('./EmailDiagnostics', () => ({ default: () => <p>Email content</p> }))
vi.mock('./SetupChecks', () => ({ default: () => <p>Setup checks content</p> }))
vi.mock('./SettingsManager', () => ({ default: () => <p>Settings content</p> }))
vi.mock('./MeetingsUpcoming', () => ({ default: () => <p>Upcoming content</p> }))
vi.mock('./MeetingsPast', () => ({ default: () => <p>Past content</p> }))

const BLOCKED = /Some of your club’s information didn’t load/

/** Every load succeeds except the ones whose address contains `failing`. */
function mockLoads(failing?: string) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    failing && url.includes(failing)
      ? new Response('{}', { status: 500 })
      : new Response(url.includes('vote-rounds') ? '{"round":null,"voteCount":0}' : '[]'),
  ))
}

describe('AdminDashboard when part of the club’s information does not load', () => {
  beforeEach(() => mockLoads('/api/books'))
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['settings', 'Settings content'],
    ['email', 'Email content'],
    ['checks', 'Setup checks content'],
  ])('keeps %s open', async (tab, content) => {
    render(<AdminDashboard initialTab={tab} />)
    expect(await screen.findByText(content)).toBeInTheDocument()
    expect(screen.queryByText(BLOCKED)).not.toBeInTheDocument()
  })

  // An empty list from a failed load looks the same as "no books", so nobody
  // should be able to act on one.
  it.each(['members', 'upcoming', 'past', 'vote'])('blocks %s', async tab => {
    render(<AdminDashboard initialTab={tab} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(BLOCKED)
    expect(screen.queryByText(/ content$/)).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it.each(['/api/meetings', '/api/members', '/api/vote-rounds'])('blocks when %s fails too', async failing => {
    mockLoads(failing)
    render(<AdminDashboard />)
    expect(await screen.findByRole('alert')).toHaveTextContent(BLOCKED)
  })

  it('goes from a blocked tab to Setup checks', async () => {
    render(<AdminDashboard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Setup checks' }))
    expect(screen.getByText('Setup checks content')).toBeInTheDocument()
    const tab = screen.getByRole('tab', { name: 'Setup checks' })
    expect(tab).toHaveAttribute('aria-selected', 'true')
    expect(tab).toHaveFocus()
  })
})

it('blocks nothing when everything loads', async () => {
  mockLoads()
  render(<AdminDashboard />)
  expect(await screen.findByText('Upcoming content')).toBeInTheDocument()
  expect(screen.queryByText(BLOCKED)).not.toBeInTheDocument()
  vi.unstubAllGlobals()
})
