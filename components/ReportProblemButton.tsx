'use client'

import { useState, useRef, useEffect } from 'react'
import { useMember } from '@/lib/MemberContext'

/**
 * `membersOnly` is for clubs whose reports go to admins by email. The server
 * takes the member's name from their sign-in, so the form doesn't ask for it.
 */
export default function ReportProblemButton({ membersOnly }: { membersOnly: boolean }) {
  const { memberId } = useMember()
  const [modalOpen, setModalOpen] = useState(false)
  const [description, setDescription] = useState('')
  const [reporterName, setReporterName] = useState('')
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Focus textarea when modal opens
  useEffect(() => {
    if (modalOpen) {
      setTimeout(() => textareaRef.current?.focus(), 50)
    } else {
      setDescription('')
      setReporterName('')
      setStatus('idle')
    }
  }, [modalOpen])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!description.trim()) return
    setStatus('loading')
    try {
      const res = await fetch('/api/report-problem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: description.trim(),
          reporterName: reporterName.trim() || null,
          page: window.location.href,
        }),
      })
      if (!res.ok) throw new Error('Failed')
      setStatus('done')
    } catch {
      setStatus('error')
    }
  }

  if (membersOnly && !memberId) return null

  return (
    <>
      {/* Floating button */}
      <div className="fixed bottom-6 right-6 z-40 group">
        <button
          onClick={() => setModalOpen(true)}
          aria-label="Report a problem"
          className="flex items-center gap-2 rounded-full px-3 py-3 text-white text-sm font-medium shadow-lg transition-all duration-300 overflow-hidden"
          style={{
            backgroundColor: 'var(--accent)',
            maxWidth: '2.75rem',
            // expand on hover handled by group-hover via inline style override below
          }}
          onMouseEnter={e => {
            ;(e.currentTarget as HTMLButtonElement).style.maxWidth = '12rem'
            ;(e.currentTarget as HTMLButtonElement).style.paddingRight = '1rem'
          }}
          onMouseLeave={e => {
            ;(e.currentTarget as HTMLButtonElement).style.maxWidth = '2.75rem'
            ;(e.currentTarget as HTMLButtonElement).style.paddingRight = '0.75rem'
          }}
        >
          <span className="shrink-0 text-base leading-none font-bold">?</span>
          <span className="whitespace-nowrap overflow-hidden text-xs">Report a problem</span>
        </button>
      </div>

      {/* Modal overlay */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}
          onClick={e => { if (e.target === e.currentTarget) setModalOpen(false) }}
        >
          <div
            className="w-full max-w-md rounded-2xl p-6 shadow-xl"
            style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
          >
            {status === 'done' ? (
              <div className="text-center py-4">
                <p className="text-2xl mb-2">Thanks!</p>
                <p className="text-sm" style={{ color: 'var(--muted)' }}>
                  We&apos;ll look into it.
                </p>
                <button
                  onClick={() => setModalOpen(false)}
                  className="mt-4 text-sm px-4 py-2 rounded-lg"
                  style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit}>
                <h2 className="text-lg font-semibold mb-1">Report a problem</h2>
                <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
                  Something not working? Let us know.
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="text-sm font-medium block mb-1" htmlFor="rp-description">
                      What went wrong?
                    </label>
                    <textarea
                      id="rp-description"
                      ref={textareaRef}
                      value={description}
                      onChange={e => setDescription(e.target.value)}
                      rows={4}
                      required
                      placeholder="Describe what you were doing and what happened..."
                      className="w-full rounded-lg px-3 py-2 text-sm resize-none"
                      style={{
                        border: '1px solid var(--border)',
                        backgroundColor: 'var(--background)',
                        color: 'inherit',
                      }}
                    />
                  </div>

                  {!membersOnly && (
                    <div>
                      <label className="text-sm font-medium block mb-1" htmlFor="rp-name">
                        Your name <span style={{ color: 'var(--muted)', fontWeight: 400 }}>(optional)</span>
                      </label>
                      <input
                        id="rp-name"
                        type="text"
                        value={reporterName}
                        onChange={e => setReporterName(e.target.value)}
                        placeholder="So we know who to follow up with"
                        className="w-full rounded-lg px-3 py-2 text-sm"
                        style={{
                          border: '1px solid var(--border)',
                          backgroundColor: 'var(--background)',
                          color: 'inherit',
                        }}
                      />
                    </div>
                  )}
                </div>

                {status === 'error' && (
                  <p className="text-sm mt-3 text-red-500">
                    Something went wrong sending this. Please try again.
                  </p>
                )}

                <div className="flex gap-3 mt-5">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="flex-1 py-2 rounded-lg text-sm"
                    style={{ border: '1px solid var(--border)', color: 'var(--muted)' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={status === 'loading' || !description.trim()}
                    className="flex-1 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {status === 'loading' ? 'Sending…' : 'Send report'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  )
}
