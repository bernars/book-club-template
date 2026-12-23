'use client'

import { useState, useEffect, useRef, useId } from 'react'
import type { Tag } from '@/lib/types'
import { getTagsForMember } from '@/lib/data'
import { ERROR_CODES, failureBody, failureMessage } from '@/lib/shared-messages'

// Each action passes its own fallback wording; these rules apply to all of
// them (#247). The server's own text is never shown.
const TAG_RULES = {
  [ERROR_CODES.tagNotFound]: 'This tag has been deleted, so it can\'t be changed.',
  [ERROR_CODES.shelfEntryNotFound]: 'This book isn\'t on your shelf anymore, so its tags can\'t be changed.',
}

/** The wording to show for a failed tag request, or null when it worked. */
async function tagFailure(res: Response, fallback: string): Promise<string | null> {
  if (res.ok) return null
  return failureMessage(await failureBody(res), fallback, TAG_RULES)
}

async function apiCreateTag(
  name: string,
  isPublic: boolean
): Promise<{ tag: Tag | null; error: string | null }> {
  const res = await fetch('/api/shelf/tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, isPublic }),
  })
  const error = await tagFailure(res, 'Your new tag wasn\'t created. What you typed is still there, so select Add tag again.')
  if (error) return { tag: null, error }
  const json = await res.json()
  return { tag: json.tag as Tag, error: null }
}

