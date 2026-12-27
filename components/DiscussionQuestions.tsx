'use client'

import AdminMessage from '@/components/AdminMessage'
import { useState, useEffect, useRef } from 'react'
import { useMember } from '@/lib/MemberContext'
import { getDiscussionQuestions } from '@/lib/data'
import { useClubToday } from '@/lib/ClubSettingsContext'
import { isQuestionsClosed } from '@/lib/utils'
import type { DiscussionQuestion } from '@/lib/types'
import { ERROR_CODES, MEETING_DELETED, failureBody, failureMessage } from '@/lib/shared-messages'

export default function DiscussionQuestions({
  meetingId,
  meetingDate,
}: {
  meetingId: string
  meetingDate: string
}) {
  const { memberId } = useMember()
  const [questions, setQuestions] = useState<DiscussionQuestion[]>([])
  const [isAdmin, setIsAdmin] = useState(false)
  const [newText, setNewText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editError, setEditError] = useState<string | null>(null)
  // Upvote and delete failures, shown under the question they're about (#247).
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const closed = isQuestionsClosed(meetingDate, useClubToday())

  async function load() {
    const data = await getDiscussionQuestions(meetingId, memberId)
    setQuestions(data)
  }

  useEffect(() => {
    load()
    fetch('/api/admin/check')
      .then(r => r.json())
      .then(({ isAdmin }) => { if (isAdmin) setIsAdmin(true) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId, memberId])

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!newText.trim() || !memberId) return
    setSubmitting(true)
    setSubmitError(null)
    const res = await fetch(`/api/meetings/${meetingId}/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionText: newText }),
    })
    setSubmitting(false)
    if (!res.ok) {
      setSubmitError(
        failureMessage(await failureBody(res), 'Your question wasn\'t added. What you typed is still there, so select Add question again.', {
          [ERROR_CODES.questionWindowClosed]: 'Questions for this meeting have closed, so yours wasn\'t added.',
          [ERROR_CODES.meetingNotFound]: MEETING_DELETED,
        }),
      )
      return
    }
    setNewText('')
    await load()
    textareaRef.current?.focus()
  }

  async function handleUpvote(questionId: string) {
    if (!memberId) return
    setRowError(null)
    const res = await fetch(`/api/questions/${questionId}/upvote`, {
      method: 'POST',
    })
    // Used to fail silently, leaving the count as it was with no word why.
    if (!res.ok) {
      setRowError({
        id: questionId,
        message: failureMessage(await failureBody(res), 'Your upvote didn\'t go through, so the count hasn\'t changed. Select ▲ again.', {
          [ERROR_CODES.questionWindowClosed]: 'Questions for this meeting have closed, so upvotes can\'t change.',
        }),
      })
      return
    }
    const { upvoted, upvote_count } = await res.json()
    setQuestions(prev =>
      prev
        .map(q =>
          q.id === questionId
            ? {
                ...q,
                // No count when the server couldn't read one after saving.
                upvote_count: upvote_count ?? q.upvote_count + (upvoted ? 1 : -1),
                upvoted_by_me: upvoted,
              }
            : q
        )
        .sort(
          (a, b) =>
            b.upvote_count - a.upvote_count ||
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        )
    )
  }

  function startEdit(q: DiscussionQuestion) {
    setEditingId(q.id)
    setEditText(q.question_text)
    setEditError(null)
  }

  function cancelEdit() {
    setEditingId(null)
    setEditText('')
    setEditError(null)
  }

  async function handleEdit(e: React.FormEvent, questionId: string) {
    e.preventDefault()
    if (!editText.trim() || !memberId) return
    setEditError(null)
    const res = await fetch(`/api/questions/${questionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionText: editText }),
    })
    if (!res.ok) {
      setEditError(
        failureMessage(await failureBody(res), 'Your edit wasn\'t saved. What you typed is still there, so select Save again.', {
          [ERROR_CODES.questionWindowClosed]: 'Questions for this meeting have closed, so your edit wasn\'t saved.',
          [ERROR_CODES.questionNotFound]: 'This question was deleted. Refresh the page to see the current questions.',
        }),
      )
      return
    }
    setEditingId(null)
    await load()
  }

  async function handleDelete(questionId: string, askerName: string) {
    if (!confirm(`Delete "${askerName}'s" question?`)) return
    setRowError(null)
    const res = await fetch(`/api/questions/${questionId}`, {
      method: 'DELETE',
    })
    // Used to ignore the result, so a failed delete looked like nothing happened.
    if (!res.ok) {
      setRowError({
        id: questionId,
        message: failureMessage(await failureBody(res), 'The question wasn\'t deleted, so it\'s still here. Select × again.'),
      })
      return
    }
    await load()
  }

  const upvotedStyle = {
    backgroundColor: 'var(--accent)',
    color: '#fff',
    border: '1px solid var(--accent)',
  }
  const notUpvotedStyle = {
    backgroundColor: 'transparent',
    color: 'var(--muted)',
    border: '1px solid var(--border)',
  }

  return (
    <section aria-labelledby="discussion-questions-heading">
      <h3
        id="discussion-questions-heading"
        className="text-xs uppercase tracking-widest mb-3"
        style={{ color: 'var(--muted)' }}
      >
        Discussion Questions
      </h3>

      {questions.length > 0 && (
        <ul role="list" className="space-y-2 mb-4">
          {questions.map(q => (
            <li
              key={q.id}
              role="listitem"
              className="rounded-lg p-3"
              style={{
                backgroundColor: 'var(--background)',
                border: '1px solid var(--border)',
              }}
            >
              {editingId === q.id ? (
                <form onSubmit={e => handleEdit(e, q.id)} className="space-y-2">
                  <label
                    htmlFor={`edit-question-${q.id}`}
                    className="sr-only"
                  >
                    Edit your question
                  </label>
                  <textarea
                    id={`edit-question-${q.id}`}
                    value={editText}
                    onChange={e => setEditText(e.target.value)}
                    autoFocus
                    rows={2}
                    className="w-full rounded-lg px-3 py-2 text-sm resize-none"
                    style={{
                      border: '1px solid var(--border)',
                      backgroundColor: 'var(--card)',
                    }}
                  />
                  {editError && (
                    <p role="alert" className="text-xs" style={{ color: '#ef4444' }}>
                      <AdminMessage>{editError}</AdminMessage>
                    </p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={!editText.trim()}
                      className="text-xs px-3 py-1.5 rounded-lg disabled:opacity-50"
                      style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={cancelEdit}
                      className="text-xs px-3 py-1.5 rounded-lg"
                      style={{
                        border: '1px solid var(--border)',
                        color: 'var(--muted)',
                        minHeight: '44px',
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm leading-relaxed">{q.question_text}</p>
                    <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
                      Asked by {q.asker_name}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {/* Upvote button */}
                    <button
                      onClick={() => handleUpvote(q.id)}
                      disabled={!memberId || q.asked_by === memberId || closed}
                      aria-pressed={q.upvoted_by_me}
                      aria-label={
                        q.asked_by === memberId
                          ? 'Cannot upvote your own question'
                          : q.upvoted_by_me
                          ? `Remove upvote from question by ${q.asker_name}`
                          : `Upvote question by ${q.asker_name}`
                      }
                      className="text-xs px-2.5 rounded-lg transition-colors disabled:opacity-40"
                      style={{
                        minHeight: '44px',
                        minWidth: '44px',
                        ...(q.upvoted_by_me ? upvotedStyle : notUpvotedStyle),
                      }}
                    >
                      ▲ {q.upvote_count}
                    </button>

                    {/* Edit button — submitter only, while open */}
                    {!closed && q.asked_by === memberId && (
                      <button
                        onClick={() => startEdit(q)}
                        aria-label="Edit your question"
                        className="text-xs px-2.5 rounded-lg transition-colors"
                        style={{
                          minHeight: '44px',
                          minWidth: '44px',
                          border: '1px solid var(--border)',
                          color: 'var(--muted)',
                        }}
                      >
                        Edit
                      </button>
                    )}

                    {/* Admin delete button */}
                    {isAdmin && (
                      <button
                        onClick={() => handleDelete(q.id, q.asker_name)}
                        aria-label={`Delete question by ${q.asker_name}`}
                        className="text-xs px-2.5 rounded-lg transition-colors"
                        style={{
                          minHeight: '44px',
                          minWidth: '44px',
                          border: '1px solid var(--border)',
                          color: '#ef4444',
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
              )}
              {rowError?.id === q.id && (
                <p role="alert" className="text-xs mt-2" style={{ color: '#ef4444' }}>
                  <AdminMessage>{rowError.message}</AdminMessage>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Add question form */}
      {!closed && memberId ? (
        <form onSubmit={handleAdd} className="space-y-2">
          <label
            htmlFor={`new-question-${meetingId}`}
            className="text-xs"
            style={{ color: 'var(--muted)' }}
          >
            Add a question for the group
          </label>
          <textarea
            id={`new-question-${meetingId}`}
            ref={textareaRef}
            value={newText}
            onChange={e => setNewText(e.target.value)}
            placeholder="What did you think about…"
            rows={2}
            className="w-full rounded-lg px-3 py-2 text-sm resize-none"
            style={{
              border: '1px solid var(--border)',
              backgroundColor: 'var(--background)',
            }}
          />
          {submitError && (
            <p role="alert" className="text-xs" style={{ color: '#ef4444' }}>
              <AdminMessage>{submitError}</AdminMessage>
            </p>
          )}
          <button
            type="submit"
            disabled={!newText.trim() || submitting}
            className="text-sm px-4 rounded-lg disabled:opacity-50 transition-colors"
            style={{
              backgroundColor: 'var(--accent)',
              color: '#fff',
              minHeight: '44px',
            }}
          >
            {submitting ? 'Adding…' : 'Add question'}
          </button>
        </form>
      ) : !closed && !memberId ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Sign in to add a discussion question.
        </p>
      ) : questions.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          No questions were submitted for this meeting.
        </p>
      ) : null}
    </section>
  )
}
