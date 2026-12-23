import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { EXPECTED_COLUMNS, EXPECTED_MIGRATIONS, EXPECTED_TABLES } from './expected-tables'

// Locks the runtime list to the schema the CLI script and a fresh install use,
// so adding a table to schema.sql without adding it here (or vice versa) fails
// here rather than shipping a Setup checks tab that reports the wrong tables.
describe('EXPECTED_TABLES', () => {
  it('lists exactly the tables supabase/schema.sql creates', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase', 'schema.sql'), 'utf-8')
    const re = /create table (?:if not exists )?(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?/gi
    const fromSchema = new Set<string>()
    let m: RegExpExecArray | null
    while ((m = re.exec(sql)) !== null) fromSchema.add(m[1])

    expect([...fromSchema].sort()).toEqual([...EXPECTED_TABLES].sort())
  })
})

describe('EXPECTED_COLUMNS', () => {
  it('lists exactly the columns each table has in supabase/schema.sql', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase', 'schema.sql'), 'utf-8')
    const re = /create table (?:if not exists )?(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?\s*\(([\s\S]*?)\n\);/gi
    const fromSchema: Record<string, string[]> = {}
    let m: RegExpExecArray | null
    while ((m = re.exec(sql)) !== null) {
      fromSchema[m[1]] = m[2]
        .split('\n')
        .map(line => line.match(/^\s+"?([a-z_][a-z0-9_]*)"?\s+\S/i)?.[1])
        .filter((col): col is string => !!col && !/^(constraint|primary|unique|foreign|check)$/i.test(col))
        .sort()
    }
    // Columns added after a table is created would be missed by the parse above.
    expect(sql).not.toMatch(/add column/i)

    const expected = Object.fromEntries(Object.entries(EXPECTED_COLUMNS).map(([t, cols]) => [t, [...cols].sort()]))
    expect(expected).toEqual(fromSchema)
  })
})

// Each future database update must be listed, must record itself, and must be
// recorded by schema.sql so a fresh install counts as up to date (#199).
describe('EXPECTED_MIGRATIONS', () => {
  const dir = join(process.cwd(), 'supabase', 'migrations')
  const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort()
  const numberOf = (file: string) => file.match(/^migration_(\d{3})\.sql$/)?.[1]

  it('matches the migration files, which are all named migration_NNN.sql', () => {
    expect(files.map(f => numberOf(f) ?? `badly named: ${f}`)).toEqual([...EXPECTED_MIGRATIONS].sort())
  })

  it.each(files)('%s records its own number in applied_migrations', file => {
    const sql = readFileSync(join(dir, file), 'utf-8')
    const id = numberOf(file)
    expect(sql).toMatch(
      new RegExp(`insert into public\\.applied_migrations \\(id\\) values \\('${id}'\\) on conflict \\(id\\) do nothing`, 'i'),
    )
  })

  it('schema.sql records every update, so a fresh install starts up to date', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase', 'schema.sql'), 'utf-8')
    const insert = sql.match(/insert into public\.applied_migrations \(id\) values([\s\S]*?)on conflict/i)?.[1] ?? ''
    const recorded = [...insert.matchAll(/'(\d{3})'/g)].map(m => m[1]).sort()
    expect(recorded).toEqual([...EXPECTED_MIGRATIONS].sort())
  })
})
