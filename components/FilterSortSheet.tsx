'use client'

import { useEffect, useRef } from 'react'
import { SHELF_STATE_LABELS, RATING_TIER_LABELS } from '@/lib/types'
import type { ShelfState, RatingTier } from '@/lib/types'

export type FictionFilter = 'all' | 'fiction' | 'nonfiction'
export type SortChoice = { value: string; label: string }

interface FilterSortSheetProps {
  // Fiction/nonfiction filter — available in all contexts
  filterFiction: FictionFilter
  onFilterFictionChange: (v: FictionFilter) => void

  // Sort — caller defines available options for their context
  sortOptions: SortChoice[]
  sortBy: string
  onSortByChange: (v: string) => void

  // Shelf-only: state filter
  filterStates?: Set<ShelfState>
  onFilterStatesChange?: (v: Set<ShelfState>) => void

  // Shelf-only: rating tier filter
  filterRatingTiers?: Set<RatingTier>
  onFilterRatingTiersChange?: (v: Set<RatingTier>) => void

  onClearAll: () => void
  onClose: () => void
}

const STATE_ORDER: ShelfState[] = [
  'currently_reading',
  'want_to_read',
  'on_pause',
  'read',
  'left_behind',
]

const RATING_TIERS: RatingTier[] = [1, 2, 3, 4, 5]

