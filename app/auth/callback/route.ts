import type { NextRequest } from 'next/server'
import { completeSignIn, signInFailed } from '@/lib/complete-sign-in'

// Where the links in Supabase's own sign-in emails land. The links the app
// emails itself open /auth/confirm instead (#106).
export async function GET(request: NextRequest) {
  const code = new URL(request.url).searchParams.get('code')
  if (!code) return signInFailed(request, '1')
  return completeSignIn(request, auth => auth.exchangeCodeForSession(code))
}
