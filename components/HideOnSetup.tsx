'use client'

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'

/**
 * Hides app-wide chrome (navigation, banners, the report-a-problem button) on
 * the full-screen setup wizard (#216) and the page a sign-in email opens (#106).
 * On that page the menu's own Sign in button would compete with the page's, and
 * a problem report would include the address, which holds the sign-in token. Not rendering it is the point: covering
 * it visually would still leave it in the page for screen readers and keyboard
 * users.
 */
export default function HideOnSetup({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  if (pathname?.startsWith('/setup') || pathname === '/auth/confirm') return null
  return <>{children}</>
}
