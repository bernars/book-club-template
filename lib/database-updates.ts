import { readFile } from 'fs/promises'
import { join } from 'path'

/**
 * The SQL for the given database updates, in order, for an admin to run in
 * Supabase. Null if any of them can't be read: part of an update is worse than
 * none. next.config.ts makes sure Vercel includes these files.
 */
export async function readUpdateSql(ids: string[]): Promise<string | null> {
  try {
    const files = await Promise.all(
      [...ids].sort().map(id => readFile(join(process.cwd(), 'supabase', 'migrations', `migration_${id}.sql`), 'utf8')),
    )
    return files.map(f => f.trim()).join('\n\n')
  } catch (error) {
    console.error('Setup checks: could not read the missing database updates:', error)
    return null
  }
}
