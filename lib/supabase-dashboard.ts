/** The words that messages about a paused database use, and that screens turn into a link. */
export const DASHBOARD_WORDS = 'your Supabase dashboard'

/**
 * This club's project in Supabase's dashboard, or a page inside it. Works in the
 * browser and on the server. With no recognizable project address, Supabase
 * asks which project to open.
 */
export function supabaseDashboardUrl(path = ''): string {
  const project = process.env.NEXT_PUBLIC_SUPABASE_URL?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1]
  return `https://supabase.com/dashboard/project/${project ?? '_'}${path}`
}
