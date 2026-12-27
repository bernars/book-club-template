'use client'

import {
  MEETING_ORDINALS,
  MEETING_INTERVALS,
  WEEKDAY_NAMES,
  formatShortDate,
  nthWeekdayOfMonth,
  isMeetingMonth,
  type MeetingOrdinal,
} from '@/lib/utils'
import type { ClubSettings } from '@/lib/types'

/**
 * The meeting-schedule editor: the schedule as a sentence with inline dropdowns,
 * plus a preview of the dates it produces. Shared by Admin Settings and the
 * setup wizard (#216).
 */

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export const selectStyle = {
  display: 'inline-block',
  verticalAlign: 'middle',
  margin: '0 0.15rem',
  border: '1px solid var(--border)',
  backgroundColor: 'var(--background)',
  color: 'var(--foreground)',
  borderRadius: '0.5rem',
  padding: '0.25rem 0.5rem',
  minHeight: '44px',
}

type ScheduleFields = Pick<
  ClubSettings,
  | 'meeting_ordinal'
  | 'meeting_weekday'
  | 'meeting_interval_months'
  | 'meeting_anchor_month'
  | 'runway_months'
>

type Props = {
  value: ScheduleFields
  /** Called with just the field that changed. */
  onChange: (patch: Partial<ScheduleFields>) => void
  /** Show the "Keep N months scheduled ahead" control (Settings only). */
  showRunway: boolean
  previewLabel: string
  previewCount: number
  /** Text size class for the schedule sentence. */
  textClassName?: string
}

export default function ScheduleEditor({
  value,
  onChange,
  showRunway,
  previewLabel,
  previewCount,
  textClassName = 'text-sm',
}: Props) {
  const { meeting_ordinal, meeting_weekday, meeting_interval_months, meeting_anchor_month, runway_months } =
    value

  // Uses the real generator, so the preview is exactly what would be created.
  const now = new Date()
  const preview: string[] = []
  for (let i = 1; i <= runway_months && preview.length < previewCount; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1)
    if (!isMeetingMonth(d.getFullYear(), d.getMonth(), meeting_anchor_month, meeting_interval_months)) continue
    preview.push(nthWeekdayOfMonth(d.getFullYear(), d.getMonth(), meeting_ordinal, meeting_weekday))
  }
  const meetingsInRunway = Math.floor(runway_months / meeting_interval_months)
  const showAnchor = meeting_interval_months > 1

  // Each dropdown is kept on one line with the words around it, so a narrow
  // screen breaks the sentence between phrases and the closing period can't
  // end up alone on its own line.
  return (
    <>
      <p className={textClassName} style={{ lineHeight: '2.6' }}>
        The club meets{' '}
        <span className="whitespace-nowrap">
          the{' '}
          <label htmlFor="ordinal" className="sr-only">Which occurrence in the month</label>
          <select
            id="ordinal"
            value={meeting_ordinal}
            onChange={e => onChange({ meeting_ordinal: e.target.value as MeetingOrdinal })}
            className={textClassName}
            style={selectStyle}
          >
            {MEETING_ORDINALS.map(o => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        </span>{' '}
        <span className="whitespace-nowrap">
          <label htmlFor="weekday" className="sr-only">Day of the week</label>
          <select
            id="weekday"
            value={meeting_weekday}
            onChange={e => onChange({ meeting_weekday: Number(e.target.value) })}
            className={textClassName}
            style={selectStyle}
          >
            {WEEKDAY_NAMES.map((name, i) => (
              <option key={name} value={i}>{name}</option>
            ))}
          </select>
        </span>{' '}
        <span className="whitespace-nowrap">
          of every{' '}
          <label htmlFor="interval" className="sr-only">How often the club meets</label>
          <select
            id="interval"
            value={meeting_interval_months}
            onChange={e => onChange({ meeting_interval_months: Number(e.target.value) })}
            className={textClassName}
            style={selectStyle}
          >
            {MEETING_INTERVALS.map(n => (
              <option key={n} value={n}>{n === 1 ? 'month' : `${n} months`}</option>
            ))}
          </select>
          {showAnchor ? ',' : '.'}
        </span>
        {showAnchor && (
          <>
            {' '}
            <span className="whitespace-nowrap">
              starting in{' '}
              <label htmlFor="anchor" className="sr-only">Which month the pattern starts from</label>
              <select
                id="anchor"
                value={meeting_anchor_month}
                onChange={e => onChange({ meeting_anchor_month: Number(e.target.value) })}
                className={textClassName}
                style={selectStyle}
              >
                {MONTH_NAMES.map((m, i) => (
                  <option key={m} value={i}>{m}</option>
                ))}
              </select>
              .
            </span>
          </>
        )}
      </p>

      {showRunway && (
        <p className={textClassName} style={{ lineHeight: '2.6' }}>
          Keep{' '}
          <span className="whitespace-nowrap">
            <label htmlFor="runway" className="sr-only">Months scheduled ahead</label>
            <select
              id="runway"
              value={runway_months}
              onChange={e => onChange({ runway_months: Number(e.target.value) })}
              className={textClassName}
              style={selectStyle}
            >
              {[3, 6, 12, 18, 24].map(n => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>{' '}
            months
          </span>{' '}
          scheduled ahead
          {showAnchor && `, about ${meetingsInRunway} meetings`}.
        </p>
      )}

      <div
        className="rounded-lg p-3 text-sm"
        style={{ backgroundColor: 'var(--background)', border: '1px solid var(--border)' }}
      >
        <p className="text-xs uppercase tracking-widest mb-1" style={{ color: 'var(--muted)' }}>
          {previewLabel}
        </p>
        <p>{preview.map(d => formatShortDate(d)).join(' · ')}</p>
      </div>
    </>
  )
}