async function apiUpdateTag(
  tagId: string,
  updates: { name?: string; isPublic?: boolean }
): Promise<{ error: string | null }> {
  const res = await fetch(`/api/shelf/tags/${tagId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  })
  return { error: await tagFailure(res, 'The tag wasn\'t renamed. What you typed is still there, so select Save again.') }
}

async function apiDeleteTag(
  tagId: string
): Promise<{ error: string | null }> {
  const res = await fetch(`/api/shelf/tags/${tagId}`, {
    method: 'DELETE',
  })
  return { error: await tagFailure(res, 'The tag wasn\'t deleted, so it\'s still on your shelf. Select Delete tag again.') }
}

async function apiAddTagToEntry(
  shelfEntryId: string,
  tagId: string
): Promise<{ error: string | null }> {
  const res = await fetch(`/api/shelf/entries/${shelfEntryId}/tags`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tagId }),
  })
  return { error: await tagFailure(res, 'The tag wasn\'t added to this book. Select it again.') }
}

async function apiRemoveTagFromEntry(
  shelfEntryId: string,
  tagId: string
): Promise<{ error: string | null }> {
  const res = await fetch(`/api/shelf/entries/${shelfEntryId}/tags/${tagId}`, {
    method: 'DELETE',
  })
  return { error: await tagFailure(res, 'The tag wasn\'t removed, so it\'s still on this book. Select × on it again.') }
}

interface TagInputProps {
  shelfEntryId: string
  memberId: string
  initialTags?: Tag[]
  onChange?: (tags: Tag[]) => void
}

export default function TagInput({
  shelfEntryId,
  memberId,
  initialTags = [],
  onChange,
}: TagInputProps) {
  const listboxId = useId()

  const [appliedTags, setAppliedTags] = useState<Tag[]>(initialTags)
  const [memberTags, setMemberTags] = useState<Tag[]>([])
  const [inputValue, setInputValue] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newIsPublic, setNewIsPublic] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Editing an existing tag
  const [editingTag, setEditingTag] = useState<Tag | null>(null)
  const [editName, setEditName] = useState('')
  const [editIsPublic, setEditIsPublic] = useState(true)

  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    getTagsForMember(memberId).then(setMemberTags)
  }, [memberId])

  // Close dropdown on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
        setCreating(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const appliedIds = new Set(appliedTags.map(t => t.id))

  const filtered = memberTags.filter(
    t =>
      !appliedIds.has(t.id) &&
      t.name.toLowerCase().includes(inputValue.toLowerCase())
  )

  const hasExactMatch = memberTags.some(
    t => t.name.toLowerCase() === inputValue.trim().toLowerCase()
  )

  function notifyChange(tags: Tag[]) {
    setAppliedTags(tags)
    onChange?.(tags)
  }

  async function handleSelect(tag: Tag) {
    setInputValue('')
    setIsOpen(false)
    const { error: err } = await apiAddTagToEntry(shelfEntryId, tag.id)
    if (err) { setError(err); return }
    notifyChange([...appliedTags, tag])
  }

  async function handleRemove(tag: Tag) {
    const { error: err } = await apiRemoveTagFromEntry(shelfEntryId, tag.id)
    if (err) { setError(err); return }
    notifyChange(appliedTags.filter(t => t.id !== tag.id))
  }

  function openCreate() {
    setNewName(inputValue.trim())
    setNewIsPublic(true)
    setCreating(true)
    setIsOpen(false)
  }

  async function handleCreate() {
    const name = newName.trim()
    if (!name) return
    setSaving(true)
    setError(null)
    const { tag, error: err } = await apiCreateTag(name, newIsPublic)
    if (err || !tag) {
      setError(err ?? 'Your new tag wasn\'t created. What you typed is still there, so select Add tag again.')
      setSaving(false)
      return
    }
    // The tag exists now, whatever happens next, so keep it. Leaving the form
    // open here used to let Add tag create a duplicate (#247).
    setMemberTags(prev => [...prev, tag].sort((a, b) => a.name.localeCompare(b.name)))
    const { error: addErr } = await apiAddTagToEntry(shelfEntryId, tag.id)
    if (addErr) {
      setError('Your new tag was created, but it wasn\'t added to this book. Select it from your tags to add it.')
      setCreating(false)
      setNewName('')
      setInputValue('')
      setSaving(false)
      return
    }
    notifyChange([...appliedTags, tag])
    setCreating(false)
    setNewName('')
    setInputValue('')
    setSaving(false)
  }

  function openEdit(tag: Tag) {
    setEditingTag(tag)
    setEditName(tag.name)
    setEditIsPublic(tag.is_public)
  }

  async function handleSaveEdit() {
    if (!editingTag) return
    const name = editName.trim()
    if (!name) return
    setSaving(true)
    setError(null)
    const { error: err } = await apiUpdateTag(editingTag.id, { name, isPublic: editIsPublic })
    if (err) { setError(err); setSaving(false); return }
    const updated: Tag = { ...editingTag, name, is_public: editIsPublic }
    setMemberTags(prev =>
      prev.map(t => (t.id === editingTag.id ? updated : t)).sort((a, b) => a.name.localeCompare(b.name))
    )
    notifyChange(appliedTags.map(t => (t.id === editingTag.id ? updated : t)))
    setEditingTag(null)
    setSaving(false)
  }

  async function handleDelete(tag: Tag) {
    setSaving(true)
    setError(null)
    const { error: err } = await apiDeleteTag(tag.id)
    if (err) { setError(err); setSaving(false); return }
    setMemberTags(prev => prev.filter(t => t.id !== tag.id))
    notifyChange(appliedTags.filter(t => t.id !== tag.id))
    setEditingTag(null)
    setSaving(false)
  }

  return (
    <div ref={containerRef}>
      {/* Applied tag pills */}
      {appliedTags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 mb-2" aria-label="Applied tags">
          {appliedTags.map(tag => (
            <li key={tag.id} className="flex items-center gap-1">
              <span
                className="flex items-center gap-1 text-sm px-2 py-0.5 rounded-full"
                style={{
                  backgroundColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
              >
                {!tag.is_public && (
                  <span aria-label="Private" title="Private">🔒</span>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(tag)}
                  className="hover:underline focus:underline"
                  aria-label={`Edit tag ${tag.name}`}
                  style={{ minHeight: '28px' }}
                >
                  {tag.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleRemove(tag)}
                  aria-label={`Remove tag ${tag.name}`}
                  className="ml-0.5 opacity-60 hover:opacity-100"
                  style={{ minHeight: '28px' }}
                >
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {/* Edit tag form */}
      {editingTag && (
        <div
          className="rounded-xl p-3 mb-2 flex flex-col gap-2"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        >
          <p className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>
            Edit tag
          </p>
          <input
            type="text"
            value={editName}
            onChange={e => setEditName(e.target.value)}
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={{ border: '1px solid var(--border)', color: 'var(--foreground)', background: 'var(--background)' }}
            aria-label="Tag name"
            autoFocus
          />
          <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--foreground)', minHeight: '44px' }}>
            <input
              type="checkbox"
              checked={editIsPublic}
              onChange={e => setEditIsPublic(e.target.checked)}
              className="w-4 h-4 rounded"
              style={{ accentColor: 'var(--accent)' }}
            />
            Visible to other members
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleSaveEdit}
              disabled={saving || !editName.trim()}
              className="text-sm px-3 py-1.5 rounded-lg disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '36px' }}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => handleDelete(editingTag)}
              disabled={saving}
              className="text-sm px-3 py-1.5 rounded-lg disabled:opacity-50"
              style={{ border: '1px solid #fca5a5', color: '#dc2626', minHeight: '36px' }}
            >
              Delete tag
            </button>
            <button
              type="button"
              onClick={() => setEditingTag(null)}
              disabled={saving}
              className="text-sm px-3 py-1.5 rounded-lg disabled:opacity-50"
              style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '36px' }}
            >
              Cancel
            </button>
          </div>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            Renaming updates this tag everywhere on your shelf.
          </p>
        </div>
      )}

      {/* Create new tag form */}
      {creating && (
        <div
          className="rounded-xl p-3 mb-2 flex flex-col gap-2"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        >
          <p className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>
            New tag
          </p>
          <input
            type="text"
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleCreate() }}
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={{ border: '1px solid var(--border)', color: 'var(--foreground)', background: 'var(--background)' }}
            aria-label="New tag name"
            autoFocus
          />
          <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--foreground)', minHeight: '44px' }}>
            <input
              type="checkbox"
              checked={newIsPublic}
              onChange={e => setNewIsPublic(e.target.checked)}
              className="w-4 h-4 rounded"
              style={{ accentColor: 'var(--accent)' }}
            />
            Visible to other members
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCreate}
              disabled={saving || !newName.trim()}
              className="text-sm px-3 py-1.5 rounded-lg disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '36px' }}
            >
              {saving ? 'Saving…' : 'Add tag'}
            </button>
            <button
              type="button"
              onClick={() => setCreating(false)}
              disabled={saving}
              className="text-sm px-3 py-1.5 rounded-lg disabled:opacity-50"
              style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '36px' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Search input + dropdown */}
      {!creating && !editingTag && (
        <div className="relative">
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            onChange={e => { setInputValue(e.target.value); setIsOpen(true) }}
            onFocus={() => setIsOpen(true)}
            onKeyDown={e => {
              if (e.key === 'Escape') { setIsOpen(false); setInputValue('') }
              if (e.key === 'Enter' && filtered.length > 0) handleSelect(filtered[0])
            }}
            placeholder="Add a tag…"
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={{ border: '1px solid var(--border)', color: 'var(--foreground)', background: 'var(--background)' }}
            role="combobox"
            aria-expanded={isOpen}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-label="Add a tag"
          />
          {isOpen && (filtered.length > 0 || inputValue.trim()) && (
            <ul
              id={listboxId}
              role="listbox"
              aria-label="Tag suggestions"
              className="absolute z-10 w-full mt-1 rounded-xl overflow-hidden shadow-md"
              style={{ border: '1px solid var(--border)', backgroundColor: 'var(--card)' }}
            >
              {filtered.map(tag => (
                <li key={tag.id} role="option" aria-selected={false}>
                  <button
                    type="button"
                    onClick={() => handleSelect(tag)}
                    className="w-full text-left px-3 py-2 text-sm flex items-center gap-1.5 hover:bg-cyan-50"
                    style={{ color: 'var(--foreground)', minHeight: '44px' }}
                  >
                    {!tag.is_public && <span aria-label="Private" title="Private">🔒</span>}
                    {tag.name}
                  </button>
                </li>
              ))}
              {inputValue.trim() && !hasExactMatch && (
                <li role="option" aria-selected={false}>
                  <button
                    type="button"
                    onClick={openCreate}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-cyan-50"
                    style={{ color: 'var(--accent)', minHeight: '44px' }}
                  >
                    Create &ldquo;{inputValue.trim()}&rdquo;
                  </button>
                </li>
              )}
              {inputValue.trim() && hasExactMatch && filtered.length === 0 && (
                <li>
                  <p className="px-3 py-2 text-sm" style={{ color: 'var(--muted)' }}>
                    Already applied
                  </p>
                </li>
              )}
              {!inputValue.trim() && filtered.length === 0 && (
                <li>
                  <button
                    type="button"
                    onClick={openCreate}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-cyan-50"
                    style={{ color: 'var(--accent)', minHeight: '44px' }}
                  >
                    Create a new tag
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}

      {error && (
        <p className="text-sm mt-1" style={{ color: '#dc2626' }} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

