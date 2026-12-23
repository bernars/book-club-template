import { describe, it, expect } from 'vitest'
import { failureMessage, ERROR_CODES, DATABASE_UNAVAILABLE } from './shared-messages'

describe('failureMessage (#247)', () => {
  const fallback = "Your notes weren't saved. What you typed is still there, so select Save again."

  it('shows the shared outage message the server sent', () => {
    const body = { error: DATABASE_UNAVAILABLE.member, code: ERROR_CODES.databaseUnavailable }
    expect(failureMessage(body, fallback)).toBe(DATABASE_UNAVAILABLE.member)
  })

  it("shows the screen's wording for a labeled rule", () => {
    const body = { error: 'Only the host can edit food notes', code: ERROR_CODES.notHost }
    expect(failureMessage(body, fallback, { [ERROR_CODES.notHost]: "You're no longer this meeting's host." }))
      .toBe("You're no longer this meeting's host.")
  })

  it('never shows unlabeled server text, falling back instead', () => {
    expect(failureMessage({ error: 'tagId is required' }, fallback)).toBe(fallback)
    expect(failureMessage({ error: 'Not authorized', code: ERROR_CODES.notHost }, fallback)).toBe(fallback)
    expect(failureMessage(null, fallback)).toBe(fallback)
  })
})
