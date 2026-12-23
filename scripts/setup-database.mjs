// scripts/setup-database.mjs
//
// Creates a new club's database tables during its first deploy (#106), so the
// organizer never has to run any SQL. `npm run build` runs this first.
//
// It only acts on a production deploy at Vercel, only when Vercel provides a
// database connection, and only when the database has no tables at all. It never
// changes a database that's in use: later updates are still run by hand from
// supabase/migrations/.

import { readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import postgres from 'postgres'

const SCHEMA_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'schema.sql')

/** Any fixed number: it makes two deploys at once take turns. */
const LOCK_ID = 106031

const CONNECTION_ERRORS = ['CONNECT_TIMEOUT', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH']

/** The database to set up, or null when this build shouldn't touch one. */
export function databaseUrl(env) {
  if (env.VERCEL_ENV !== 'production') return null
  const raw = env.POSTGRES_URL_NON_POOLING || env.POSTGRES_URL
  if (!raw) return null
  // The options Vercel's address can end with are for other database tools. This
  // one would pass them to Postgres, which refuses options it doesn't know.
  const url = new URL(raw)
  url.search = ''
  return url.toString()
}

/** Creates the tables if there are none. All of them are created, or none are. */
export async function createTables(sql, schema) {
  return sql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(${LOCK_ID})`
    const tables = await tx`select tablename from pg_catalog.pg_tables where schemaname = 'public'`
    if (tables.length > 0) {
      if (tables.some(t => t.tablename === 'members')) return 'already_set_up'
      throw new Error("This database already has other tables in it, so the app's tables weren't created. The app needs a database of its own.")
    }
    await tx.unsafe(schema)
    return 'created'
  })
}

async function main() {
  const url = databaseUrl(process.env)
  if (!url) {
    console.log('Database setup: skipped. This build has no new database to set up.')
    return
  }
  const sql = postgres(url, { ssl: 'require', max: 1, connect_timeout: 20, prepare: false, onnotice: () => {} })
  try {
    const result = await createTables(sql, readFileSync(SCHEMA_FILE, 'utf-8'))
    console.log(result === 'created' ? 'Database setup: created the tables.' : 'Database setup: the tables are already there.')
  } finally {
    await sql.end({ timeout: 5 })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    // Only the message: the full error can include the connection details.
    console.error(`Database setup failed, so this deploy was stopped: ${err.message}`)
    if (CONNECTION_ERRORS.includes(err.code)) console.error('If your Supabase project is paused, resume it, then redeploy.')
    process.exit(1)
  })
}