export default function FilterSortSheet({
  filterFiction,
  onFilterFictionChange,
  sortOptions,
  sortBy,
  onSortByChange,
  filterStates,
  onFilterStatesChange,
  filterRatingTiers,
  onFilterRatingTiersChange,
  onClearAll,
  onClose,
}: FilterSortSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null)

  // Close on Escape
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  // Focus the sheet on open for keyboard accessibility
  useEffect(() => {
    sheetRef.current?.focus()
  }, [])

  function toggleState(state: ShelfState) {
    if (!filterStates || !onFilterStatesChange) return
    const next = new Set(filterStates)
    if (next.has(state)) {
      next.delete(state)
    } else {
      next.add(state)
    }
    onFilterStatesChange(next)
  }

  function toggleRatingTier(tier: RatingTier) {
    if (!filterRatingTiers || !onFilterRatingTiersChange) return
    const next = new Set(filterRatingTiers)
    if (next.has(tier)) {
      next.delete(tier)
    } else {
      next.add(tier)
    }
    onFilterRatingTiersChange(next)
  }

  const FICTION_OPTIONS: { value: FictionFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'fiction', label: 'Fiction' },
    { value: 'nonfiction', label: 'Nonfiction' },
  ]

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}
        aria-hidden
        onClick={onClose}
      />

      {/* Sheet — bottom on mobile, centered modal on desktop */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal
        aria-label="Filter and sort"
        tabIndex={-1}
        className="
          fixed bottom-0 left-0 right-0 z-50
          rounded-t-2xl max-h-[85vh] overflow-y-auto
          lg:bottom-auto lg:top-1/2 lg:left-1/2
          lg:-translate-x-1/2 lg:-translate-y-1/2
          lg:rounded-2xl lg:max-w-sm lg:w-full lg:max-h-[90vh]
        "
        style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
      >
        {/* Drag handle — visual only, mobile */}
        <div className="flex justify-center pt-3 pb-1 lg:hidden" aria-hidden>
          <div
            className="w-10 h-1 rounded-full"
            style={{ backgroundColor: 'var(--border)' }}
          />
        </div>

        <div className="px-5 pb-6 pt-3 space-y-6">
          {/* Header */}
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Filter &amp; Sort</h2>
            <button
              onClick={onClose}
              className="text-sm"
              style={{ color: 'var(--muted)', minHeight: '44px', minWidth: '44px' }}
              aria-label="Close filter panel"
            >
              ✕
            </button>
          </div>

          {/* State filter — shelf only */}
          {filterStates && onFilterStatesChange && (
            <fieldset>
              <legend
                className="text-xs uppercase tracking-widest mb-3"
                style={{ color: 'var(--muted)' }}
              >
                Shelf status
              </legend>
              <div className="flex flex-wrap gap-2">
                {STATE_ORDER.map(state => {
                  const active = filterStates.has(state)
                  return (
                    <button
                      key={state}
                      onClick={() => toggleState(state)}
                      aria-pressed={active}
                      className="text-xs px-3 py-1.5 rounded-lg transition-colors"
                      style={{
                        minHeight: '44px',
                        backgroundColor: active ? 'var(--accent)' : 'transparent',
                        color: active ? '#fff' : 'var(--muted)',
                        border: active ? 'none' : '1px solid var(--border)',
                      }}
                    >
                      {SHELF_STATE_LABELS[state]}
                    </button>
                  )
                })}
              </div>
            </fieldset>
          )}

          {/* Fiction/Nonfiction filter */}
          <fieldset>
            <legend
              className="text-xs uppercase tracking-widest mb-3"
              style={{ color: 'var(--muted)' }}
            >
              Type
            </legend>
            <div
              role="group"
              aria-label="Fiction or nonfiction"
              className="flex gap-1 p-1 rounded-lg"
              style={{ backgroundColor: 'var(--background)', border: '1px solid var(--border)' }}
            >
              {FICTION_OPTIONS.map(opt => {
                const active = filterFiction === opt.value
                return (
                  <button
                    key={opt.value}
                    onClick={() => onFilterFictionChange(opt.value)}
                    aria-pressed={active}
                    className="flex-1 text-xs py-2 rounded transition-colors"
                    style={{
                      minHeight: '44px',
                      backgroundColor: active ? 'var(--accent)' : 'transparent',
                      color: active ? '#fff' : 'var(--muted)',
                    }}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </fieldset>

          {/* Rating tier filter — shelf only */}
          {filterRatingTiers && onFilterRatingTiersChange && (
            <fieldset>
              <legend
                className="text-xs uppercase tracking-widest mb-3"
                style={{ color: 'var(--muted)' }}
              >
                Rating
              </legend>
              <div className="flex flex-col gap-2">
                {RATING_TIERS.map(tier => {
                  const active = filterRatingTiers.has(tier)
                  return (
                    <button
                      key={tier}
                      onClick={() => toggleRatingTier(tier)}
                      aria-pressed={active}
                      className="text-xs px-3 py-2 rounded-lg text-left transition-colors"
                      style={{
                        minHeight: '44px',
                        backgroundColor: active ? 'var(--accent)' : 'transparent',
                        color: active ? '#fff' : 'var(--muted)',
                        border: active ? 'none' : '1px solid var(--border)',
                      }}
                    >
                      {RATING_TIER_LABELS[tier]}
                    </button>
                  )
                })}
              </div>
            </fieldset>
          )}

          {/* Sort */}
          <fieldset>
            <legend
              className="text-xs uppercase tracking-widest mb-3"
              style={{ color: 'var(--muted)' }}
            >
              Sort by
            </legend>
            <div className="flex flex-col gap-2">
              {sortOptions.map(opt => {
                const active = sortBy === opt.value
                return (
                  <button
                    key={opt.value}
                    onClick={() => onSortByChange(opt.value)}
                    aria-pressed={active}
                    className="text-xs px-3 py-2 rounded-lg text-left transition-colors"
                    style={{
                      minHeight: '44px',
                      backgroundColor: active ? 'var(--accent)' : 'transparent',
                      color: active ? '#fff' : 'var(--muted)',
                      border: active ? 'none' : '1px solid var(--border)',
                    }}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </fieldset>

          {/* Actions */}
          <div className="flex gap-3 pt-2">
            <button
              onClick={onClose}
              className="flex-1 text-sm py-3 rounded-xl"
              style={{
                backgroundColor: 'var(--accent)',
                color: '#fff',
                minHeight: '44px',
              }}
            >
              Apply
            </button>
            <button
              onClick={onClearAll}
              className="text-sm px-4 py-3 rounded-xl"
              style={{
                border: '1px solid var(--border)',
                color: 'var(--muted)',
                minHeight: '44px',
              }}
            >
              Clear all
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
