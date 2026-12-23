// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import FilterSortSheet from './FilterSortSheet'
import type { ShelfState, RatingTier } from '@/lib/types'

const SHELF_SORT_OPTIONS = [
  { value: 'recently_added', label: 'Recently added' },
  { value: 'recently_finished', label: 'Recently finished' },
  { value: 'highest_rated', label: 'Highest rated' },
  { value: 'lowest_rated', label: 'Lowest rated' },
]

const SUGGEST_SORT_OPTIONS = [
  { value: 'most_interested', label: 'Most interested' },
  { value: 'recently_added', label: 'Recently added' },
]

function baseProps(overrides = {}) {
  return {
    filterFiction: 'all' as const,
    onFilterFictionChange: vi.fn(),
    sortOptions: SHELF_SORT_OPTIONS,
    sortBy: 'recently_added',
    onSortByChange: vi.fn(),
    onClearAll: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
}

// ── Renders ───────────────────────────────────────────────────────────────────

describe('FilterSortSheet — rendering', () => {
  it('renders the fiction/nonfiction filter in all contexts', () => {
    render(<FilterSortSheet {...baseProps()} />)
    expect(screen.getByRole('button', { name: /^All$/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Fiction$/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Nonfiction$/ })).toBeInTheDocument()
  })

  it('renders sort options passed by the caller', () => {
    render(<FilterSortSheet {...baseProps()} />)
    expect(screen.getByRole('button', { name: /Recently added/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Highest rated/ })).toBeInTheDocument()
  })

  it('renders only the sort options for a simpler context (Book Ideas)', () => {
    render(<FilterSortSheet {...baseProps({ sortOptions: SUGGEST_SORT_OPTIONS })} />)
    expect(screen.getByRole('button', { name: /Most interested/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Highest rated/ })).not.toBeInTheDocument()
  })

  it('does not render state filter when filterStates prop is absent', () => {
    render(<FilterSortSheet {...baseProps()} />)
    expect(screen.queryByText(/Shelf status/i)).not.toBeInTheDocument()
  })

  it('renders state filter when filterStates prop is provided', () => {
    render(
      <FilterSortSheet
        {...baseProps({
          filterStates: new Set<ShelfState>(),
          onFilterStatesChange: vi.fn(),
        })}
      />
    )
    expect(screen.getByText(/Shelf status/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Currently Reading/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Want to Read/ })).toBeInTheDocument()
  })

  it('does not render rating filter when filterRatingTiers prop is absent', () => {
    render(<FilterSortSheet {...baseProps()} />)
    expect(screen.queryByText(/^Rating$/i)).not.toBeInTheDocument()
  })

  it('renders all five rating tier options when filterRatingTiers is provided', () => {
    render(
      <FilterSortSheet
        {...baseProps({
          filterRatingTiers: new Set<RatingTier>(),
          onFilterRatingTiersChange: vi.fn(),
        })}
      />
    )
    expect(screen.getByRole('button', { name: /Left it/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Stayed with me/ })).toBeInTheDocument()
  })
})

// ── Active states ─────────────────────────────────────────────────────────────

describe('FilterSortSheet — active state display', () => {
  it('marks the active sort option as pressed', () => {
    render(<FilterSortSheet {...baseProps({ sortBy: 'highest_rated' })} />)
    expect(screen.getByRole('button', { name: /Highest rated/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /Recently added/ })).toHaveAttribute('aria-pressed', 'false')
  })

  it('marks active fiction filter as pressed', () => {
    render(<FilterSortSheet {...baseProps({ filterFiction: 'fiction' })} />)
    expect(screen.getByRole('button', { name: /^Fiction$/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^Nonfiction$/ })).toHaveAttribute('aria-pressed', 'false')
  })

  it('marks active state filters as pressed', () => {
    render(
      <FilterSortSheet
        {...baseProps({
          filterStates: new Set<ShelfState>(['read']),
          onFilterStatesChange: vi.fn(),
        })}
      />
    )
    expect(screen.getByRole('button', { name: /^Read$/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /Want to Read/ })).toHaveAttribute('aria-pressed', 'false')
  })

  it('marks active rating tiers as pressed', () => {
    render(
      <FilterSortSheet
        {...baseProps({
          filterRatingTiers: new Set<RatingTier>([5]),
          onFilterRatingTiersChange: vi.fn(),
        })}
      />
    )
    expect(screen.getByRole('button', { name: /Stayed with me/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /Left it/ })).toHaveAttribute('aria-pressed', 'false')
  })
})

// ── Interactions ──────────────────────────────────────────────────────────────

describe('FilterSortSheet — interactions', () => {
  it('calls onSortByChange with the selected sort value', async () => {
    const onSortByChange = vi.fn()
    render(<FilterSortSheet {...baseProps({ onSortByChange })} />)
    await userEvent.click(screen.getByRole('button', { name: /Highest rated/ }))
    expect(onSortByChange).toHaveBeenCalledWith('highest_rated')
  })

  it('calls onFilterFictionChange when a fiction option is selected', async () => {
    const onFilterFictionChange = vi.fn()
    render(<FilterSortSheet {...baseProps({ onFilterFictionChange })} />)
    await userEvent.click(screen.getByRole('button', { name: /^Nonfiction$/ }))
    expect(onFilterFictionChange).toHaveBeenCalledWith('nonfiction')
  })

  it('adds a state to the filter set when toggled on', async () => {
    const onFilterStatesChange = vi.fn()
    render(
      <FilterSortSheet
        {...baseProps({
          filterStates: new Set<ShelfState>(),
          onFilterStatesChange,
        })}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /^Read$/ }))
    const arg: Set<ShelfState> = onFilterStatesChange.mock.calls[0][0]
    expect(arg.has('read')).toBe(true)
  })

  it('removes a state from the filter set when toggled off', async () => {
    const onFilterStatesChange = vi.fn()
    render(
      <FilterSortSheet
        {...baseProps({
          filterStates: new Set<ShelfState>(['read']),
          onFilterStatesChange,
        })}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /^Read$/ }))
    const arg: Set<ShelfState> = onFilterStatesChange.mock.calls[0][0]
    expect(arg.has('read')).toBe(false)
  })

  it('adds a rating tier when toggled on', async () => {
    const onFilterRatingTiersChange = vi.fn()
    render(
      <FilterSortSheet
        {...baseProps({
          filterRatingTiers: new Set<RatingTier>(),
          onFilterRatingTiersChange,
        })}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /Stayed with me/ }))
    const arg: Set<RatingTier> = onFilterRatingTiersChange.mock.calls[0][0]
    expect(arg.has(5)).toBe(true)
  })

  it('calls onClose when Apply is clicked', async () => {
    const onClose = vi.fn()
    render(<FilterSortSheet {...baseProps({ onClose })} />)
    await userEvent.click(screen.getByRole('button', { name: /^Apply$/ }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('calls onClose when the backdrop is clicked', async () => {
    const onClose = vi.fn()
    render(<FilterSortSheet {...baseProps({ onClose })} />)
    await userEvent.click(screen.getByRole('button', { name: /Close filter panel/ }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('calls onClearAll when Clear all is clicked', async () => {
    const onClearAll = vi.fn()
    render(<FilterSortSheet {...baseProps({ onClearAll })} />)
    await userEvent.click(screen.getByRole('button', { name: /Clear all/ }))
    expect(onClearAll).toHaveBeenCalledOnce()
  })

  it('calls onClose when Escape is pressed', async () => {
    const onClose = vi.fn()
    render(<FilterSortSheet {...baseProps({ onClose })} />)
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
  })
})
