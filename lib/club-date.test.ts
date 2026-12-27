import { describe, it, expect } from 'vitest'
import { clubToday } from './club-date'

const at = (time_zone: string | null, iso: string) => clubToday({ time_zone }, new Date(iso))

describe('clubToday', () => {
  // The moment in #306: the server's date (UTC) is already December 24.
  it("gives the club's date, not the server's", () => {
    const moment = '2026-12-24T04:27:00Z'
    expect(at('America/Los_Angeles', moment)).toBe('2026-12-23')
    expect(at('Europe/London', moment)).toBe('2026-12-24')
  })

  it.each([
    ['America/Los_Angeles', '2026-12-24T07:59:00Z', '2026-12-23', '2026-12-24T08:00:00Z', '2026-12-24'],
    ['America/Los_Angeles', '2026-07-02T06:59:00Z', '2026-07-01', '2026-07-02T07:00:00Z', '2026-07-02'],
    ['Asia/Tokyo', '2026-12-31T14:59:00Z', '2026-12-31', '2026-12-31T15:00:00Z', '2027-01-01'],
  ])('changes at midnight in %s', (zone, before, day, after, nextDay) => {
    expect(at(zone, before)).toBe(day)
    expect(at(zone, after)).toBe(nextDay)
  })

  it('uses Pacific time when none is saved, or this computer does not know the saved one', () => {
    expect(at(null, '2026-12-24T04:27:00Z')).toBe('2026-12-23')
    expect(at('Mars/Olympus', '2026-12-24T04:27:00Z')).toBe('2026-12-23')
  })
})
