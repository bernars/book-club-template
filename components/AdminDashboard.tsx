'use client'

import AdminMessage from '@/components/AdminMessage'
import { useState, useEffect } from 'react'
import { flushSync } from 'react-dom'
import { formatShortDate, isUpcomingMeeting } from '@/lib/utils'
import { useClubToday } from '@/lib/ClubSettingsContext'
import { useMember } from '@/lib/MemberContext'
import { votesNeeded } from '@/lib/vote-minimum'
import type { Meeting, Member, Book, VoteRound } from '@/lib/types'
import { DATABASE_UNAVAILABLE, ERROR_CODES, failureBody, failureMessage } from '@/lib/shared-messages'
import { goHome } from '@/lib/go-home'
import EmailDiagnostics from './EmailDiagnostics'
import SetupChecks from './SetupChecks'
import JoinRequests from './JoinRequests'
import SettingsManager from './SettingsManager'
import MeetingsUpcoming from './MeetingsUpcoming'
import MeetingsPast from './MeetingsPast'
import { secondaryBtn } from './setup/ui'

type Section = 'club' | 'meetings' | 'diagnostics'
type Tab =
  | 'members' | 'settings'
  | 'upcoming' | 'past' | 'vote'
  | 'email' | 'checks'

// The two-level nav: top sections, each holding its own sub-tabs. PR 1 of #164
// establishes the Club/Meetings/Diagnostics shell and the real Settings panel;
// the Meetings and Diagnostics interiors still hold the existing tools and are
// redesigned in the follow-up PRs.
const SECTION_TABS: Record<Section, { key: Tab; label: string }[]> = {
  club: [
    { key: 'members', label: 'Members' },
    { key: 'settings', label: 'Settings' },
  ],
  meetings: [
    { key: 'upcoming', label: 'Upcoming' },
    { key: 'past', label: 'Past' },
    // Vote rounds are global (one active at a time), so round management stays a
    // section of its own rather than folding into a per-meeting view. Its final
    // home is still open (#164).
    { key: 'vote', label: 'Vote Round' },
  ],
  diagnostics: [
    { key: 'email', label: 'Email' },
    { key: 'checks', label: 'Setup checks' },
  ],
}

// These load what they need themselves, so they stay open when the club's
// information doesn't load. Setup checks matters most: it can say why.
const STANDALONE_TABS: Tab[] = ['settings', 'email', 'checks']

const SECTIONS: { key: Section; label: string }[] = [
  { key: 'club', label: 'Club' },
  { key: 'meetings', label: 'Meetings' },
  { key: 'diagnostics', label: 'Diagnostics' },
]

/**
 * Where the dashboard opens. A known tab key (from `?tab=`, e.g. the join-request
 * email's link to Members, #226) opens that tab inside its section; anything
 * else opens Meetings → Upcoming as before.
 */
export function initialAdminView(tabParam?: string): { section: Section; tab: Tab } {
  for (const s of SECTIONS) {
    if (SECTION_TABS[s.key].some(t => t.key === tabParam)) {
      return { section: s.key, tab: tabParam as Tab }
    }
  }
  return { section: 'meetings', tab: 'upcoming' }
}

