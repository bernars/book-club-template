import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { appBaseUrl, trustedAppUrl } from './app-url'

beforeEach(() => {
  for (const name of ['VERCEL_ENV', 'VERCEL_BRANCH_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'NEXT_PUBLIC_APP_URL']) vi.stubEnv(name, '')
})
afterEach(() => vi.unstubAllEnvs())

describe('trustedAppUrl', () => {
  it('uses the configured address, without a trailing slash', () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://club.example/')
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'club.vercel.app')
    expect(trustedAppUrl()).toBe('https://club.example')
  })

  it("falls back to Vercel's production address", () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'club.vercel.app')
    expect(trustedAppUrl()).toBe('https://club.vercel.app')
  })

  // A preview uses the test database, so a link to the live site couldn't work.
  it('never sends a preview sign-in to the live site', () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://club.example')
    expect(trustedAppUrl()).toBeNull()
    vi.stubEnv('VERCEL_BRANCH_URL', 'club-git-branch.vercel.app')
    expect(trustedAppUrl()).toBe('https://club-git-branch.vercel.app')
  })

  it('gives no address in local development, whose settings can name the live site', () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://club.example')
    expect(trustedAppUrl()).toBeNull()
  })

  it('gives no address when none is configured', () => {
    expect(trustedAppUrl()).toBeNull()
  })
})

describe('appBaseUrl', () => {
  // A new club never sets NEXT_PUBLIC_APP_URL, so its emails used to link to localhost.
  it("uses Vercel's address when none is configured", () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'club.vercel.app')
    expect(appBaseUrl()).toBe('https://club.vercel.app')
  })

  it('uses the configured address in local development, or localhost', () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(appBaseUrl()).toBe('http://localhost:3000')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3001')
    expect(appBaseUrl()).toBe('http://localhost:3001')
  })
})
