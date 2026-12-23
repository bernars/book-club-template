// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { parseGoodreadsCSV } from './GoodreadsImportFlow'

const HEADER = 'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies'

function makeCSV(rows: string[]): string {
  return [HEADER, ...rows].join('\n')
}

function row(overrides: Partial<Record<string, string>> = {}): string {
  const defaults: Record<string, string> = {
    'Book Id': '1',
    'Title': 'Pachinko',
    'Author': 'Min Jin Lee',
    'Author l-f': 'Lee, Min Jin',
    'Additional Authors': '',
    'ISBN': '',
    'ISBN13': '',
    'My Rating': '4',
    'Average Rating': '4.2',
    'Publisher': '',
    'Binding': '',
    'Number of Pages': '496',
    'Year Published': '2017',
    'Original Publication Year': '2017',
    'Date Read': '2023/05/15',
    'Date Added': '2023/01/01',
    'Bookshelves': '',
    'Bookshelves with positions': '',
    'Exclusive Shelf': 'read',
    'My Review': '',
    'Spoiler': '',
    'Private Notes': '',
    'Read Count': '1',
    'Owned Copies': '0',
  }
  const merged = { ...defaults, ...overrides }
  return Object.values(merged).map(v => `"${v}"`).join(',')
}

describe('parseGoodreadsCSV', () => {
  it('parses a read book with rating and date', () => {
    const result = parseGoodreadsCSV(makeCSV([row()]))
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      title: 'Pachinko',
      author: 'Min Jin Lee',
      state: 'read',
      rating_tier: 4,
      finished_date: '2023-05-15',
    })
  })

  it('maps currently-reading shelf to currently_reading state', () => {
    const result = parseGoodreadsCSV(makeCSV([row({ 'Exclusive Shelf': 'currently-reading', 'Date Read': '' })]))
    expect(result[0].state).toBe('currently_reading')
  })

  it('maps to-read shelf to want_to_read state', () => {
    const result = parseGoodreadsCSV(makeCSV([row({ 'Exclusive Shelf': 'to-read', 'Date Read': '' })]))
    expect(result[0].state).toBe('want_to_read')
  })

  it('skips rows with unknown shelf values', () => {
    const result = parseGoodreadsCSV(makeCSV([row({ 'Exclusive Shelf': 'did-not-finish' })]))
    expect(result).toHaveLength(0)
  })

  it('treats rating of 0 as null', () => {
    const result = parseGoodreadsCSV(makeCSV([row({ 'My Rating': '0' })]))
    expect(result[0].rating_tier).toBeNull()
  })

  it('sets finished_date to null when Date Read is blank', () => {
    const result = parseGoodreadsCSV(makeCSV([row({ 'Date Read': '' })]))
    expect(result[0].finished_date).toBeNull()
  })

  it('converts date separators from slashes to dashes', () => {
    const result = parseGoodreadsCSV(makeCSV([row({ 'Date Read': '2022/11/04' })]))
    expect(result[0].finished_date).toBe('2022-11-04')
  })

  it('handles titles with commas inside quotes', () => {
    const result = parseGoodreadsCSV(makeCSV([row({ 'Title': 'One, Two, Three' })]))
    expect(result[0].title).toBe('One, Two, Three')
  })

  it('skips rows with empty title', () => {
    const result = parseGoodreadsCSV(makeCSV([row({ 'Title': '' })]))
    expect(result).toHaveLength(0)
  })

  it('returns empty array for a file without the expected headers', () => {
    const result = parseGoodreadsCSV('col1,col2\nval1,val2')
    expect(result).toHaveLength(0)
  })

  it('returns empty array for an empty string', () => {
    expect(parseGoodreadsCSV('')).toHaveLength(0)
  })

  it('parses multiple rows', () => {
    const csv = makeCSV([
      row({ 'Title': 'Book A', 'Exclusive Shelf': 'read' }),
      row({ 'Title': 'Book B', 'Exclusive Shelf': 'to-read', 'My Rating': '0', 'Date Read': '' }),
    ])
    const result = parseGoodreadsCSV(csv)
    expect(result).toHaveLength(2)
    expect(result[0].title).toBe('Book A')
    expect(result[1].title).toBe('Book B')
  })
})
