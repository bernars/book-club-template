import { describe, it, expect, vi } from 'vitest'
import { createTables, databaseUrl } from './setup-database.mjs'

const URL_IN = 'postgres://u:p@db.example.com:5432/postgres?sslmode=require&supa=base-pooler.x'

describe('databaseUrl', () => {
  it('gives the address without the options other tools use', () => {
    expect(databaseUrl({ VERCEL_ENV: 'production', POSTGRES_URL_NON_POOLING: URL_IN })).toBe(
      'postgres://u:p@db.example.com:5432/postgres',
    )
    expect(databaseUrl({ VERCEL_ENV: 'production', POSTGRES_URL: URL_IN })).not.toBeNull()
  })

  // Previews, local builds, and clubs that added their keys by hand.
  it.each([
    [{ VERCEL_ENV: 'preview', POSTGRES_URL_NON_POOLING: URL_IN }],
    [{ POSTGRES_URL_NON_POOLING: URL_IN }],
    [{ VERCEL_ENV: 'production' }],
  ])('leaves the database alone for %o', env => expect(databaseUrl(env)).toBeNull())
})

describe('createTables', () => {
  function fakeDatabase(tables: string[]) {
    const unsafe = vi.fn()
    const tx = Object.assign(
      async (strings: TemplateStringsArray) =>
        strings.join('').includes('pg_tables') ? tables.map(tablename => ({ tablename })) : [],
      { unsafe },
    )
    return { sql: { begin: (work: (t: typeof tx) => unknown) => work(tx) }, unsafe }
  }

  it('creates the tables in an empty database', async () => {
    const { sql, unsafe } = fakeDatabase([])
    expect(await createTables(sql, 'SCHEMA')).toBe('created')
    expect(unsafe).toHaveBeenCalledWith('SCHEMA')
  })

  it("never touches a club's existing database", async () => {
    const { sql, unsafe } = fakeDatabase(['books', 'members'])
    expect(await createTables(sql, 'SCHEMA')).toBe('already_set_up')
    expect(unsafe).not.toHaveBeenCalled()
  })

  it("stops when the database holds something else's tables", async () => {
    const { sql, unsafe } = fakeDatabase(['invoices'])
    await expect(createTables(sql, 'SCHEMA')).rejects.toThrow('already has other tables')
    expect(unsafe).not.toHaveBeenCalled()
  })
})
