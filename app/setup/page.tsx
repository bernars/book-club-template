import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import SetupWizard from '@/components/SetupWizard'
import { trustedAppUrl } from '@/lib/app-url'
import { getClubSettings } from '@/lib/data-server'
import { getWaitingOrganizer, maskEmail } from '@/lib/organizer'
import { supabaseDashboardUrl } from '@/lib/supabase-dashboard'

export const metadata: Metadata = {
  title: 'Set up your book club',
}

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ moved?: string }>
}) {
  const { setup_completed_at } = await getClubSettings()
  const organizer = await getWaitingOrganizer(setup_completed_at)
  if (!organizer) return <SetupWizard />

  // Vercel gives every deployment its own address too. The organizer's first
  // sign-in link only works at the address they asked from, so start them at the
  // app's main one. `moved` keeps a redirect the other way from looping.
  const requestHeaders = await headers()
  const host = requestHeaders.get('host') ?? 'localhost:3000'
  const appUrl = trustedAppUrl()
  if (appUrl && new URL(appUrl).host !== host && !(await searchParams).moved) redirect(`${appUrl}/setup?moved=1`)

  const origin = `${host.startsWith('localhost') ? 'http' : 'https'}://${host}`
  return (
    <SetupWizard
      waiting={{
        maskedEmail: maskEmail(organizer),
        callbackUrl: `${origin}/auth/callback`,
        // The list of addresses that sign-in links may open.
        supabaseSettingsUrl: supabaseDashboardUrl('/auth/url-configuration'),
      }}
    />
  )
}
