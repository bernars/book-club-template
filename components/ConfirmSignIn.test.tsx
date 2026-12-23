// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ConfirmSignIn from './ConfirmSignIn'

describe('ConfirmSignIn', () => {
  it('posts the token when the button is selected, and shows that it is working', () => {
    const { container } = render(<ConfirmSignIn tokenHash="abc123" club="Brookside Books" />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Finish signing in to Brookside Books')

    const form = container.querySelector('form')!
    expect(form).toHaveAttribute('method', 'post')
    expect(form).toHaveAttribute('action', '/api/auth/confirm')
    expect(new FormData(form).get('token_hash')).toBe('abc123')

    fireEvent.submit(form)
    expect(screen.getByRole('button')).toBeDisabled()
    expect(screen.getByRole('button')).toHaveTextContent('Signing in…')

    // Restored by the browser's Back button.
    const pageshow = new Event('pageshow')
    Object.defineProperty(pageshow, 'persisted', { value: true })
    fireEvent(window, pageshow)
    expect(screen.getByRole('button')).toBeEnabled()
  })
})
