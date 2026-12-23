import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { classifyUpcoming } from './MeetingsUpcoming'
import type { Meeting } from '@/lib/types'

function meeting(id: string, date: string, status: Meeting['status'] = 'upcoming'): Meeting {
  return {
    id,
    date,
    start_time: null,
    date_changed_at: null,
    book_id: null,
    host_id: null,
    status,
    discussion_notes: null,
    host_notes: null,
    created_at: '2026-01-01',
  }
}

// daysAway inside the module uses the real clock, so freeze it.
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 7, 20)) // 20 Aug 2026, local
})
afterEach(() => vi.useRealTimers())

const TODAY = '2026-08-20'

describe('classifyUpcoming', () => {
  it('excludes a past-dated meeting from every tier — it belongs on the Past tab (#181)', () => {
    const past = meeting('p', '2026-08-01')
    const soon = meeting('n', '2026-09-05')
    const { next, comingUp, later } = classifyUpcoming([past, soon], TODAY)

    expect(next?.id).toBe('n')
    expect([...comingUp, ...later].map(m => m.id)).not.toContain('p')
  })

  it('picks the soonest future meeting as next and the rest as coming-up within ~3 months', () => {
    const meetings = [
      meeting('a', '2026-09-05'),
      meeting('b', '2026-10-03'),
      meeting('c', '2026-11-07'),
    ]
    const { next, comingUp, later } = classifyUpcoming(meetings, TODAY)

    expect(next?.id).toBe('a')
    expect(comingUp.map(m => m.id)).toEqual(['b', 'c']) // both within 92 days
    expect(later).toEqual([])
  })

  it('pushes meetings beyond ~3 months into the later runway', () => {
    const meetings = [
      meeting('a', '2026-09-05'),
      meeting('far', '2027-03-06'),
    ]
    const { comingUp, later } = classifyUpcoming(meetings, TODAY)

    expect(comingUp).toEqual([])
    expect(later.map(m => m.id)).toEqual(['far'])
  })

  it('ignores completed meetings but shows a future cancelled one, flagged, never as next', () => {
    const meetings = [
      meeting('done', '2026-09-05', 'completed'),
      meeting('off', '2026-09-06', 'cancelled'),
      meeting('live', '2026-09-07'),
    ]
    const { next, comingUp, later } = classifyUpcoming(meetings, TODAY)

    // Completed is gone; the cancelled meeting rides along in coming-up; the
    // live one is next.
    expect(next?.id).toBe('live')
    expect(comingUp.map(m => m.id)).toContain('off')
    expect(comingUp.map(m => m.id)).not.toContain('done')
    expect(later).toEqual([])
  })

  it('drops a past-dated cancelled meeting entirely', () => {
    const meetings = [
      meeting('old-off', '2026-08-01', 'cancelled'),
      meeting('live', '2026-09-07'),
    ]
    const { next, comingUp, later } = classifyUpcoming(meetings, TODAY)

    expect(next?.id).toBe('live')
    // A past cancelled meeting isn't shown in any upcoming tier.
    expect([...comingUp, ...later].map(m => m.id)).not.toContain('old-off')
  })

  it('returns a null next when there is no future meeting, and shows no past ones', () => {
    const { next, comingUp, later } = classifyUpcoming([meeting('p', '2026-07-01')], TODAY)
    expect(next).toBeNull()
    expect([...comingUp, ...later]).toEqual([])
  })

  it('orders each tier by date', () => {
    const meetings = [
      meeting('c', '2026-11-07'),
      meeting('a', '2026-09-05'),
      meeting('b', '2026-10-03'),
    ]
    const { next, comingUp } = classifyUpcoming(meetings, TODAY)
    expect(next?.id).toBe('a')
    expect(comingUp.map(m => m.id)).toEqual(['b', 'c'])
  })
})
