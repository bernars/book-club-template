// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DoneStep } from './GoodreadsImportFlow'

// Some books can fail while others import. The success page used to say only
// how many were added (#247).
describe('Goodreads import — done step', () => {
  it('says how many books could not be imported, and that re-importing is safe', () => {
    render(<DoneStep imported={12} merged={0} failed={3} onDismiss={() => {}} />)
    expect(screen.getByText('12 books added to your shelf')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      "3 books couldn't be imported. To try them again, run the import again with the same Goodreads file. Books already on your shelf won't be added twice.",
    )
  })

  it('says nothing about failures when every book imported', () => {
    render(<DoneStep imported={12} merged={0} failed={0} onDismiss={() => {}} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
