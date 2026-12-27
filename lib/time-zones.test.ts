import { describe, it, expect } from 'vitest'
import { timeZoneGroups, timeZoneLabel } from './time-zones'

describe('time zone choices', () => {
  it('names each zone and a place in it', () => {
    expect(timeZoneLabel('America/Los_Angeles')).toBe('Pacific Time (Los Angeles)')
    expect(timeZoneLabel('America/Indiana/Knox')).toBe('Central Time (Knox, Indiana)')
  })

  it('groups them by region', () => {
    const groups = timeZoneGroups(null)
    const americas = groups.find(g => g.region === 'Americas')
    expect(americas?.options).toContainEqual({ value: 'America/New_York', label: 'Eastern Time (New York)' })
    expect(groups.map(g => g.region)).toContain('Europe')
  })

  it('keeps a saved zone the browser does not list, even one it does not know', () => {
    const values = (current: string) => timeZoneGroups(current).flatMap(g => g.options).filter(o => o.value === current)
    expect(values('US/Pacific')).toHaveLength(1)
    expect(values('Mars/Olympus')).toEqual([{ value: 'Mars/Olympus', label: 'Mars/Olympus' }])
  })
})
