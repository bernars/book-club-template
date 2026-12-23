// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockGetDiscussionQuestions, mockMemberId, mockMemberName } = vi.hoisted(() => {
  const mockGetDiscussionQuestions = vi.fn()
  const mockMemberId = vi.fn(() => 'member-1')
  const mockMemberName = vi.fn(() => 'Maya')
  return { mockGetDiscussionQuestions, mockMemberId, mockMemberName }
})

vi.mock('@/lib/data', () => ({
  getDiscussionQuestions: mockGetDiscussionQuestions,
}))

vi.mock('@/lib/MemberContext', () => ({
  useMember: () => ({ memberId: mockMemberId(), memberName: mockMemberName(), isLoadingAuth: false }),
}))

// Admin check always returns false by default
const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

// isQuestionsClosed: open by default
vi.mock('@/lib/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/utils')>()
  return { ...actual, isQuestionsClosed: vi.fn(() => false) }
})

import DiscussionQuestions from './DiscussionQuestions'
import { isQuestionsClosed } from '@/lib/utils'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeQuestion(overrides: Partial<{
  id: string
  meeting_id: string
  question_text: string
  asked_by: string
  created_at: string
  asker_name: string
  upvote_count: number
  upvoted_by_me: boolean
}> = {}) {
  return {
    id: 'q-1',
    meeting_id: 'meeting-1',
    question_text: 'What did you think of the ending?',
    asked_by: 'member-2',
    created_at: '2026-04-04T12:00:00Z',
    asker_name: 'Ines',
    upvote_count: 0,
    upvoted_by_me: false,
    ...overrides,
  }
}

const defaultProps = { meetingId: 'meeting-1', meetingDate: '2026-04-04' }

// ── Helpers ───────────────────────────────────────────────────────────────────

function setupAdminFetch(isAdmin = false) {
  mockFetch.mockImplementation((url: string) => {
    if (url === '/api/admin/check') {
      return Promise.resolve({ json: () => Promise.resolve({ isAdmin }) })
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
  })
}

// ── Tests ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks()
  mockGetDiscussionQuestions.mockResolvedValue([])
  mockMemberId.mockReturnValue('member-1')
  mockMemberName.mockReturnValue('Maya')
  vi.mocked(isQuestionsClosed).mockReturnValue(false)
  setupAdminFetch(false)
})

describe('DiscussionQuestions — rendering', () => {
  it('renders the section heading', async () => {
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /discussion questions/i })).toBeInTheDocument()
    })
  })

  it('renders a list of questions', async () => {
    mockGetDiscussionQuestions.mockResolvedValue([
      makeQuestion({ id: 'q-1', question_text: 'First question', asker_name: 'Maya', upvote_count: 2 }),
      makeQuestion({ id: 'q-2', question_text: 'Second question', asker_name: 'Ines', upvote_count: 1 }),
    ])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('First question')).toBeInTheDocument()
      expect(screen.getByText('Second question')).toBeInTheDocument()
    })
  })

  it('shows asker attribution', async () => {
    mockGetDiscussionQuestions.mockResolvedValue([
      makeQuestion({ asker_name: 'Ines' }),
    ])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('Asked by Ines')).toBeInTheDocument()
    })
  })

  it('shows add form when open and member is identified', async () => {
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /add question/i })).toBeInTheDocument()
    })
  })
})

describe('DiscussionQuestions — closed state', () => {
  it('hides add form when questions are closed', async () => {
    vi.mocked(isQuestionsClosed).mockReturnValue(true)
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /add question/i })).not.toBeInTheDocument()
    })
  })

  it('shows no-questions message when closed and empty', async () => {
    vi.mocked(isQuestionsClosed).mockReturnValue(true)
    mockGetDiscussionQuestions.mockResolvedValue([])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText(/no questions were submitted/i)).toBeInTheDocument()
    })
  })

  it('hides edit button when closed', async () => {
    vi.mocked(isQuestionsClosed).mockReturnValue(true)
    mockGetDiscussionQuestions.mockResolvedValue([
      makeQuestion({ asked_by: 'member-1' }), // current user's question
    ])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /edit your question/i })).not.toBeInTheDocument()
    })
  })
})

describe('DiscussionQuestions — upvoting', () => {
  // The server sends no count when it couldn't read one after saving (#245).
  it('adjusts the shown count by one when the server sends no count', async () => {
    mockGetDiscussionQuestions.mockResolvedValue([makeQuestion({ upvote_count: 3 })])
    mockFetch.mockImplementation((url: string) =>
      url === '/api/admin/check'
        ? Promise.resolve({ json: () => Promise.resolve({ isAdmin: false }) })
        : Promise.resolve({ ok: true, json: () => Promise.resolve({ upvoted: true, upvote_count: null }) }),
    )
    render(<DiscussionQuestions {...defaultProps} />)
    await userEvent.click(await screen.findByRole('button', { name: /upvote question by Ines/i }))
    expect(await screen.findByText('▲ 4')).toBeInTheDocument()
  })

  it('shows upvote button with count', async () => {
    mockGetDiscussionQuestions.mockResolvedValue([
      makeQuestion({ upvote_count: 3 }),
    ])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /upvote question by Ines/i })).toBeInTheDocument()
      expect(screen.getByText('▲ 3')).toBeInTheDocument()
    })
  })

  it('marks upvote button as pressed when already upvoted', async () => {
    mockGetDiscussionQuestions.mockResolvedValue([
      makeQuestion({ upvoted_by_me: true, upvote_count: 1 }),
    ])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      const btn = screen.getByRole('button', { name: /remove upvote/i })
      expect(btn).toHaveAttribute('aria-pressed', 'true')
    })
  })

  it('disables upvote button on own question', async () => {
    mockGetDiscussionQuestions.mockResolvedValue([
      makeQuestion({ asked_by: 'member-1', asker_name: 'Maya' }), // current user
    ])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      const btn = screen.getByRole('button', { name: /cannot upvote your own/i })
      expect(btn).toBeDisabled()
    })
  })
})

