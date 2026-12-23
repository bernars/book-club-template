import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'

// Server-rendered pages read with supabaseAdmin, which bypasses RLS, and pass
// what they read to client components, whose props are sent to every visitor's
// browser, signed in or not. So these queries must only select what's safe to
// publish (#232). Pages show members by name; emails, auth ids and admin flags
// would sit in the page data, out of sight but readable by anyone.

const source = readFileSync('lib/data-server.ts', 'utf8')

// Every select string passed to supabaseAdmin in this file, flattened.
const selects = [...source.matchAll(/\.select\(\s*([`'])([\s\S]*?)\1/g)].map(m => m[2].replace(/\s+/g, ' '))

describe('server data queries', () => {
  it('are found (guards against this test silently checking nothing)', () => {
    expect(selects.length).toBeGreaterThan(20)
  })

  it('never join a whole member row', () => {
    const fullMemberJoins = selects.filter(s => /members(![a-z_]+)?\(\s*\*\s*\)/.test(s))
    expect(fullMemberJoins).toEqual([])
  })

  // The browser-side queries in lib/data.ts duplicated several of these with
  // whole member rows. The unused copies are gone; this keeps any that remain,
  // or come back, to id and name.
  it('never join a whole member row from the browser either', () => {
    const browserSelects = [...readFileSync('lib/data.ts', 'utf8').matchAll(/\.select\(\s*([`'])([\s\S]*?)\1/g)].map(m => m[2])
    expect(browserSelects.length).toBeGreaterThan(3)
    expect(browserSelects.filter(s => /members(![a-z_]+)?\(\s*\*\s*\)/.test(s))).toEqual([])
  })

  it('join members by id and name only', () => {
    const memberJoins = selects.flatMap(s => [...s.matchAll(/members(?:![a-z_]+)?\(([^)]*)\)/g)].map(m => m[1].trim()))
    expect(memberJoins.length).toBeGreaterThan(0)
    for (const columns of memberJoins) expect(columns).toBe('id, name')
  })

  // Never displayed for anyone but their author, so never sent for anyone else.
  it("don't send shelf notes or read notes", () => {
    const clubShelf = source.match(/const CLUB_SHELF_ENTRY_COLUMNS =\s*'([^']*)'/)
    expect(clubShelf?.[1]).toBeDefined()
    expect(clubShelf![1]).not.toMatch(/personal_note|\*/)
    const interests = selects.filter(s => s.includes('book_interests('))
    expect(interests.length).toBeGreaterThan(0)
    for (const s of interests) expect(s).not.toMatch(/book_interests\(\s*\*/)
    expect(source).not.toMatch(/read_note/)
  })
})
