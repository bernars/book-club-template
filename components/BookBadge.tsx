import { format, parseISO } from 'date-fns'
import type { ClubStatus } from '@/lib/types'

const pillStyle: React.CSSProperties = {
  fontSize: '0.6rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  padding: '1px 6px',
  borderRadius: '4px',
  whiteSpace: 'nowrap',
  lineHeight: '1.6',
}

const amberStyle: React.CSSProperties = {
  ...pillStyle,
  backgroundColor: '#fef3c7',
  color: '#92400e',
}

export function NonFictionBadge() {
  return (
    <span aria-label="Non-fiction" style={amberStyle}>
      NON-FICTION
    </span>
  )
}

export function ClubStatusBadge({ status }: { status: ClubStatus }) {
  if (status.type === 'in-pool') {
    return (
      <span style={amberStyle}>
        SUGGESTED FOR BOOK CLUB
      </span>
    )
  }

  if (status.type === 'current-pick') {
    return (
      <span
        style={{
          ...pillStyle,
          backgroundColor: 'var(--accent)',
          color: '#fff',
        }}
      >
        CURRENT CLUB PICK
      </span>
    )
  }

  if (status.type === 'up-for-vote') {
    return (
      <span style={amberStyle}>
        UP FOR A VOTE
      </span>
    )
  }

  // club-selection: any other book the club picked (past held or cancelled, or a
  // later upcoming meeting). Quieter than the current pick — outlined, not filled.
  const monthYear = format(parseISO(status.date), 'MMM yyyy').toUpperCase()
  return (
    <span
      aria-label={`Club selection ${monthYear}`}
      style={{
        ...pillStyle,
        backgroundColor: 'transparent',
        color: 'var(--accent)',
        border: '1.5px solid var(--accent)',
      }}
    >
      CLUB SELECTION · {monthYear}
    </span>
  )
}
