// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ReportProblemButton from './ReportProblemButton'
import { useMember } from '@/lib/MemberContext'

vi.mock('@/lib/MemberContext', () => ({ useMember: vi.fn() }))
const signIn = (memberId: string) =>
  vi.mocked(useMember).mockReturnValue({ memberId } as ReturnType<typeof useMember>)
const button = () => screen.queryByRole('button', { name: 'Report a problem' })

describe('ReportProblemButton', () => {
  it('is hidden from visitors when reports go to admins by email', () => {
    signIn('')
    render(<ReportProblemButton membersOnly />)
    expect(button()).not.toBeInTheDocument()
  })

  it("doesn't ask a signed-in member for their name", async () => {
    signIn('member-1')
    render(<ReportProblemButton membersOnly />)
    await userEvent.click(button()!)
    expect(screen.getByLabelText('What went wrong?')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Your name/)).not.toBeInTheDocument()
  })

  it('works for anyone when reports go to GitHub, and asks for a name', async () => {
    signIn('')
    render(<ReportProblemButton membersOnly={false} />)
    await userEvent.click(button()!)
    expect(screen.getByLabelText(/Your name/)).toBeInTheDocument()
  })
})
