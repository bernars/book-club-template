// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SettingsManager from './SettingsManager'

const MONTHLY = {
  meeting_ordinal: 'first',
  meeting_weekday: 6,
  meeting_interval_months: 1,
  meeting_anchor_month: 0,
  runway_months: 12,
  time_zone: 'America/Los_Angeles',
  club_name: null,
  library_name: null,
  library_search_url: null,
  library_author_search_url: null,
}

function mockFetchOnce(body: unknown, ok = true) {
  return vi.fn().mockResolvedValue({ ok, json: async () => body })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SettingsManager', () => {
  it('shows a load error when the settings fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }))
    render(<SettingsManager />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load settings/i)
  })

  it('renders a live preview of four dates derived from the stored schedule', async () => {
    vi.stubGlobal('fetch', mockFetchOnce(MONTHLY))
    render(<SettingsManager />)

    // Shape, not exact dates: nthWeekdayOfMonth has its own exhaustive tests.
    // This asserts the component builds a preview from the settings it loaded.
    const label = await screen.findByText(/Dates this pattern falls on/i)
    const preview = label.parentElement!
    const dates = within(preview).getAllByText(/\b[A-Z][a-z]{2} \d{1,2}, \d{4}\b/)
    expect(dates.length).toBeGreaterThan(0)
    expect(within(preview).getByText(/·/)).toBeInTheDocument()
  })

  it('shows the saved time zone and saves a new choice', async () => {
    const fetchMock = mockFetchOnce(MONTHLY)
    vi.stubGlobal('fetch', fetchMock)
    render(<SettingsManager />)
    const picker = (await screen.findByLabelText("The club's time zone is")) as HTMLSelectElement
    expect(picker.selectedOptions[0].textContent).toBe('Pacific Time (Los Angeles)')

    await userEvent.selectOptions(picker, 'America/New_York')
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    const [, init] = fetchMock.mock.calls.at(-1)!
    expect(JSON.parse(init.body)).toMatchObject({ time_zone: 'America/New_York' })
  })

  it('reveals the anchor-month control only above a monthly interval', async () => {
    vi.stubGlobal('fetch', mockFetchOnce(MONTHLY))
    render(<SettingsManager />)
    const interval = await screen.findByLabelText(/how often the club meets/i)

    expect(screen.queryByLabelText(/which month the pattern starts from/i)).not.toBeInTheDocument()

    await userEvent.selectOptions(interval, '2')
    expect(screen.getByLabelText(/which month the pattern starts from/i)).toBeInTheDocument()
  })

  it('saves the edited schedule and confirms', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => MONTHLY }) // load
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...MONTHLY, meeting_ordinal: 'third' }) }) // save
    vi.stubGlobal('fetch', fetchMock)
    render(<SettingsManager />)
    const ordinal = await screen.findByLabelText(/which occurrence in the month/i)

    await userEvent.selectOptions(ordinal, 'third')
    await userEvent.click(screen.getByRole('button', { name: /save settings/i }))

    expect(await screen.findByRole('status')).toHaveTextContent(/saved/i)
    const putCall = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')
    expect(putCall).toBeTruthy()
    expect(JSON.parse(putCall![1].body).meeting_ordinal).toBe('third')
  })

  // A failed save must not silently look successful.
  it('surfaces a save failure and does not claim success', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => MONTHLY })
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'nope' }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<SettingsManager />)
    const save = await screen.findByRole('button', { name: /save settings/i })

    await userEvent.click(save)

    expect(await screen.findByRole('alert')).toHaveTextContent('The schedule wasn’t saved, so nothing has changed.')
    expect(screen.queryByText(/nope/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('saves the edited club name', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => MONTHLY })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...MONTHLY, club_name: 'Brookside Books' }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<SettingsManager />)

    await userEvent.type(await screen.findByRole('textbox', { name: /^club name$/i }), 'Brookside Books')
    await userEvent.click(screen.getByRole('button', { name: /save settings/i }))

    const putCall = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')
    expect(JSON.parse(putCall![1].body).club_name).toBe('Brookside Books')
  })

  // The guided flow turns a pasted results URL into a {query} template so the
  // person never has to hand-edit the URL.
  it('derives a search template from a pasted results URL and saves it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => MONTHLY })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...MONTHLY, library_search_url: 'https://cat.test/search?q={query}' }),
      })
    vi.stubGlobal('fetch', fetchMock)
    render(<SettingsManager />)

    await userEvent.type(
      await screen.findByLabelText(/results page address/i),
      'https://cat.test/search?q=Middlemarch'
    )
    // The searched word is swapped for the {query} token.
    expect(screen.getByText('https://cat.test/search?q={query}')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /use this link/i }))
    await userEvent.click(screen.getByRole('button', { name: /save settings/i }))

    const putCall = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')
    expect(JSON.parse(putCall![1].body).library_search_url).toBe('https://cat.test/search?q={query}')
  })

  // A results URL that doesn't contain the searched title can't be templatized,
  // so it's refused rather than stored as a link that would never work.
  it('rejects a pasted URL that does not contain the searched title', async () => {
    vi.stubGlobal('fetch', mockFetchOnce(MONTHLY))
    render(<SettingsManager />)

    await userEvent.type(
      await screen.findByLabelText(/results page address/i),
      'https://cat.test/search?q=whatever'
    )

    expect(screen.getByRole('alert')).toHaveTextContent(/doesn't include your search/i)
    expect(screen.queryByRole('button', { name: /use this link/i })).not.toBeInTheDocument()
  })

  // Only the title is swapped for {query}, so the instruction must ask for just
  // that word. Asking for "Emma by Jane Austen" led organizers to paste a URL
  // whose saved template kept "by Jane Austen" forever (#220).
  it('asks the organizer to search for just the title', async () => {
    vi.stubGlobal('fetch', mockFetchOnce(MONTHLY))
    render(<SettingsManager />)

    const instruction = await screen.findByText(/search your library's catalog for/i)
    expect(instruction).toHaveTextContent(/middlemarch/i)
    expect(instruction).not.toHaveTextContent(/eliot/i)
  })

  // People type more than one word regardless of the instruction. A URL that
  // searched the author too would save a template that appends the extra words
  // to every book search, so it's refused rather than offered (#220).
  // The author link uses the same guided flow as the catalog link, searching a
  // surname instead of hand-editing a {query} template.
  it('derives an author search template from a pasted author results URL and saves it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => MONTHLY })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...MONTHLY, library_author_search_url: 'https://cat.test/search?author={query}' }),
      })
    vi.stubGlobal('fetch', fetchMock)
    render(<SettingsManager />)

    const instruction = await screen.findByText(/if your catalog has a separate author search/i)
    expect(instruction).toHaveTextContent(/ferrante/i)

    await userEvent.type(
      screen.getByLabelText(/address of the author search results/i),
      'https://cat.test/search?author=Ferrante'
    )
    expect(screen.getByText('https://cat.test/search?author={query}')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /use this link/i }))
    await userEvent.click(screen.getByRole('button', { name: /save settings/i }))

    const putCall = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')
    expect(JSON.parse(putCall![1].body).library_author_search_url).toBe(
      'https://cat.test/search?author={query}'
    )
  })

  // Removing the author link sends author names back to the catalog search, so
  // a saved link has to be clearable (the old plain field could be emptied).
  it('removes a saved author search link and saves it as empty', async () => {
    const saved = { ...MONTHLY, library_author_search_url: 'https://cat.test/search?author={query}' }
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => saved })
      .mockResolvedValueOnce({ ok: true, json: async () => MONTHLY })
    vi.stubGlobal('fetch', fetchMock)
    render(<SettingsManager />)

    await userEvent.click(await screen.findByRole('button', { name: 'Remove author search link' }))

    // Back to the paste step, with the saved link gone.
    expect(screen.getByLabelText(/address of the author search results/i)).toBeInTheDocument()
    expect(screen.queryByText('https://cat.test/search?author={query}')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /save settings/i }))
    const putCall = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')
    expect(JSON.parse(putCall![1].body).library_author_search_url).toBeNull()
  })

  // Searching the full name would leave the given name stuck in every author
  // search, so it's refused rather than offered.
  it('refuses a pasted author URL that searched the full name', async () => {
    vi.stubGlobal('fetch', mockFetchOnce(MONTHLY))
    render(<SettingsManager />)

    await userEvent.type(
      await screen.findByLabelText(/address of the author search results/i),
      'https://cat.test/search?author=Elena%20Ferrante'
    )

    expect(screen.getByRole('alert')).toHaveTextContent(/more than .ferrante/i)
    expect(screen.queryByRole('button', { name: /use this link/i })).not.toBeInTheDocument()
  })

  // Catalogs URL-encode separators, so the title can sit right after an
  // encoding like %3D ("=") with no plain word boundary before it.
  it('finds the title right after a URL-encoded separator', async () => {
    vi.stubGlobal('fetch', mockFetchOnce(MONTHLY))
    render(<SettingsManager />)

    await userEvent.type(
      await screen.findByLabelText(/results page address/i),
      'https://cat.test/search?query%3DMiddlemarch'
    )

    expect(screen.getByText('https://cat.test/search?query%3D{query}')).toBeInTheDocument()
  })

  it.each([
    ['spaces encoded as %20', 'https://cat.test/search?q=Middlemarch%20by%20George%20Eliot'],
    ['spaces encoded as +', 'https://cat.test/search?q=Middlemarch+George+Eliot'],
  ])('refuses a pasted URL that searched the author too (%s)', async (_label, url) => {
    vi.stubGlobal('fetch', mockFetchOnce(MONTHLY))
    render(<SettingsManager />)

    await userEvent.type(await screen.findByLabelText(/results page address/i), url)

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /use this link/i })).not.toBeInTheDocument()
  })
})
