import { DASHBOARD_WORDS, supabaseDashboardUrl } from '@/lib/supabase-dashboard'

/**
 * A message shown to an admin or organizer. When it tells them to go to their
 * Supabase dashboard (a paused database), those words link to the club's
 * project. Any other message shows as it is.
 */
export default function AdminMessage({ children }: { children: string }) {
  const at = children.indexOf(DASHBOARD_WORDS)
  if (at === -1) return <>{children}</>
  return (
    <>
      {children.slice(0, at)}
      <a href={supabaseDashboardUrl()} target="_blank" rel="noopener noreferrer" className="underline font-medium">
        {DASHBOARD_WORDS}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
      {children.slice(at + DASHBOARD_WORDS.length)}
    </>
  )
}
