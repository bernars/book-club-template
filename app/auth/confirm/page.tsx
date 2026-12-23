import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import ConfirmSignIn from '@/components/ConfirmSignIn'
import { getClubSettings } from '@/lib/data-server'
import { clubName } from '@/lib/utils'

export const metadata: Metadata = {
  title: 'Finish signing in',
  robots: { index: false },
}

/** Where the link in the app's sign-in email lands (#106). */
export default async function ConfirmSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string | string[] }>
}) {
  const { token_hash: tokenHash } = await searchParams
  if (typeof tokenHash !== 'string' || !tokenHash) redirect('/?auth_error=1')
  return <ConfirmSignIn tokenHash={tokenHash} club={clubName(await getClubSettings())} />
}
