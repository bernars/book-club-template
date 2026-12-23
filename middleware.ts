import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { createSupabaseMiddlewareClient } from '@/lib/supabase-server'

export async function middleware(request: NextRequest) {
  try {
    const response = NextResponse.next({ request })
    const supabase = createSupabaseMiddlewareClient(request, response)
    // Refresh session if expired — keeps the user signed in between visits.
    // getUser() is preferred over getSession() as it validates the JWT server-side.
    await supabase.auth.getUser()
    return response
  } catch {
    // Never break the app due to an auth error.
    return NextResponse.next({ request })
  }
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico
     * - Any file with an extension (e.g. .svg, .png, .js, .css)
     */
    '/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|js|css|woff2?)$).*)',
  ],
}
