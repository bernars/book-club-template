// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import SetupRedirect, { resetSetupShownForTests } from './SetupRedirect'

const { mockUseMember, mockUseClubSettings, mockReplace, mockPathname } = vi.hoisted(() => ({
  mockUseMember: vi.fn(),
  mockUseClubSettings: vi.fn(),
  mockReplace: vi.fn(),
  mockPathname: vi.fn(),
}))

vi.mock('@/lib/MemberContext', () => ({ useMember: mockUseMember }))
vi.mock('@/lib/ClubSettingsContext', () => ({ useClubSettings: mockUseClubSettings }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: mockPathname,
}))

beforeEach(() => {
  vi.clearAllMocks()
  resetSetupShownForTests()
  sessionStorage.clear()
  mockUseMember.mockReturnValue({ isAdmin: true, isLoadingAuth: false })
  mockUseClubSettings.mockReturnValue({ setup_completed_at: null })
  mockPathname.mockReturnValue('/')
})

afterEach(() => vi.restoreAllMocks())

describe('SetupRedirect', () => {
  it('sends an admin to the setup wizard while setup is unfinished', () => {
    render(<SetupRedirect />)
    expect(mockReplace).toHaveBeenCalledWith('/setup')
  })

  it.each([
    ['setup is already finished', () => mockUseClubSettings.mockReturnValue({ setup_completed_at: '2026-10-04T00:00:00Z' })],
    ['the person is not an admin', () => mockUseMember.mockReturnValue({ isAdmin: false, isLoadingAuth: false })],
    ['sign-in is still being checked', () => mockUseMember.mockReturnValue({ isAdmin: false, isLoadingAuth: true })],
    ['they are already on the setup page', () => mockPathname.mockReturnValue('/setup')],
  ])('does not redirect when %s', (_label, arrange) => {
    arrange()
    render(<SetupRedirect />)
    expect(mockReplace).not.toHaveBeenCalled()
  })

  // "Save and come back later" lands on the home page; redirecting again would
  // bounce the organizer straight back into the wizard.
  // Until the organizer signs in, there's nothing else to see (#106).
  it('sends a signed-out visitor to setup while the club waits for its organizer, every time', () => {
    mockUseMember.mockReturnValue({ isAdmin: false, isLoadingAuth: false })
    render(<SetupRedirect waitingForOrganizer />)
    cleanup()
    render(<SetupRedirect waitingForOrganizer />)
    expect(mockReplace).toHaveBeenCalledTimes(2)
    expect(mockReplace).toHaveBeenCalledWith('/setup')
  })

  it.each(['/setup', '/auth/confirm'])('leaves a signed-out visitor on %s', path => {
    mockUseMember.mockReturnValue({ isAdmin: false, isLoadingAuth: false })
    mockPathname.mockReturnValue(path)
    render(<SetupRedirect waitingForOrganizer />)
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('redirects only once per visit', () => {
    render(<SetupRedirect />)
    cleanup()
    render(<SetupRedirect />)
    expect(mockReplace).toHaveBeenCalledTimes(1)
  })

  // If storage were the only record, a blocked write would redirect on every
  // page and trap the organizer in the wizard.
  it('still redirects only once when browser storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    render(<SetupRedirect />)
    cleanup()
    render(<SetupRedirect />)
    expect(mockReplace).toHaveBeenCalledTimes(1)
  })
})