export default function AdminDashboard({ initialTab }: { initialTab?: string } = {}) {
  const today = useClubToday()
  const [section, setSection] = useState<Section>(() => initialAdminView(initialTab).section)
  const [tab, setTab] = useState<Tab>(() => initialAdminView(initialTab).tab)
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [books, setBooks] = useState<Book[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [activeRound, setActiveRound] = useState<VoteRound | null>(null)
  const [voteCount, setVoteCount] = useState(0)

  useEffect(() => {
    async function load() {
      try {
        const responses = await Promise.all([
          fetch('/api/meetings?status=upcoming,cancelled'),
          fetch('/api/members'),
          fetch('/api/books'),
          fetch('/api/vote-rounds'),
        ])
        // Fail closed: acting on partly loaded information is dangerous (e.g. an
        // empty books list from a failed fetch looks identical to "no books"),
        // so every tab that uses it is blocked, whichever part failed.
        if (responses.some(r => !r.ok)) {
          setLoadError(true)
          return
        }
        const [meetingsRes, membersRes, booksRes, voteRes] = await Promise.all(
          responses.map(r => r.json())
        )
        setMeetings(Array.isArray(meetingsRes) ? meetingsRes : [])
        setMembers(Array.isArray(membersRes) ? membersRes : [])
        setBooks(Array.isArray(booksRes) ? booksRes : [])
        setActiveRound(voteRes.round ?? null)
        setVoteCount(voteRes.voteCount ?? 0)
      } catch {
        setLoadError(true)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  function selectSection(next: Section) {
    setSection(next)
    setTab(SECTION_TABS[next][0].key)
  }

  if (loading) {
    return <p className="text-sm" style={{ color: 'var(--muted)' }}>Loading…</p>
  }

  function openSetupChecks() {
    // The button disappears with the blocked tab, so move focus to the new one.
    flushSync(() => {
      setSection('diagnostics')
      setTab('checks')
    })
    document.getElementById('tab-checks')?.focus()
  }

  const blocked = loadError && !STANDALONE_TABS.includes(tab)
  const upcomingMeeting = meetings.find(m => isUpcomingMeeting(m, today))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--accent)' }}>Admin</h1>
        {upcomingMeeting && (
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Next meeting: {formatShortDate(upcomingMeeting.date)}
            {upcomingMeeting.book ? ` · ${upcomingMeeting.book.title}` : ' · no book selected'}
            {upcomingMeeting.host ? ` · hosted by ${upcomingMeeting.host.name}` : ' · no host'}
          </p>
        )}
      </div>

      {/* Top-level sections */}
      <div role="tablist" aria-label="Admin sections" className="flex gap-1 flex-wrap">
        {SECTIONS.map(s => (
          <button
            key={s.key}
            role="tab"
            aria-selected={section === s.key}
            onClick={() => selectSection(s.key)}
            className="text-sm px-4 py-2 rounded-full"
            style={{
              backgroundColor: section === s.key ? 'var(--accent)' : 'var(--card)',
              color: section === s.key ? '#fff' : 'var(--muted)',
              border: '1px solid var(--border)',
              minHeight: '44px',
            }}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Sub-tabs within the active section */}
      <div role="tablist" aria-label={`${section} sections`} className="flex gap-4 border-b flex-wrap" style={{ borderColor: 'var(--border)' }}>
        {SECTION_TABS[section].map(t => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            aria-controls={`tabpanel-${t.key}`}
            id={`tab-${t.key}`}
            onClick={() => setTab(t.key)}
            className="text-sm pb-2 capitalize"
            style={{
              color: tab === t.key ? 'var(--accent)' : 'var(--muted)',
              borderBottom: tab === t.key ? '2px solid var(--accent)' : '2px solid transparent',
              fontWeight: tab === t.key ? 600 : 400,
              minHeight: '44px',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div
        role="tabpanel"
        id={`tabpanel-${tab}`}
        aria-labelledby={`tab-${tab}`}
      >
        {blocked ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm">
              Some of your club’s information didn’t load, so you can’t use this page right now. Reload the page to
              try again. If that doesn’t help, Setup checks may show what’s wrong.
            </p>
            <button type="button" onClick={openSetupChecks} style={secondaryBtn}>
              Open Setup checks
            </button>
          </div>
        ) : (
          <>
            {tab === 'members' && <MembersManager meetings={meetings} />}
            {tab === 'settings' && <SettingsManager />}
            {tab === 'upcoming' && (
              <MeetingsUpcoming
                meetings={meetings}
                members={members}
                books={books}
                onMeetingChanged={updated => setMeetings(prev => prev.map(m => (m.id === updated.id ? updated : m)))}
                onMeetingCreated={m => setMeetings(prev => [m, ...prev])}
                onMeetingDeleted={id => setMeetings(prev => prev.filter(m => m.id !== id))}
              />
            )}
            {tab === 'past' && <MeetingsPast members={members} books={books} />}
            {tab === 'vote' && (
              <VoteRoundManager
                meetings={meetings.filter(m => isUpcomingMeeting(m, today) && !m.book_id)}
                activeRound={activeRound}
                voteCount={voteCount}
                quorum={votesNeeded(members.filter(m => m.is_active).length)}
                onRoundCreated={round => { setActiveRound(round); setVoteCount(0) }}
                onRoundClosed={() => { setActiveRound(null); setVoteCount(0) }}
              />
            )}
            {tab === 'email' && <EmailDiagnostics />}
            {tab === 'checks' && <SetupChecks />}
          </>
        )}
      </div>
    </div>
  )
}

// ── Members ────────────────────────────────────────────────────────────────────

/**
 * Add people to the club, fix their details, and remove them.
 *
 * "Remove from club" rather than "Deactivate": you're removing a person, and the
 * button should say the real thing. Removal revokes access and clears anything
 * still ahead of them, while leaving their past in place — see
 * PATCH /api/members/[id].
 */
export function MembersManager({ meetings }: { meetings: Meeting[] }) {
  const today = useClubToday()
  const { memberId: currentMemberId } = useMember()
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  // Admin toggle: confirming your own demotion, and appointing a successor when
  // you're the only admin.
  const [confirmingAdminId, setConfirmingAdminId] = useState<string | null>(null)
  const [successorId, setSuccessorId] = useState('')
  const [adminWorking, setAdminWorking] = useState(false)
  const [adminError, setAdminError] = useState<string | null>(null)

  const [newName, setNewName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [confirmingRemoveId, setConfirmingRemoveId] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  // A removal that didn't take the person off upcoming meetings (the database
  // dropped out partway), and the "Finish removing" retry (#245).
  const [unfinishedRemoval, setUnfinishedRemoval] = useState<{ id: string; name: string } | null>(null)
  const [finishing, setFinishing] = useState(false)
  const [finishError, setFinishError] = useState<string | null>(null)
  const [fullyRemoved, setFullyRemoved] = useState<string | null>(null)

  async function load() {
    try {
      const res = await fetch('/api/members?includeInactive=true')
      if (!res.ok) throw new Error()
      setMembers(await res.json())
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  /** The upcoming meeting this person is hosting, if any — the one real
   *  consequence of removing them, so the confirmation names it. */
  function upcomingHosted(memberId: string): Meeting | undefined {
    return meetings.find(m => isUpcomingMeeting(m, today) && m.host_id === memberId)
  }

  async function handleAdd() {
    if (!newName.trim() || !newEmail.trim()) return
    setAdding(true)
    setAddError(null)
    try {
      const res = await fetch('/api/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName, email: newEmail }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const name = typeof data.memberName === 'string' ? data.memberName : 'Someone'
        setAddError(
          failureMessage(data, 'They weren\'t added, so nothing has changed.', {
            [ERROR_CODES.memberEmailInUse]: `${name} is already a member with that email address.`,
            [ERROR_CODES.memberEmailRemoved]: `That email belongs to ${name}, who was removed from the club. To bring them back, select Add back next to their name under Removed.`,
          }),
        )
        return
      }
      setMembers(prev => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)))
      setNewName('')
      setNewEmail('')
    } catch {
      setAddError('They weren\'t added, so nothing has changed.')
    } finally {
      setAdding(false)
    }
  }

  async function patchMember(id: string, body: Record<string, unknown>): Promise<boolean> {
    const res = await fetch(`/api/members/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return res.ok
  }

  async function handleSaveEdit(member: Member) {
    setSavingEdit(true)
    setEditError(null)
    const ok = await patchMember(member.id, { name: editName, email: editEmail })
    if (!ok) {
      setEditError(`${member.name}'s details weren't saved, so nothing has changed.`)
      setSavingEdit(false)
      return
    }
    setMembers(prev => prev.map(m => (m.id === member.id ? { ...m, name: editName, email: editEmail } : m)))
    setEditingId(null)
    setSavingEdit(false)
  }

  async function handleSetActive(member: Member, isActive: boolean) {
    setWorking(true)
    setActionError(null)
    const res = await fetch(`/api/members/${member.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive }),
    }).catch(() => null)
    const ok = !!res?.ok
    if (!ok) {
      setActionError(
        isActive
          ? `${member.name} wasn't added back, so nothing has changed.`
          : `${member.name} wasn't removed, so nothing has changed.`
      )
      setWorking(false)
      return
    }
    setMembers(prev => prev.map(m => (m.id === member.id ? { ...m, is_active: isActive } : m)))
    setConfirmingRemoveId(null)
    setWorking(false)
    if (!isActive) {
      const result = await res!.json().catch(() => ({}))
      if (result.unfinished) {
        setFullyRemoved(null)
        setFinishError(null)
        setUnfinishedRemoval({ id: member.id, name: member.name })
      }
    }
  }

  async function handleFinishRemoval() {
    if (!unfinishedRemoval) return
    const { id, name } = unfinishedRemoval
    setFinishing(true)
    setFinishError(null)
    try {
      const res = await fetch(`/api/members/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ finishRemoval: true }),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) {
        // #245 agreed the admin outage message for this button's failures.
        setFinishError(failureMessage(result, DATABASE_UNAVAILABLE.admin))
        return
      }
      if (result.unfinished) return
      setUnfinishedRemoval(null)
      setFullyRemoved(name)
      setTimeout(() => setFullyRemoved(current => (current === name ? null : current)), 5000)
    } catch {
      // The notice stays and the button comes back, so they can try again.
    } finally {
      setFinishing(false)
    }
  }

  /** Set is_admin on a member. Returns the response so callers can react to the
   *  last-admin guard (409). */
  async function setAdmin(member: Member, isAdmin: boolean): Promise<Response> {
    return fetch(`/api/members/${member.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isAdmin }),
    })
  }

  /** Grant admin to another member (also used to appoint a successor). */
  async function handleMakeAdmin(member: Member) {
    setAdminWorking(true)
    setAdminError(null)
    const res = await setAdmin(member, true)
    if (!res.ok) {
      setAdminError(`${member.name} wasn't made an admin, so nothing has changed.`)
      setAdminWorking(false)
      return
    }
    setMembers(prev => prev.map(m => (m.id === member.id ? { ...m, is_admin: true } : m)))
    setSuccessorId('')
    setAdminWorking(false)
  }

  /** Revoke admin from someone who isn't you — you stay admin, so no confirm. */
  async function handleRemoveOtherAdmin(member: Member) {
    setAdminWorking(true)
    setAdminError(null)
    const res = await setAdmin(member, false)
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      setAdminError(
        body.error === 'last_admin'
          ? body.message
          : `${member.name}'s admin access wasn't removed, so nothing has changed.`
      )
      setAdminWorking(false)
      return
    }
    setMembers(prev => prev.map(m => (m.id === member.id ? { ...m, is_admin: false } : m)))
    setAdminWorking(false)
  }

  /** Remove your own admin access. The panel is no longer yours to see, so on
   *  success we leave it. The last-admin guard can't fire here — the confirm is
   *  only reachable once another admin exists. */
  async function handleRemoveOwnAdmin(self: Member) {
    setAdminWorking(true)
    setAdminError(null)
    const res = await setAdmin(self, false)
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      setAdminError(
        body.error === 'last_admin'
          ? body.message
          : "Your admin access wasn't removed, so nothing has changed."
      )
      setAdminWorking(false)
      return
    }
    goHome()
  }

  if (loading) return <p className="text-sm" style={{ color: 'var(--muted)' }}>Loading…</p>
  if (loadError) {
    return (
      <p role="alert" className="text-sm" style={{ color: '#dc2626' }}>
        Couldn&apos;t load the member list. Reload the page.
      </p>
    )
  }

  const active = members.filter(m => m.is_active)
  const removed = members.filter(m => !m.is_active)
  const inputStyle = { border: '1px solid var(--border)', backgroundColor: 'var(--background)' }

  return (
    <div className="space-y-6 max-w-sm">
      {unfinishedRemoval && (
        <div
          role="alert"
          className="rounded-lg px-3 py-3 space-y-2"
          style={{ backgroundColor: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}
        >
          <p className="text-sm">
            {unfinishedRemoval.name} has been removed, but the app couldn&apos;t reach its database to take them off
            upcoming meetings.
          </p>
          {finishError && <p className="text-sm" style={{ color: '#dc2626' }}><AdminMessage>{finishError}</AdminMessage></p>}
          <button
            onClick={handleFinishRemoval}
            disabled={finishing}
            className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
          >
            {finishing ? 'Finishing…' : `Finish removing ${unfinishedRemoval.name}`}
          </button>
        </div>
      )}
      {fullyRemoved && (
        <p role="status" className="text-sm" style={{ color: 'var(--muted)' }}>
          {fullyRemoved} has been fully removed
        </p>
      )}
      <JoinRequests onApprove={load} />
      <div className="space-y-3">
        {active.map(member => {
          const hosted = upcomingHosted(member.id)
          const otherAdmins = active.filter(m => m.is_admin && m.id !== member.id)
          const successorCandidates = active.filter(m => !m.is_admin && m.id !== member.id)
          return (
            <div
              key={member.id}
              className="rounded-lg px-3 py-2 space-y-2"
              style={{ border: '1px solid var(--border)', backgroundColor: 'var(--card)' }}
            >
              {editingId === member.id ? (
                <div className="space-y-2">
                  <div>
                    <label htmlFor={`name-${member.id}`} className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>Name</label>
                    <input id={`name-${member.id}`} value={editName} onChange={e => setEditName(e.target.value)}
                      className="w-full rounded-lg px-3 py-2 text-sm" style={{ ...inputStyle, minHeight: '44px' }} />
                  </div>
                  <div>
                    <label htmlFor={`email-${member.id}`} className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>Email</label>
                    <input id={`email-${member.id}`} type="email" value={editEmail} onChange={e => setEditEmail(e.target.value)}
                      className="w-full rounded-lg px-3 py-2 text-sm" style={{ ...inputStyle, minHeight: '44px' }} />
                    <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
                      This is how they sign in. Changing it will sign them out, and they&apos;ll get their next
                      link at the new address.
                    </p>
                  </div>
                  {editError && <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{editError}</AdminMessage></p>}
                  <div className="flex gap-2">
                    <button onClick={() => handleSaveEdit(member)} disabled={savingEdit}
                      className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                      style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}>
                      {savingEdit ? 'Saving…' : 'Save'}
                    </button>
                    <button onClick={() => { setEditingId(null); setEditError(null) }} disabled={savingEdit}
                      className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                      style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : confirmingRemoveId === member.id ? (
                <div className="space-y-2">
                  <p className="text-sm">
                    Remove {member.name} from the club? They&apos;ll be signed out and won&apos;t be able to
                    sign back in.{' '}
                    {hosted && (
                      <strong>
                        They&apos;re hosting the {formatShortDate(hosted.date)} meeting, which will be left
                        without a host.{' '}
                      </strong>
                    )}
                    Their ratings and past meetings will stay.
                  </p>
                  {actionError && <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{actionError}</AdminMessage></p>}
                  <div className="flex gap-2">
                    <button onClick={() => handleSetActive(member, false)} disabled={working}
                      className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                      style={{ backgroundColor: '#dc2626', color: '#fff', minHeight: '44px' }}>
                      {working ? 'Removing…' : 'Remove from club'}
                    </button>
                    <button onClick={() => { setConfirmingRemoveId(null); setActionError(null) }} disabled={working}
                      className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                      style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                      Keep them
                    </button>
                  </div>
                </div>
              ) : confirmingAdminId === member.id ? (
                <div className="space-y-2">
                  {otherAdmins.length > 0 ? (
                    <>
                      <p className="text-sm">
                        Remove your own admin access? You&apos;ll no longer be able to manage the
                        club&apos;s meetings, members, settings, or votes. You&apos;ll stay signed in as a
                        member, and another admin can make you a club admin again.
                      </p>
                      {adminError && <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{adminError}</AdminMessage></p>}
                      <div className="flex gap-2">
                        <button onClick={() => handleRemoveOwnAdmin(member)} disabled={adminWorking}
                          className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                          style={{ backgroundColor: '#dc2626', color: '#fff', minHeight: '44px' }}>
                          {adminWorking ? 'Removing…' : 'Remove my admin access'}
                        </button>
                        <button onClick={() => { setConfirmingAdminId(null); setAdminError(null) }} disabled={adminWorking}
                          className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                          style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                          Keep it
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-sm">
                        You&apos;re the only club admin. Make someone else an admin before removing
                        your own access.
                      </p>
                      {successorCandidates.length > 0 ? (
                        <div className="space-y-2">
                          <label htmlFor={`successor-${member.id}`} className="text-xs uppercase tracking-widest block" style={{ color: 'var(--muted)' }}>
                            New admin
                          </label>
                          <select
                            id={`successor-${member.id}`}
                            value={successorId}
                            onChange={e => setSuccessorId(e.target.value)}
                            className="w-full rounded-lg px-3 py-2 text-sm"
                            style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)', minHeight: '44px' }}>
                            <option value="">Choose a member…</option>
                            {successorCandidates.map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                          {adminError && <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{adminError}</AdminMessage></p>}
                          <div className="flex gap-2">
                            <button
                              onClick={() => {
                                const successor = successorCandidates.find(c => c.id === successorId)
                                if (successor) handleMakeAdmin(successor)
                              }}
                              disabled={adminWorking || !successorId}
                              className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                              style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}>
                              {adminWorking ? 'Saving…' : 'Make them admin'}
                            </button>
                            <button onClick={() => { setConfirmingAdminId(null); setAdminError(null); setSuccessorId('') }} disabled={adminWorking}
                              className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                              style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-xs" style={{ color: 'var(--muted)' }}>
                            There&apos;s no one else to make an admin yet. Add another member first.
                          </p>
                          <button onClick={() => { setConfirmingAdminId(null); setAdminError(null) }}
                            className="text-sm px-3 py-2 rounded-lg"
                            style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                            Close
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-sm font-medium">
                      {member.name}
                      {member.is_admin && (
                        <span
                          className="ml-2 text-xs px-2 py-0.5 rounded-full align-middle"
                          style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
                        >
                          Admin
                        </span>
                      )}
                    </p>
                    <p className="text-xs" style={{ color: 'var(--muted)' }}>{member.email}</p>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <button
                      onClick={() => { setEditingId(member.id); setEditName(member.name); setEditEmail(member.email); setEditError(null) }}
                      aria-label={`Edit ${member.name}`}
                      className="text-xs px-2.5 py-1 rounded-full"
                      style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                      Edit
                    </button>
                    <button
                      onClick={() => { setConfirmingRemoveId(member.id); setActionError(null) }}
                      aria-label={`Remove ${member.name} from club`}
                      className="text-xs px-2.5 py-1 rounded-full"
                      style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                      Remove from club
                    </button>
                    {member.is_admin ? (
                      <button
                        onClick={() => {
                          setAdminError(null)
                          if (member.id === currentMemberId) {
                            setSuccessorId('')
                            setConfirmingAdminId(member.id)
                          } else {
                            handleRemoveOtherAdmin(member)
                          }
                        }}
                        disabled={adminWorking}
                        aria-label={`Remove ${member.name}'s admin access`}
                        className="text-xs px-2.5 py-1 rounded-full disabled:opacity-50"
                        style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                        Remove admin access
                      </button>
                    ) : (
                      <button
                        onClick={() => handleMakeAdmin(member)}
                        disabled={adminWorking}
                        aria-label={`Make ${member.name} a club admin`}
                        className="text-xs px-2.5 py-1 rounded-full disabled:opacity-50"
                        style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                        Make club admin
                      </button>
                    )}
                  </div>
                  {adminError && confirmingAdminId !== member.id && (
                    <p role="alert" className="text-xs w-full" style={{ color: '#dc2626' }}><AdminMessage>{adminError}</AdminMessage></p>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {removed.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>Removed</p>
          {removed.map(member => (
            <div key={member.id} className="flex items-center justify-between gap-2 rounded-lg px-3 py-2"
              style={{ border: '1px solid var(--border)' }}>
              <div style={{ color: 'var(--muted)' }}>
                <p className="text-sm">{member.name}</p>
                <p className="text-xs">{member.email}</p>
              </div>
              <button onClick={() => handleSetActive(member, true)} disabled={working}
                aria-label={`Add ${member.name} back to the club`}
                className="text-xs px-2.5 py-1 rounded-full disabled:opacity-50"
                style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}>
                Add back
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>Add a member</p>
        <div>
          <label htmlFor="new-member-name" className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>Name</label>
          <input id="new-member-name" value={newName} onChange={e => setNewName(e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm" style={{ ...inputStyle, minHeight: '44px' }} />
        </div>
        <div>
          <label htmlFor="new-member-email" className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>Email</label>
          <input id="new-member-email" type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm" style={{ ...inputStyle, minHeight: '44px' }} />
          <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
            They&apos;ll sign in with this address, so it needs to be one they read.
          </p>
        </div>
        {addError && <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{addError}</AdminMessage></p>}
        <button onClick={handleAdd} disabled={!newName.trim() || !newEmail.trim() || adding}
          className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}>
          {adding ? 'Adding…' : 'Add member'}
        </button>
      </div>
    </div>
  )
}

// ── New Meeting ────────────────────────────────────────────────────────────────
export function NewMeetingForm({ members, books, onCreated }: { members: Member[]; books: Book[]; onCreated: (m: Meeting) => void }) {
  const [date, setDate] = useState('')
  const [bookId, setBookId] = useState('')
  const [hostId, setHostId] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleCreate() {
    if (!date) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, bookId: bookId || null, hostId: hostId || null }),
      })
      if (!res.ok) throw new Error()
      const data = await res.json()
      onCreated(data)
      setDone(true)
    } catch {
      setError('Couldn\'t create the meeting. Try again.')
    } finally {
      setLoading(false)
    }
  }

  if (done) return <p className="text-sm" style={{ color: '#16a34a' }}>✓ Meeting created!</p>

  return (
    <div className="space-y-4 max-w-sm">
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Schedule the next meeting. Book and host can be set later.
      </p>
      <div className="space-y-3">
        <div>
          <label className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>Date *</label>
          <input type="date" value={date} onChange={e => setDate(e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)' }} />
        </div>
        <div>
          <label className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>Book (optional)</label>
          <select value={bookId} onChange={e => setBookId(e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)' }}>
            <option value="">Select a book…</option>
            {books.map(b => <option key={b.id} value={b.id}>{b.title} — {b.author}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>Host (optional)</label>
          <select value={hostId} onChange={e => setHostId(e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)' }}>
            <option value="">Select a host…</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{error}</AdminMessage></p>
      )}
      <button onClick={handleCreate} disabled={!date || loading}
        className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: '#fff' }}>
        {loading ? 'Creating…' : 'Create meeting'}
      </button>
    </div>
  )
}

// ── Host Manager ───────────────────────────────────────────────────────────────
export function HostManager({ meeting, members, onUpdated }: { meeting: Meeting; members: Member[]; onUpdated: (m: Meeting) => void }) {
  const [hostId, setHostId] = useState(meeting.host_id ?? '')
  const [loading, setLoading] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // load hosting history
  const [history, setHistory] = useState<{ name: string; date: string }[]>([])
  useEffect(() => {
    fetch('/api/meetings?when=past')
      .then(r => r.json())
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .then((data: any[]) => {
        if (!Array.isArray(data)) return
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rows = data.map((m: any) => ({
          name: (Array.isArray(m.host) ? m.host[0]?.name : m.host?.name) as string ?? '',
          date: m.date as string,
        })).filter((r: { name: string; date: string }) => r.name)
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, 20)
        setHistory(rows)
      })
  }, [])

  // Count how many times each member has hosted
  const counts: Record<string, number> = {}
  history.forEach(h => { counts[h.name] = (counts[h.name] ?? 0) + 1 })

  async function handleSave() {
    setLoading(true)
    setError(null)
    setSaved(false)
    let failed: Response | null = null
    if (hostId) {
      const res = await fetch(`/api/meetings/${meeting.id}/host`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId: hostId }),
      })
      if (!res.ok) failed = res
    } else if (meeting.host_id) {
      const res = await fetch(`/api/meetings/${meeting.id}/host`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId: meeting.host_id }),
      })
      if (!res.ok) failed = res
    }
    setLoading(false)
    if (!failed) {
      const member = members.find(m => m.id === hostId)
      onUpdated({ ...meeting, host_id: hostId || null, host: member })
      setSaved(true)
    } else {
      setError(
        failureMessage(await failureBody(failed), 'The host wasn\'t saved, so this meeting\'s host hasn\'t changed. Select Save host again.'),
      )
    }
  }

  return (
    <div className="space-y-4 max-w-sm">
      <div>
        <label className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>Host</label>
        <select value={hostId} onChange={e => setHostId(e.target.value)}
          className="w-full rounded-lg px-3 py-2 text-sm"
          style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)' }}>
          <option value="">No host assigned</option>
          {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      <button onClick={handleSave} disabled={loading}
        className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: '#fff' }}>
        {loading ? 'Saving…' : saved ? '✓ Saved' : 'Save host'}
      </button>
      {error && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{error}</AdminMessage></p>
      )}

      {history.length > 0 && (
        <div className="mt-4">
          <p className="text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--muted)' }}>
            Hosting history
          </p>
          <div className="space-y-1">
            {members
              .slice()
              .sort((a, b) => (counts[a.name] ?? 0) - (counts[b.name] ?? 0))
              .map(m => (
                <div key={m.id} className="flex items-center justify-between text-sm">
                  <span>{m.name}</span>
                  <span style={{ color: 'var(--muted)' }}>
                    {counts[m.name] ? `${counts[m.name]} time${counts[m.name] > 1 ? 's' : ''}` : 'never hosted'}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Schedule Poll Manager ──────────────────────────────────────────────────────
export function SchedulePollManager({
  meetings,
  onResolved,
}: {
  meetings: Meeting[]
  /** Fired when a poll closes and sets the meeting's date, so a caller holding
   *  meetings in client state can update its copy. */
  onResolved?: (meetingId: string, date: string) => void
}) {
  const [selectedMeetingId, setSelectedMeetingId] = useState(meetings[0]?.id ?? '')
  const meeting = meetings.find(m => m.id === selectedMeetingId) ?? meetings[0]
  const [poll, setPoll] = useState<import('@/lib/types').SchedulePoll | null | undefined>(undefined)
  const [resolvedDate, setResolvedDate] = useState<string | null>(null)
  // The poll reloads when the selected meeting changes, not whenever the
  // meetings list is rebuilt, so the effect depends on the id alone.
  const meetingId = meeting?.id

  useEffect(() => {
    setPoll(undefined)
    setResolvedDate(null)
    if (!meetingId) return
    // Via the API, not the browser client: admin auth is a cookie, so a direct
    // Supabase read would be answered by RLS for whoever is signed in (#139).
    fetch(`/api/meetings/${meetingId}/schedule-poll`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => setPoll(data?.poll ?? null))
      .catch(() => setPoll(null))
  }, [meetingId])

  if (!meeting) return <p className="text-sm" style={{ color: 'var(--muted)' }}>No upcoming meetings.</p>

  const selector = meetings.length > 1 && (
    <div className="max-w-sm">
      <label
        htmlFor="poll-meeting-select"
        className="text-xs uppercase tracking-widest block mb-1"
        style={{ color: 'var(--muted)' }}
      >
        Meeting
      </label>
      <select
        id="poll-meeting-select"
        value={selectedMeetingId}
        onChange={e => setSelectedMeetingId(e.target.value)}
        className="w-full rounded-lg px-3 py-2 text-sm"
        style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)' }}
      >
        {meetings.map(m => (
          <option key={m.id} value={m.id}>
            {formatShortDate(m.date)}{m.book ? ` · ${m.book.title}` : ''}
          </option>
        ))}
      </select>
    </div>
  )

  if (poll === undefined) {
    return (
      <div className="space-y-4">
        {selector}
        <p className="text-sm" style={{ color: 'var(--muted)' }}>Loading…</p>
      </div>
    )
  }

  if (resolvedDate) {
    return (
      <div className="space-y-4">
        {selector}
        <p className="text-sm" style={{ color: '#16a34a' }}>
          ✓ Poll closed and meeting date updated to {formatShortDate(resolvedDate)}.
        </p>
      </div>
    )
  }

  if (poll) {
    return (
      <div className="space-y-4">
        {selector}
        <ResolvePollView
          meeting={meeting}
          poll={poll}
          onResolved={(date: string) => {
            setResolvedDate(date)
            if (meeting) onResolved?.(meeting.id, date)
          }}
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {selector}
      <CreatePollForm meeting={meeting} onCreated={setPoll} />
    </div>
  )
}

function CreatePollForm({ meeting, onCreated }: {
  meeting: Meeting
  onCreated: (poll: import('@/lib/types').SchedulePoll) => void
}) {
  const [dates, setDates] = useState(['', '', ''])
  const [loading, setLoading] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  function updateDate(i: number, val: string) {
    setDates(prev => prev.map((d, idx) => idx === i ? val : d))
  }

  async function handleCreate() {
    const valid = dates.filter(d => d.trim())
    if (valid.length < 2) return
    setLoading(true)
    setCreateError(null)
    const res = await fetch(`/api/meetings/${meeting.id}/schedule-poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proposedDates: valid }),
    })
    setLoading(false)
    if (!res.ok) {
      setCreateError(
        failureMessage(await failureBody(res), 'The poll wasn\'t opened, so members can\'t vote on dates yet. Select Open poll again.'),
      )
      return
    }
    // Fetch the newly-created poll so the parent can switch to the resolve view
    const created = await fetch(`/api/meetings/${meeting.id}/schedule-poll`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => data?.poll ?? null)
      .catch(() => null)
    if (created) {
      onCreated(created)
    } else {
      // A refresh reopens the admin page on Upcoming, not this meeting (#247).
      setCreateError('The poll is open, but it couldn\'t be shown here. Reload the admin page, then select Manage on this meeting to see it.')
    }
  }

  return (
    <div className="space-y-4 max-w-sm">
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Propose 2–3 alternative dates for members to vote on.
      </p>
      {dates.map((d, i) => (
        <div key={i}>
          <label
            htmlFor={`poll-date-option-${i}`}
            className="text-xs uppercase tracking-widest block mb-1"
            style={{ color: 'var(--muted)' }}
          >
            Option {i + 1}{i < 2 ? ' *' : ' (optional)'}
          </label>
          <input
            id={`poll-date-option-${i}`}
            type="date"
            value={d}
            onChange={e => updateDate(i, e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)' }}
          />
        </div>
      ))}
      {createError && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{createError}</AdminMessage></p>
      )}
      <button onClick={handleCreate} disabled={dates.filter(d => d).length < 2 || loading}
        className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: '#fff' }}>
        {loading ? 'Creating…' : 'Open poll'}
      </button>
    </div>
  )
}

function ResolvePollView({ meeting, poll, onResolved }: {
  meeting: Meeting
  poll: import('@/lib/types').SchedulePoll
  onResolved: (date: string) => void
}) {
  const [selectedDate, setSelectedDate] = useState('')
  const [customDate, setCustomDate] = useState('')
  const [loading, setLoading] = useState(false)
  const [resolveError, setResolveError] = useState<string | null>(null)

  const responses = poll.responses ?? []
  const dateToSet = selectedDate === 'other' ? customDate : selectedDate
  const canSubmit = selectedDate !== '' && (selectedDate !== 'other' || customDate !== '')

  async function handleResolve() {
    if (!dateToSet) return
    setLoading(true)
    setResolveError(null)

    try {
      const pollRes = await fetch(`/api/meetings/${meeting.id}/schedule-poll`, {
        method: 'PATCH',      })
      if (!pollRes.ok) {
        setResolveError(
          failureMessage(await failureBody(pollRes), 'The poll is still open and the date hasn\'t changed. Select Set date and close poll again.'),
        )
        return
      }

      const meetingRes = await fetch(`/api/meetings/${meeting.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: dateToSet }),
      })
      if (!meetingRes.ok) {
        // The poll is already closed, so retrying this button would fail. The
        // date control sits in the same Date section (#247).
        setResolveError('The poll is closed, but the meeting\'s date wasn\'t changed. Use Change date or time in the Date section to set it.')
        return
      }

      onResolved(dateToSet)
    } catch {
      setResolveError('The connection dropped, so the app can\'t tell whether the poll closed or the date changed. Reload the admin page, then select Manage on this meeting to check before trying again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-5 max-w-sm">
      <div className="space-y-2">
        <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
          Responses — {responses.length} of 8
        </p>
        {poll.proposed_dates.map(date => {
          const available = responses.filter(r => r.available_dates.includes(date))
          const names = available.map(r => r.member?.name).filter(Boolean).join(', ')
          return (
            <div key={date} className="text-sm">
              <span className="font-medium">{formatShortDate(date)}</span>
              <span className="ml-2" style={{ color: 'var(--muted)' }}>
                {available.length} — {names || 'no responses yet'}
              </span>
            </div>
          )
        })}
        {(() => {
          const cantMake = responses.filter(r => r.available_dates.length === 0)
          if (cantMake.length === 0) return null
          const names = cantMake.map(r => r.member?.name).filter(Boolean).join(', ')
          return (
            <div className="text-sm" style={{ borderTop: '1px solid var(--border)', paddingTop: '0.5rem' }}>
              <span className="font-medium">Can&apos;t make any date</span>
              <span className="ml-2" style={{ color: 'var(--muted)' }}>{names}</span>
            </div>
          )
        })()}
      </div>

      <div className="space-y-2">
        <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
          Set date and close poll
        </p>
        {poll.proposed_dates.map(date => (
          <label key={date} className="flex items-center gap-3 cursor-pointer text-sm">
            <input
              type="radio"
              name="resolve-date"
              value={date}
              checked={selectedDate === date}
              onChange={() => setSelectedDate(date)}
            />
            {formatShortDate(date)}
          </label>
        ))}
        <label className="flex items-center gap-3 cursor-pointer text-sm">
          <input
            type="radio"
            name="resolve-date"
            value="other"
            checked={selectedDate === 'other'}
            onChange={() => setSelectedDate('other')}
          />
          A different date
        </label>
        {selectedDate === 'other' && (
          <input
            type="date"
            aria-label="Custom meeting date"
            value={customDate}
            onChange={e => setCustomDate(e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm ml-6"
            style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)' }}
          />
        )}
      </div>

      {resolveError && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{resolveError}</AdminMessage></p>
      )}
      <button
        onClick={handleResolve}
        disabled={!canSubmit || loading}
        className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
      >
        {loading ? 'Saving…' : 'Set date and close poll'}
      </button>
    </div>
  )
}

// ── Complete Meeting ───────────────────────────────────────────────────────────
/**
 * Assign or change the book for a meeting. Admin-only (the meetings table is
 * admin-controlled; the PATCH route re-checks). There is no separate "complete"
 * step anymore — once the meeting's date passes, its book opens for ratings on
 * its own (#181).
 */
export function MeetingBookControl({ meeting, books, onUpdated }: { meeting: Meeting; books: Book[]; onUpdated: (m: Meeting) => void }) {
  const [bookId, setBookId] = useState(meeting.book_id ?? '')
  const [loading, setLoading] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const dirty = (bookId || null) !== (meeting.book_id ?? null)

  async function handleSave() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/meetings/${meeting.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookId: bookId || null }),
      })
      if (!res.ok) throw new Error()
      onUpdated({ ...meeting, book_id: bookId || null, book: books.find(b => b.id === bookId) })
      setSaved(true)
    } catch {
      setError('The book wasn\'t saved, so nothing has changed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-3 max-w-sm">
      <div>
        <label htmlFor={`book-${meeting.id}`} className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>Book</label>
        <select id={`book-${meeting.id}`} value={bookId} onChange={e => { setBookId(e.target.value); setSaved(false) }}
          className="w-full rounded-lg px-3 py-2 text-sm"
          style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)' }}>
          <option value="">No book yet</option>
          {books.map(b => <option key={b.id} value={b.id}>{b.title} — {b.author}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-3">
        <button onClick={handleSave} disabled={loading || !dirty}
          className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}>
          {loading ? 'Saving…' : 'Save'}
        </button>
        {saved && !dirty && <span className="text-sm" role="status" style={{ color: '#16a34a' }}>✓ Saved</span>}
      </div>
      {error && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{error}</AdminMessage></p>
      )}
    </div>
  )
}

// ── Vote Round Manager ─────────────────────────────────────────────────────────
export function VoteRoundManager({
  meetings,
  activeRound,
  voteCount,
  quorum,
  onRoundCreated,
  onRoundClosed,
}: {
  meetings: Meeting[]
  activeRound: VoteRound | null
  voteCount: number
  /** Votes needed before the ranked votes are counted. */
  quorum: number
  onRoundCreated: (round: VoteRound) => void
  onRoundClosed: () => void
}) {
  // Create round form state
  const [targetMeetingId, setTargetMeetingId] = useState('')
  const today = new Date()
  const defaultVoteOpens = today.toISOString().slice(0, 16)
  const defaultVoteCloses = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16)
  const [voteOpensAt, setVoteOpensAt] = useState(defaultVoteOpens)
  const [voteClosesAt, setVoteClosesAt] = useState(defaultVoteCloses)
  const [includeSuggestions, setIncludeSuggestions] = useState(false)
  const defaultSuggestionCloses = new Date(today.getTime() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16)
  const [suggestionClosesAt, setSuggestionClosesAt] = useState(defaultSuggestionCloses)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  // Active round actions
  const [emailStatus, setEmailStatus] = useState<Record<string, 'idle' | 'sending' | 'sent' | 'skipped' | 'error'>>({})
  const [closing, setClosing] = useState(false)
  const [closeResult, setCloseResult] = useState<string | null>(null)
  const [closeEmailFailed, setCloseEmailFailed] = useState(false)
  const [advancing, setAdvancing] = useState(false)
  const [advanceError, setAdvanceError] = useState<string | null>(null)
  const [confirmingCancel, setConfirmingCancel] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  // Change close date
  const [editingCloseDate, setEditingCloseDate] = useState(false)
  const [newCloseDate, setNewCloseDate] = useState('')
  const [savingCloseDate, setSavingCloseDate] = useState(false)
  const [closeDateError, setCloseDateError] = useState<string | null>(null)

  async function handleCreate() {
    const effectiveVoteOpens = includeSuggestions ? suggestionClosesAt : voteOpensAt
    if (!effectiveVoteOpens || !voteClosesAt) return
    setCreating(true)
    setCreateError(null)
    try {
      const res = await fetch('/api/vote-rounds', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',        },
        body: JSON.stringify({
          targetMeetingId: targetMeetingId || null,
          voteOpensAt: new Date(effectiveVoteOpens).toISOString(),
          voteClosesAt: new Date(voteClosesAt).toISOString(),
          ...(includeSuggestions && {
            suggestionOpensAt: new Date(today).toISOString(),
            suggestionClosesAt: new Date(suggestionClosesAt).toISOString(),
          }),
        }),
      })
      if (!res.ok) throw new Error('Failed')
      const { round } = await res.json()
      onRoundCreated(round)
    } catch {
      setCreateError('Could not create vote round. Try again.')
    }
    setCreating(false)
  }

  async function handleCancel() {
    if (!activeRound) return
    setCancelling(true)
    setCancelError(null)
    try {
      const res = await fetch(`/api/vote-rounds/${activeRound.id}/cancel`, { method: 'POST' })
      if (!res.ok) throw new Error()
      onRoundClosed()
    } catch {
      setCancelError('Couldn\'t cancel the round. Try again.')
      setCancelling(false)
    }
  }

  async function handleAdvance() {
    if (!activeRound) return
    setAdvancing(true)
    setAdvanceError(null)
    try {
      const res = await fetch(`/api/vote-rounds/${activeRound.id}/advance`, {
        method: 'POST',
      })
      if (!res.ok) throw new Error()
      // Only reflect the advance once the server confirms it.
      onRoundCreated({ ...activeRound, status: 'voting' })
    } catch {
      setAdvanceError('Couldn\'t open voting. Try again.')
    }
    setAdvancing(false)
  }

  function startEditingCloseDate(currentIso: string) {
    // datetime-local wants local wall-clock time, no timezone suffix
    const d = new Date(currentIso)
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    setNewCloseDate(local.toISOString().slice(0, 16))
    setCloseDateError(null)
    setEditingCloseDate(true)
  }

  async function handleSaveCloseDate() {
    if (!activeRound || !newCloseDate) return
    const iso = new Date(newCloseDate).toISOString()
    if (new Date(iso) <= new Date()) {
      setCloseDateError('Close date must be in the future. To end voting now, use Close voting below.')
      return
    }
    setSavingCloseDate(true)
    setCloseDateError(null)
    try {
      const res = await fetch(`/api/vote-rounds/${activeRound.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voteClosesAt: iso }),
      })
      // Names the cost with the date already on screen (#247).
      const unchanged = `The close date wasn't changed, so voting still closes on ${formatShortDate(
        activeRound.extended_closes_at ?? activeRound.vote_closes_at,
      )}. Select Save again.`
      if (!res.ok) {
        setCloseDateError(failureMessage(await failureBody(res), unchanged))
      } else {
        // Reflect the change locally, writing the same column the server did
        const column = activeRound.status === 'extended' ? 'extended_closes_at' : 'vote_closes_at'
        onRoundCreated({ ...activeRound, [column]: iso })
        setEditingCloseDate(false)
      }
    } catch {
      setCloseDateError(
        `The close date wasn't changed, so voting still closes on ${formatShortDate(
          activeRound.extended_closes_at ?? activeRound.vote_closes_at,
        )}. Select Save again.`,
      )
    }
    setSavingCloseDate(false)
  }

  async function sendEmail(emailType: 'suggestion_opens' | 'vote_opens' | 'quorum_warning' | 'winner') {
    if (!activeRound) return
    setEmailStatus(s => ({ ...s, [emailType]: 'sending' }))
    try {
      const res = await fetch(`/api/vote-rounds/${activeRound.id}/emails`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',        },
        body: JSON.stringify({ emailType }),
      })
      const data = await res.json()
      setEmailStatus(s => ({ ...s, [emailType]: data.skipped ? 'skipped' : res.ok ? 'sent' : 'error' }))
    } catch {
      setEmailStatus(s => ({ ...s, [emailType]: 'error' }))
    }
  }

  async function handleClose() {
    if (!activeRound) return
    setClosing(true)
    try {
      const res = await fetch(`/api/vote-rounds/${activeRound.id}/close`, {
        method: 'POST',      })
      if (!res.ok) throw new Error('Failed')
      const { winnerBookId, emailSent } = await res.json()
      setCloseResult(winnerBookId)
      if (emailSent) {
        onRoundClosed()
      } else {
        // Book was assigned but the announcement email didn't send. Keep the
        // round in state so the retry button below can reach sendEmail('winner').
        setCloseEmailFailed(true)
      }
    } catch {
      setCloseResult('error')
    }
    setClosing(false)
  }

  const inputStyle = { border: '1px solid var(--border)', backgroundColor: 'var(--background)' }
  const labelStyle = 'text-xs uppercase tracking-widest block mb-1'

  if (closeResult && closeResult !== 'error') {
    const winnerStatus = emailStatus['winner'] ?? 'idle'
    // The email is settled once the close route sent it, or a retry here landed.
    const emailSettled = !closeEmailFailed || winnerStatus === 'sent' || winnerStatus === 'skipped'

    if (emailSettled) {
      return (
        <p className="text-sm" style={{ color: '#16a34a' }}>
          ✓ Round finished, winner assigned, and the announcement emailed to the club.
        </p>
      )
    }

    return (
      <div className="space-y-3 max-w-sm">
        <p className="text-sm" style={{ color: '#b45309' }}>
          ✓ Round finished and winner assigned, but the announcement email didn&apos;t send. Retry below.
        </p>
        <button
          onClick={() => sendEmail('winner')}
          disabled={winnerStatus === 'sending'}
          className="w-full text-left text-sm px-3 py-2.5 rounded-lg disabled:opacity-50"
          style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
        >
          {winnerStatus === 'sending' ? 'Sending…'
            : winnerStatus === 'error' ? '✗ Send winner announcement (retry)'
            : 'Send winner announcement'}
        </button>
      </div>
    )
  }

  if (activeRound) {
    const quorumMet = voteCount >= quorum
    const closeDate = activeRound.extended_closes_at ?? activeRound.vote_closes_at
    const statusLabels: Record<VoteRound['status'], string> = {
      suggesting: 'Collecting suggestions',
      voting: 'Voting open',
      extended: 'Voting extended',
      complete: 'Complete',
      fallback: 'Resolved by interest count',
      cancelled: 'Cancelled',
    }

    return (
      <div className="space-y-5 max-w-sm">
        <div className="rounded-xl px-4 py-3 space-y-1" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}>
          <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>Active round</p>
          <p className="text-sm font-medium">{statusLabels[activeRound.status]}</p>
          {editingCloseDate ? (
            <div className="space-y-2 py-1">
              <label htmlFor="new-close-date" className={labelStyle} style={{ color: 'var(--muted)' }}>
                New close date
              </label>
              <input
                id="new-close-date"
                type="datetime-local"
                value={newCloseDate}
                onChange={e => setNewCloseDate(e.target.value)}
                className="w-full text-sm px-3 py-2 rounded-lg"
                style={{ ...inputStyle, minHeight: '44px' }}
              />
              {closeDateError && (
                <p className="text-sm" style={{ color: '#dc2626' }}><AdminMessage>{closeDateError}</AdminMessage></p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={handleSaveCloseDate}
                  disabled={savingCloseDate}
                  className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
                >
                  {savingCloseDate ? 'Saving…' : 'Save'}
                </button>
                <button
                  onClick={() => setEditingCloseDate(false)}
                  disabled={savingCloseDate}
                  className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
                  style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm flex items-center gap-2 flex-wrap" style={{ color: 'var(--muted)' }}>
              <span>Closes {formatShortDate(closeDate)}</span>
              <button
                onClick={() => startEditingCloseDate(closeDate)}
                aria-label="Change vote close date"
                className="text-sm px-2 py-1 rounded-md"
                style={{ border: '1px solid var(--border)', color: 'var(--accent)', minHeight: '44px' }}
              >
                Change
              </button>
            </p>
          )}
          <p className="text-sm" style={{ color: quorumMet ? '#16a34a' : '#ca8a04' }}>
            {voteCount} of {quorum} required votes submitted
            {!quorumMet && ' — quorum not yet met'}
          </p>
          {activeRound.target_meeting && (
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              For meeting: {formatShortDate((activeRound.target_meeting as { date: string }).date)}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>Emails</p>
          {activeRound.status === 'suggesting' && (
            <>
              {(['suggestion_opens'] as const).map(type => {
                const labels = { suggestion_opens: 'Send suggestion invite email' }
                const status = emailStatus[type] ?? 'idle'
                return (
                  <button
                    key={type}
                    onClick={() => sendEmail(type)}
                    disabled={status === 'sending' || status === 'sent' || status === 'skipped'}
                    className="w-full text-left text-sm px-3 py-2.5 rounded-lg disabled:opacity-50"
                    style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
                  >
                    {status === 'sending' ? 'Sending…' : (
                      <>
                        {status === 'sent' && <><span aria-hidden="true">✓ </span><span className="sr-only">Sent: </span></>}
                        {status === 'skipped' && <><span aria-hidden="true">↩ </span><span className="sr-only">Already sent (check spam): </span></>}
                        {status === 'error' && <><span aria-hidden="true">✗ </span><span className="sr-only">Failed — retry: </span></>}
                        {labels[type]}
                        {status === 'skipped' && ' (already sent — check spam)'}
                        {status === 'error' && ' (retry)'}
                      </>
                    )}
                  </button>
                )
              })}
            </>
          )}
          {activeRound.status !== 'suggesting' && (['vote_opens', 'quorum_warning', 'winner'] as const).map(type => {
            const labels = {
              vote_opens: 'Send "voting open" email',
              quorum_warning: 'Send quorum warning (to non-voters)',
              winner: 'Send winner announcement',
            }
            const status = emailStatus[type] ?? 'idle'
            return (
              <button
                key={type}
                onClick={() => sendEmail(type)}
                disabled={status === 'sending' || status === 'sent' || status === 'skipped'}
                className="w-full text-left text-sm px-3 py-2.5 rounded-lg disabled:opacity-50"
                style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
              >
                {status === 'sending' ? 'Sending…'
                  : status === 'sent' ? `✓ ${labels[type]}`
                  : status === 'skipped' ? `↩ ${labels[type]} (already sent — check spam)`
                  : status === 'error' ? `✗ ${labels[type]} (retry)`
                  : labels[type]}
              </button>
            )
          })}
        </div>

        {activeRound.status === 'suggesting' && (
          <div>
            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--muted)' }}>Advance round</p>
            <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
              This will shortlist the top 7 books by interest and open voting immediately, before the suggestion window closes.
            </p>
            <button
              onClick={handleAdvance}
              disabled={advancing}
              className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
            >
              {advancing ? 'Opening voting…' : 'Open voting now'}
            </button>
            {advanceError && (
              <p role="alert" className="text-xs mt-2" style={{ color: '#dc2626' }}><AdminMessage>{advanceError}</AdminMessage></p>
            )}
          </div>
        )}

        <div>
          <p className="text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--muted)' }}>Finish round</p>
          <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
            This will count the ranked votes, assign the winning book to the meeting, and email
            the club the result.
            {!quorumMet && ' ⚠️ Quorum hasn\'t been met, so the book with the most interest will win instead.'}
          </p>
          <button
            onClick={handleClose}
            disabled={closing}
            className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
            style={{ backgroundColor: '#dc2626', color: '#fff', minHeight: '44px' }}
          >
            {closing ? 'Finishing…' : 'Finish round & announce winner'}
          </button>
          {closeResult === 'error' && (
            <p className="text-xs mt-2" style={{ color: '#dc2626' }}>Something went wrong. Try again.</p>
          )}
        </div>

        <div>
          <p className="text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--muted)' }}>Cancel round</p>
          <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
            Close this round without picking a book. To announce a winner, use &ldquo;Finish round
            &amp; announce winner&rdquo; instead; this option is for rounds that someone started
            accidentally. No one will get an email, and all existing votes will be discarded.
          </p>
          {confirmingCancel ? (
            <div className="space-y-2">
              <p className="text-sm">
                {voteCount > 0
                  ? `Cancel this round? The ${voteCount} vote${voteCount === 1 ? '' : 's'} cast so far will be discarded.`
                  : 'Cancel this round? No votes have been cast yet.'}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={handleCancel}
                  disabled={cancelling}
                  className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
                  style={{ backgroundColor: '#dc2626', color: '#fff', minHeight: '44px' }}
                >
                  {cancelling ? 'Cancelling…' : 'Yes, cancel it'}
                </button>
                <button
                  onClick={() => { setConfirmingCancel(false); setCancelError(null) }}
                  disabled={cancelling}
                  className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
                  style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
                >
                  Keep it
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmingCancel(true)}
              className="text-sm px-4 py-2.5 rounded-lg"
              style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
            >
              Cancel round
            </button>
          )}
          {cancelError && (
            <p role="alert" className="text-xs mt-2" style={{ color: '#dc2626' }}><AdminMessage>{cancelError}</AdminMessage></p>
          )}
        </div>
      </div>
    )
  }

  // No active round — show create form
  return (
    <div className="space-y-4 max-w-sm">
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Start a new vote round. The top 7 books by interest will be automatically shortlisted.
      </p>

      <div>
        <label htmlFor="vote-target-meeting" className={labelStyle} style={{ color: 'var(--muted)' }}>Target meeting (optional)</label>
        <select
          id="vote-target-meeting"
          value={targetMeetingId}
          onChange={e => setTargetMeetingId(e.target.value)}
          className="w-full rounded-lg px-3 py-2 text-sm"
          style={inputStyle}
        >
          <option value="">No specific meeting</option>
          {meetings.map(m => (
            <option key={m.id} value={m.id}>
              {formatShortDate(m.date)} — no book yet
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={includeSuggestions}
            onChange={e => setIncludeSuggestions(e.target.checked)}
            className="rounded"
          />
          <span className="text-sm" style={{ color: 'var(--muted)' }}>Include a suggestion window before voting</span>
        </label>
      </div>

      {includeSuggestions ? (
        <div>
          <label htmlFor="suggestion-closes-at" className={labelStyle} style={{ color: 'var(--muted)' }}>Suggestions close (voting opens immediately after)</label>
          <input
            id="suggestion-closes-at"
            type="datetime-local"
            value={suggestionClosesAt}
            onChange={e => setSuggestionClosesAt(e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={inputStyle}
          />
        </div>
      ) : (
        <div>
          <label htmlFor="vote-opens-at" className={labelStyle} style={{ color: 'var(--muted)' }}>Voting opens</label>
          <input
            id="vote-opens-at"
            type="datetime-local"
            value={voteOpensAt}
            onChange={e => setVoteOpensAt(e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={inputStyle}
          />
        </div>
      )}

      <div>
        <label htmlFor="vote-closes-at" className={labelStyle} style={{ color: 'var(--muted)' }}>Voting closes</label>
        <input
          id="vote-closes-at"
          type="datetime-local"
          value={voteClosesAt}
          onChange={e => setVoteClosesAt(e.target.value)}
          className="w-full rounded-lg px-3 py-2 text-sm"
          style={inputStyle}
        />
      </div>

      {createError && (
        <p className="text-xs" role="alert" style={{ color: '#dc2626' }}><AdminMessage>{createError}</AdminMessage></p>
      )}

      <button
        onClick={handleCreate}
        disabled={!(includeSuggestions ? suggestionClosesAt : voteOpensAt) || !voteClosesAt || creating}
        className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
      >
        {creating ? 'Creating…' : 'Start vote round'}
      </button>
    </div>
  )
}
