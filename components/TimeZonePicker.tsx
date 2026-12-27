'use client'

import { useMemo } from 'react'
import { timeZoneGroups } from '@/lib/time-zones'
import { selectStyle } from './ScheduleEditor'

/**
 * "The club's time zone is [...]." Shared by Admin Settings and the setup
 * wizard, like ScheduleEditor (#313). Each adds its own note underneath and
 * passes that note's id.
 */
export default function TimeZonePicker({
  value,
  onChange,
  noteId,
  textClassName = 'text-sm',
}: {
  value: string | null
  onChange: (timeZone: string) => void
  noteId: string
  textClassName?: string
}) {
  const groups = useMemo(() => timeZoneGroups(value), [value])

  return (
    <p className={textClassName} style={{ lineHeight: '2.6' }}>
      <label htmlFor="time-zone">The club&apos;s time zone is</label>{' '}
      <span className="inline-flex max-w-full items-baseline">
        <select
          id="time-zone"
          value={value ?? ''}
          onChange={e => onChange(e.target.value)}
          aria-describedby={noteId}
          className={textClassName}
          // Some names are long. Fit the chosen one where the browser can, and
          // shrink rather than run wider than the screen.
          style={{ ...selectStyle, minWidth: 0, fieldSizing: 'content' }}
        >
          {!value && (
            <option value="" disabled>
              Choose a time zone
            </option>
          )}
          {groups.map(({ region, options }) => (
            <optgroup key={region} label={region}>
              {options.map(o => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        .
      </span>
    </p>
  )
}
