import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'

const mocks = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), read: vi.fn(), resendKey: vi.fn() }))

vi.mock('./supabase-admin', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('resend', () => ({
  Resend: class {
    constructor(key: string) {
      mocks.resendKey(key)
    }
  },
}))

import { getEmailConfig, getEmailSender } from './email-config'

const saved = {
  resend_api_key: 're_saved',
  from_email: 'bookclub@saved.example',
  reply_to_email: 'organizer@saved.example',
  alert_email: 'alerts@saved.example',
}
const fromEnvironment = {
  apiKey: 're_env',
  from: 'club@env.example',
  replyTo: null,
  alertTo: 'admin@env.example',
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('RESEND_API_KEY', 're_env')
  vi.stubEnv('RESEND_FROM_EMAIL', 'club@env.example')
  vi.stubEnv('RESEND_ADMIN_EMAIL', 'admin@env.example')
  mocks.from.mockReturnValue({ select: mocks.select })
  mocks.select.mockReturnValue({ maybeSingle: mocks.read })
  mocks.read.mockResolvedValue({ data: null, error: null })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('getEmailConfig', () => {
  it('uses the settings saved in the app over the environment variables', async () => {
    mocks.read.mockResolvedValue({ data: saved, error: null })
    expect(await getEmailConfig()).toEqual({
      apiKey: 're_saved',
      from: 'bookclub@saved.example',
      replyTo: 'organizer@saved.example',
      alertTo: 'alerts@saved.example',
    })
    expect(mocks.from).toHaveBeenCalledWith('email_settings')
    for (const column of Object.keys(saved)) expect(mocks.select.mock.calls[0][0]).toContain(column)
  })

  it('uses the environment variables, with no reply address, when nothing is saved', async () => {
    expect(await getEmailConfig()).toEqual(fromEnvironment)
  })

  it('fills in only the settings that are empty', async () => {
    mocks.read.mockResolvedValue({ data: { ...saved, resend_api_key: null, alert_email: '' }, error: null })
    expect(await getEmailConfig()).toMatchObject({
      apiKey: 're_env',
      from: 'bookclub@saved.example',
      alertTo: 'admin@env.example',
    })
  })

  // A club that hasn't run migration_029 yet, or a database that's down.
  it('uses the environment variables when the table is missing or the read throws', async () => {
    mocks.read.mockResolvedValueOnce({ data: null, error: { code: 'PGRST205' } })
    expect(await getEmailConfig()).toEqual(fromEnvironment)
    mocks.read.mockRejectedValueOnce(new Error('fetch failed'))
    expect(await getEmailConfig()).toEqual(fromEnvironment)
  })
})

describe('getEmailSender', () => {
  it('sends with the saved key, from the saved address, with the reply address', async () => {
    mocks.read.mockResolvedValue({ data: saved, error: null })
    const sender = await getEmailSender()
    expect(mocks.resendKey).toHaveBeenCalledWith('re_saved')
    expect(sender?.envelope).toEqual({ from: 'bookclub@saved.example', replyTo: 'organizer@saved.example' })
  })

  it('leaves replyTo off entirely when there is no reply address', async () => {
    expect((await getEmailSender())?.envelope).toEqual({ from: 'club@env.example' })
  })

  it.each(['RESEND_API_KEY', 'RESEND_FROM_EMAIL'])('returns null when %s is missing everywhere', async name => {
    vi.stubEnv(name, '')
    expect(await getEmailSender()).toBeNull()
    expect(mocks.resendKey).not.toHaveBeenCalled()
  })
})

// Code that reads a RESEND_* variable, or builds its own Resend client, ignores
// the settings an organizer saved in the app and drops the reply address.
describe('email settings are only read in one place', () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(entry => {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) return entry === 'mockup' ? [] : sourceFiles(full)
      return /\.tsx?$/.test(full) && !/\.test\.tsx?$/.test(full) ? [full] : []
    })
  }

  it('no other file reads RESEND_* or creates a Resend client', () => {
    const root = process.cwd()
    const offenders = ['app', 'components', 'lib']
      .flatMap(dir => sourceFiles(join(root, dir)))
      .filter(file => /process\.env\.RESEND_|new Resend\(/.test(readFileSync(file, 'utf-8')))
      .map(file => relative(root, file))
    expect(offenders).toEqual(['lib/email-config.ts'])
  })
})
