import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { databaseUnavailable } from '@/lib/route-auth'
import { supabaseSecretKey } from '@/lib/supabase-keys'
import { sendSignInEmail } from '@/lib/sign-in-email'

export async function POST(request: Request) {
  const body = await request.json()
  const rawEmail = body?.email

  if (!rawEmail || typeof rawEmail !== 'string') {
    return NextResponse.json({ error: 'Email is required' }, { status: 400 })
  }

  const email = rawEmail.toLowerCase().trim()

  // Membership gate: only emails in the members table can receive a magic link.
  // Use a direct admin client so this query is not affected by RLS policies.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const serviceKey = supabaseSecretKey()!
  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: member, error } = await admin
    .from('members')
    .select('id, name')
    .eq('email', email)
    .eq('is_active', true)
    .maybeSingle()

  // A failed lookup (for example, a paused Supabase project) is not "no such
  // member". Answering 404 told real members they weren't in the club (#222).
  if (error) {
    console.error('Error checking membership for sign-in:', error)
    return databaseUnavailable()
  }

  if (!member) {
    return NextResponse.json(
      { error: 'Email not recognized' },
      { status: 404 }
    )
  }

  // The app emails the link itself when it can (#106).
  const result = await sendSignInEmail({ id: member.id, name: member.name, email })
  if (result === 'sent') return NextResponse.json({ ok: true, sent: true })
  if (result !== 'unavailable') {
    return NextResponse.json({ error: 'Sign-in email limit reached', code: result }, { status: 429 })
  }

  // It can't: email isn't set up, or the send failed. Tell the client to have
  // Supabase send its own link with signInWithOtp, so a problem with the club's
  // email doesn't lock people out.
  // We return the redirectTo so the client can pass it to Supabase Auth,
  // ensuring the PKCE code verifier is stored in the browser (not server cookies).
  const redirectTo = `${new URL(request.url).origin}/auth/callback`
  return NextResponse.json({ ok: true, redirectTo })
}
