import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { isCronRequest } from './cron-auth'

function request(headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/vote-cron', { headers })
}

describe('isCronRequest', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 'test-secret'
  })

  afterEach(() => {
    delete process.env.CRON_SECRET
  })

  it('accepts the Bearer header Vercel sends', () => {
    expect(isCronRequest(request({ authorization: 'Bearer test-secret' }))).toBe(true)
  })

  it('rejects a wrong secret, a missing header, and a bare secret without the prefix', () => {
    expect(isCronRequest(request({ authorization: 'Bearer wrong' }))).toBe(false)
    expect(isCronRequest(request())).toBe(false)
    expect(isCronRequest(request({ authorization: 'test-secret' }))).toBe(false)
  })

  // The secret used to travel in the query string, which is how it ended up
  // committed to vercel.json (#174). A URL secret must not authorise anything.
  it('ignores a secret passed in the query string', () => {
    const req = new Request('http://localhost/api/vote-cron?secret=test-secret')
    expect(isCronRequest(req)).toBe(false)
  })

  // Fails closed: an unprotected endpoint that mails the whole club is worse
  // than a broken one.
  it('rejects everything when CRON_SECRET is not configured', () => {
    delete process.env.CRON_SECRET
    expect(isCronRequest(request({ authorization: 'Bearer test-secret' }))).toBe(false)
    expect(isCronRequest(request({ authorization: 'Bearer ' }))).toBe(false)
  })
})
