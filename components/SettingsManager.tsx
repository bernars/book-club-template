'use client'

import AdminMessage from '@/components/AdminMessage'
import { useEffect, useState } from 'react'
import type { ClubSettings } from '@/lib/types'
import { failureMessage } from '@/lib/shared-messages'
import ScheduleEditor from './ScheduleEditor'
import TimeZonePicker from './TimeZonePicker'
import { CatalogSearchLink, AuthorSearchLink } from './LibrarySearchLinks'

const fieldStyle = {
  border: '1px solid var(--border)',
  backgroundColor: 'var(--background)',
  color: 'var(--foreground)',
  borderRadius: '0.5rem',
  padding: '0.5rem 0.75rem',
  minHeight: '44px',
  width: '100%',
}


type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export default function SettingsManager() {
  const [settings, setSettings] = useState<ClubSettings | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/admin/settings')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('load failed'))))
      .then((data: ClubSettings) => setSettings(data))
      .catch(() => setLoadError(true))
  }, [])

  function patch(changes: Partial<ClubSettings>) {
    setSettings(prev => (prev ? { ...prev, ...changes } : prev))
    setSaveState('idle')
    setSaveError(null)
  }

  function update<K extends keyof ClubSettings>(key: K, value: ClubSettings[K]) {
    patch({ [key]: value } as Partial<ClubSettings>)
  }

  async function handleSave() {
    if (!settings) return
    setSaveState('saving')
    setSaveError(null)
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSaveState('error')
        // The server only sends developer checks here; the screen's own
        // reviewed message covers them (#247).
        setSaveError(failureMessage(data, 'The schedule wasn’t saved, so nothing has changed.'))
        return
      }
      setSettings(data)
      setSaveState('saved')
    } catch {
      setSaveState('error')
      setSaveError('The schedule wasn’t saved, so nothing has changed.')
    }
  }

  if (loadError) {
    return (
      <p role="alert" className="text-sm" style={{ color: '#dc2626' }}>
        Couldn&apos;t load settings. Reload the page.
      </p>
    )
  }

  if (!settings) {
    return <p className="text-sm" style={{ color: 'var(--muted)' }}>Loading…</p>
  }

  const cardStyle = {
    backgroundColor: 'var(--card)',
    border: '1px solid var(--border)',
    borderRadius: '0.75rem',
  }

  return (
    <div className="space-y-4">
      <section aria-label="Club name" className="p-4 space-y-3" style={cardStyle}>
        <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
          Club name
        </h3>
        <label htmlFor="club-name" className="sr-only">Club name</label>
        <input
          id="club-name"
          type="text"
          value={settings.club_name ?? ''}
          onChange={e => update('club_name', e.target.value)}
          placeholder="Book Club"
          style={fieldStyle}
        />
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Identifies your club in the app and in notification emails.
        </p>
      </section>

      <section aria-label="Meeting schedule" className="p-4 space-y-3" style={cardStyle}>
        <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
          Meeting schedule
        </h3>

        <ScheduleEditor
          value={settings}
          onChange={patch}
          showRunway
          previewLabel="Dates this pattern falls on"
          previewCount={4}
        />

        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Meetings already on the calendar won&apos;t move, including any you&apos;ve
          rescheduled or set with a date poll. Only empty months get filled.
        </p>

        <TimeZonePicker
          value={settings.time_zone}
          onChange={zone => update('time_zone', zone)}
          noteId="time-zone-note"
        />
        <p id="time-zone-note" className="text-sm" style={{ color: 'var(--muted)' }}>
          The app uses it to tell when it&apos;s the day of a meeting, and when a meeting is over.
        </p>
      </section>

      <section aria-label="Local library system" className="p-4 space-y-4" style={cardStyle}>
        <div>
          <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
            Local library system{' '}
            <span style={{ textTransform: 'none', fontWeight: 400 }}>(optional)</span>
          </h3>
          <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
            When set, every book shown in the app or in an email links to that book at your library.
          </p>
        </div>

        <div className="space-y-1">
          <label htmlFor="library-name" className="text-sm font-medium">Library name</label>
          <input
            id="library-name"
            type="text"
            value={settings.library_name ?? ''}
            onChange={e => update('library_name', e.target.value)}
            placeholder="Seattle Public Library"
            style={fieldStyle}
          />
        </div>

        <CatalogSearchLink
          value={settings.library_search_url}
          onUse={template => update('library_search_url', template)}
        />

        <AuthorSearchLink
          value={settings.library_author_search_url}
          onUse={template => update('library_author_search_url', template)}
          onRemove={() => update('library_author_search_url', null)}
        />
      </section>

      <div className="flex items-center gap-3 flex-wrap">
        <button
          onClick={handleSave}
          disabled={saveState === 'saving'}
          className="text-sm px-3 py-2 rounded-lg"
          style={{
            backgroundColor: 'var(--accent)',
            color: '#fff',
            border: '1px solid var(--accent)',
            minHeight: '44px',
            opacity: saveState === 'saving' ? 0.6 : 1,
          }}
        >
          {saveState === 'saving' ? 'Saving…' : 'Save settings'}
        </button>
        {saveState === 'saved' && (
          <span className="text-sm" style={{ color: '#16a34a' }} role="status">
            ✓ Saved
          </span>
        )}
        {saveState === 'error' && saveError && (
          <span className="text-sm" style={{ color: '#dc2626' }} role="alert">
            <AdminMessage>{saveError}</AdminMessage>
          </span>
        )}
      </div>
    </div>
  )
}
