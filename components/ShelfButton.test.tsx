// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { mockGetShelfForMember } = vi.hoisted(() => ({
  mockGetShelfForMember: vi.fn(),
}))

vi.mock('@/lib/MemberContext', () => ({
  useMember: () => ({ memberId: 'member-1' }),
}))

vi.mock('@/lib/data', () => ({
  getShelfForMember: mockGetShelfForMember,
}))

import ShelfButton from './ShelfButton'

beforeEach(() => {
  vi.clearAllMocks()
  global.fetch = vi.fn() as typeof fetch
})

describe('ShelfButton — not on shelf', () => {
  beforeEach(() => {
    mockGetShelfForMember.mockResolvedValue([])
  })

  it('shows "Add to my shelf" when the book is not on the shelf', async () => {
    render(<ShelfButton bookId="book-1" />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Add to my shelf/i })).toBeDefined())
  })

  it('adds the entry and hides the button on success', async () => {
    vi.mocked(global.fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ entry: { id: 'entry-new' } }),
    } as Response)
    render(<ShelfButton bookId="book-1" />)
    await waitFor(() => screen.getByRole('button', { name: /Add to my shelf/i }))
    await userEvent.click(screen.getByRole('button', { name: /Add to my shelf/i }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Add to my shelf/i })).toBeNull())
  })

  it('shows an inline error when the POST fails', async () => {
    vi.mocked(global.fetch).mockResolvedValue({ ok: false } as Response)
    render(<ShelfButton bookId="book-1" />)
    await waitFor(() => screen.getByRole('button', { name: /Add to my shelf/i }))
    await userEvent.click(screen.getByRole('button', { name: /Add to my shelf/i }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeDefined())
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong')
  })
})

describe('ShelfButton — already on shelf', () => {
  beforeEach(() => {
    mockGetShelfForMember.mockResolvedValue([{ id: 'entry-1' }])
  })

  it('shows "On your shelf" with an Undo button', async () => {
    render(<ShelfButton bookId="book-1" />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Undo/i })).toBeDefined())
  })

  it('removes the entry on Undo success', async () => {
    vi.mocked(global.fetch).mockResolvedValue({ ok: true } as Response)
    render(<ShelfButton bookId="book-1" />)
    await waitFor(() => screen.getByRole('button', { name: /Undo/i }))
    await userEvent.click(screen.getByRole('button', { name: /Undo/i }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Undo/i })).toBeNull())
  })

  it('shows an inline error when the DELETE fails', async () => {
    vi.mocked(global.fetch).mockResolvedValue({ ok: false } as Response)
    render(<ShelfButton bookId="book-1" />)
    await waitFor(() => screen.getByRole('button', { name: /Undo/i }))
    await userEvent.click(screen.getByRole('button', { name: /Undo/i }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeDefined())
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong')
  })
})
