// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ReadStatus from './ReadStatus'
import type { ReadStatusMember } from './ReadStatus'

vi.mock('next/link', () => ({
  default: ({ href, children, onClick }: { href: string; children: React.ReactNode; onClick?: () => void }) => (
    <a href={href} onClick={onClick}>{children}</a>
  ),
}))

const maya: ReadStatusMember = { id: 'maya-id', name: 'Maya' }
const tess: ReadStatusMember = { id: 'tess-id', name: 'Tess' }
const nora: ReadStatusMember = { id: 'nora-id', name: 'Nora' }
const ines: ReadStatusMember = { id: 'ines-id', name: 'Ines' }

describe('ReadStatus — renders nothing when empty', () => {
  it('returns null for an empty members list', () => {
    const { container } = render(
      <ReadStatus members={[]} singular="has read this" plural="have read this" />
    )
    expect(container.firstChild).toBeNull()
  })
})

describe('ReadStatus — 1 member', () => {
  it('uses singular verb and renders the member name as a link', () => {
    render(<ReadStatus members={[maya]} singular="has read this" plural="have read this" />)
    expect(screen.getByText('Maya')).toBeInTheDocument()
    expect(screen.getByText('Maya').closest('a')).toHaveAttribute('href', '/members/maya-id')
    expect(screen.getByText('has read this')).toBeInTheDocument()
  })
})

describe('ReadStatus — 2 members', () => {
  it('uses plural verb and joins names with "and"', () => {
    render(<ReadStatus members={[maya, tess]} singular="has read this" plural="have read this" />)
    expect(screen.getByText('Maya')).toBeInTheDocument()
    expect(screen.getByText('Tess')).toBeInTheDocument()
    expect(screen.getByText('have read this')).toBeInTheDocument()
  })
})

describe('ReadStatus — 3+ members', () => {
  it('shows first two names and an overflow button', () => {
    render(
      <ReadStatus
        members={[maya, tess, nora, ines]}
        singular="has read this"
        plural="have read this"
      />
    )
    expect(screen.getByText('Maya')).toBeInTheDocument()
    expect(screen.getByText('Tess')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /2 others/i })).toBeInTheDocument()
    expect(screen.queryByText('Nora')).not.toBeInTheDocument()
    expect(screen.queryByText('Ines')).not.toBeInTheDocument()
  })

  it('uses "other" (singular) when overflow is exactly 1', () => {
    render(
      <ReadStatus members={[maya, tess, nora]} singular="has read this" plural="have read this" />
    )
    expect(screen.getByRole('button', { name: /1 other/i })).toBeInTheDocument()
  })

  it('opens modal with all member names when overflow button is clicked', async () => {
    render(
      <ReadStatus
        members={[maya, tess, nora, ines]}
        singular="has read this"
        plural="have read this"
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /2 others/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getAllByText('Maya').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Tess').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Nora')).toBeInTheDocument()
    expect(screen.getByText('Ines')).toBeInTheDocument()
  })

  it('closes modal when close button is clicked', async () => {
    render(
      <ReadStatus
        members={[maya, tess, nora]}
        singular="has read this"
        plural="have read this"
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /1 other/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /close/i }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('ReadStatus — bookHref', () => {
  it('renders the verb phrase as a link when bookHref is provided', () => {
    render(
      <ReadStatus
        members={[maya]}
        singular="has read this"
        plural="have read this"
        bookHref="/books/book-1"
      />
    )
    const verbLink = screen.getByText('has read this').closest('a')
    expect(verbLink).toHaveAttribute('href', '/books/book-1')
  })

  it('renders the verb phrase as plain text when bookHref is omitted', () => {
    render(<ReadStatus members={[maya]} singular="has read this" plural="have read this" />)
    const verbEl = screen.getByText('has read this')
    expect(verbEl.tagName).toBe('SPAN')
  })
})
