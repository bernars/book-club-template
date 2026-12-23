// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import JoinPage from './page'

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({ get: () => 'code123' }),
}))

afterEach(() => vi.restoreAllMocks())

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Dev Okonkwo' } })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'dev@example.com' } })
  fireEvent.click(screen.getByRole('button', { name: /request to join/i }))
}

describe('JoinPage', () => {
  it('submits name, email, and the link code, then shows a confirmation', async () => {
    const fetchMock = vi.fn((_url: string | URL | Request, _opts?: RequestInit) =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) } as Response),
    )
    vi.stubGlobal('fetch', fetchMock)

    render(<JoinPage />)
    fillAndSubmit()

    await waitFor(() => expect(screen.getByText(/on the list/i)).toBeInTheDocument())

    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)
    expect(body).toEqual({ name: 'Dev Okonkwo', email: 'dev@example.com', code: 'code123' })
  })

  it('shows the server error and stays on the form when the request is rejected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'This join link is not valid.', code: 'join_link_invalid' }) } as Response),
      ),
    )

    render(<JoinPage />)
    fillAndSubmit()

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('This join link is not valid.'))
    expect(screen.queryByText(/on the list/i)).not.toBeInTheDocument()
  })
})
