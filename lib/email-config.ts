import { Resend } from 'resend'
import { supabaseAdmin } from './supabase-admin'

/**
 * The app's email settings (#106). Everything that sends email gets them here,
 * and lib/email-config.test.ts fails if other code reads the RESEND_* variables.
 *
 * Settings saved in the app (the email_settings table) win. Any that's empty
 * falls back to its environment variable, which is how clubs set up before the
 * table existed keep working.
 *
 * Server-side only: this includes the Resend key. Never return it to a browser.
 */
export type EmailConfig = {
  apiKey: string | null
  /** The address the club's emails come from. */
  from: string | null
  /** Where replies go. Has no environment variable: null means no reply address. */
  replyTo: string | null
  /** The organizer's address, for test emails and problem alerts. */
  alertTo: string | null
}

type EmailSettingsRow = {
  resend_api_key: string | null
  from_email: string | null
  reply_to_email: string | null
  alert_email: string | null
}

/** Never throws. If the table can't be read, only the environment variables count. */
async function readSavedSettings(): Promise<EmailSettingsRow | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('email_settings')
      .select('resend_api_key, from_email, reply_to_email, alert_email')
      .maybeSingle()
    if (error) {
      console.error('Email settings could not be read, using environment variables:', error)
      return null
    }
    return data as EmailSettingsRow | null
  } catch (err) {
    console.error('Email settings could not be read, using environment variables:', err)
    return null
  }
}

export async function getEmailConfig(): Promise<EmailConfig> {
  const saved = await readSavedSettings()
  return {
    apiKey: saved?.resend_api_key || process.env.RESEND_API_KEY || null,
    from: saved?.from_email || process.env.RESEND_FROM_EMAIL || null,
    replyTo: saved?.reply_to_email || null,
    alertTo: saved?.alert_email || process.env.RESEND_ADMIN_EMAIL || null,
  }
}

export type EmailSender = {
  resend: Resend
  /** Spread into each message: the from address, and replyTo when there is one. */
  envelope: { from: string; replyTo?: string }
  alertTo: string | null
}

export const EMAIL_NOT_SET_UP = "Email isn't set up"

/** What's needed to send, or null when there's no key or no sending address. */
export async function getEmailSender(): Promise<EmailSender | null> {
  return createEmailSender(await getEmailConfig())
}

/** The same, from given settings: the setup wizard tries a key before saving it. */
export function createEmailSender({ apiKey, from, replyTo, alertTo }: EmailConfig): EmailSender | null {
  if (!apiKey || !from) {
    console.error("Email isn't set up: the Resend key or the sending address is missing")
    return null
  }
  return {
    resend: new Resend(apiKey),
    envelope: replyTo ? { from, replyTo } : { from },
    alertTo,
  }
}

/** Whether the club's Resend key and sending address are both in Vercel's settings. */
export function isEmailSetUpInVercel(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL
}