describe('DiscussionQuestions — edit', () => {
  it('shows edit button only for current user\'s questions', async () => {
    mockGetDiscussionQuestions.mockResolvedValue([
      makeQuestion({ id: 'q-1', asked_by: 'member-1', asker_name: 'Maya' }),
      makeQuestion({ id: 'q-2', asked_by: 'member-2', asker_name: 'Ines' }),
    ])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /edit your question/i })).toHaveLength(1)
    })
  })

  it('shows inline edit form when edit is clicked', async () => {
    const user = userEvent.setup()
    mockGetDiscussionQuestions.mockResolvedValue([
      makeQuestion({ asked_by: 'member-1', asker_name: 'Maya' }),
    ])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => screen.getByRole('button', { name: /edit your question/i }))
    await user.click(screen.getByRole('button', { name: /edit your question/i }))
    expect(screen.getByLabelText(/edit your question/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument()
  })

  it('cancels edit and restores original text', async () => {
    const user = userEvent.setup()
    mockGetDiscussionQuestions.mockResolvedValue([
      makeQuestion({ asked_by: 'member-1', asker_name: 'Maya', question_text: 'Original question?' }),
    ])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => screen.getByRole('button', { name: /edit your question/i }))
    await user.click(screen.getByRole('button', { name: /edit your question/i }))
    await user.click(screen.getByRole('button', { name: /cancel/i }))
    expect(screen.getByText('Original question?')).toBeInTheDocument()
    // The edit textarea (role=textbox) should be gone after cancel
    expect(screen.queryByRole('textbox', { name: /edit your question/i })).not.toBeInTheDocument()
  })
})

describe('DiscussionQuestions — adding', () => {
  it('add button is disabled when textarea is empty', async () => {
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /add question/i })).toBeDisabled()
    })
  })

  it('shows prompt when no member is identified', async () => {
    mockMemberId.mockReturnValue(null as unknown as string)
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText(/sign in to add a discussion question/i)).toBeInTheDocument()
    })
  })
})

describe('DiscussionQuestions — admin', () => {
  it('shows delete button for admin', async () => {
    setupAdminFetch(true)
    mockGetDiscussionQuestions.mockResolvedValue([makeQuestion()])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /delete question by Ines/i })).toBeInTheDocument()
    })
  })

  it('hides delete button for non-admin', async () => {
    mockGetDiscussionQuestions.mockResolvedValue([makeQuestion()])
    render(<DiscussionQuestions {...defaultProps} />)
    await waitFor(() => screen.getByText('What did you think of the ending?'))
    expect(screen.queryByRole('button', { name: /delete question/i })).not.toBeInTheDocument()
  })
})

// Upvote and admin delete used to fail silently, and add/edit showed server
// text. Each now shows its approved wording under the question (#247).
describe('DiscussionQuestions — failures (#247)', () => {
  function failing(url: string, status: number, body: unknown, isAdmin = false) {
    mockFetch.mockImplementation((u: string) => {
      if (u === '/api/admin/check') return Promise.resolve({ json: () => Promise.resolve({ isAdmin }) })
      if (u === url) return Promise.resolve({ ok: false, status, json: () => Promise.resolve(body) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
  }

  it('says an upvote did not go through, instead of failing silently', async () => {
    mockGetDiscussionQuestions.mockResolvedValue([makeQuestion({ id: 'q1', asked_by: 'member-2', asker_name: 'Sam' })])
    failing('/api/questions/q1/upvote', 500, { error: 'Failed to add upvote' })
    render(<DiscussionQuestions {...defaultProps} />)
    await userEvent.click(await screen.findByRole('button', { name: /Upvote question by Sam/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Your upvote didn't go through, so the count hasn't changed. Select ▲ again.",
    )
  })

  it('says a delete did not go through, instead of failing silently', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    mockGetDiscussionQuestions.mockResolvedValue([makeQuestion({ id: 'q1', asked_by: 'member-2', asker_name: 'Sam' })])
    failing('/api/questions/q1', 500, { error: 'Failed to delete question' }, true)
    render(<DiscussionQuestions {...defaultProps} />)
    await userEvent.click(await screen.findByRole('button', { name: /Delete question by Sam/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent("The question wasn't deleted, so it's still here. Select × again.")
  })

  it('says questions have closed when adding after the window, not the server text', async () => {
    failing('/api/meetings/meeting-1/questions', 400, {
      error: 'Question window has closed for this meeting',
      code: 'question_window_closed',
    })
    render(<DiscussionQuestions {...defaultProps} />)
    await userEvent.type(screen.getByRole('textbox', { name: /Add a question for the group/i }), 'Why?')
    await userEvent.click(screen.getByRole('button', { name: 'Add question' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Questions for this meeting have closed, so yours wasn't added.")
  })
})
