'use client'

import GuidedSearchLink from './GuidedSearchLink'

/**
 * The two library search links (catalog and author), shared by Admin Settings
 * and the setup wizard (#216) so their sample words and wording live in one place.
 */

// Each link asks the organizer to search their own catalog for a known
// one-word term and paste the results address (see GuidedSearchLink). A
// one-word term avoids the spaces and stop-word stripping that would break the
// match for a phrase, and a long, distinctive title (rather than a short one
// like "Emma") won't turn up inside some other part of a library's address.
const LIBRARY_SAMPLE_TITLE = 'Middlemarch'
const LIBRARY_SAMPLE_AUTHOR = 'George Eliot'
const LIBRARY_SAMPLE_SURNAME = LIBRARY_SAMPLE_AUTHOR.split(' ').pop() as string

// The author search uses its own sample: a surname whose author search should
// bring up just that author (searching "Eliot" also brings up T.S. Eliot, which
// reads as a mistake even though only the address matters). Its given name is
// the guard word, so it should be one unlikely to appear in a library's address.
const AUTHOR_SAMPLE = 'Elena Ferrante'
const [AUTHOR_SAMPLE_GIVEN, AUTHOR_SAMPLE_SURNAME] = AUTHOR_SAMPLE.split(' ')

type LinkProps = {
  value: string | null
  onUse: (template: string) => void
}

export function CatalogSearchLink({ value, onUse }: LinkProps) {
  return (
    <GuidedSearchLink
      id="library-paste"
      label="Catalog search link"
      pasteLabel="Results page address"
      instruction={
        <>
          Search your library&apos;s catalog for <strong>{LIBRARY_SAMPLE_TITLE}</strong>, then
          paste the address of the results page below.
        </>
      }
      searchWord={LIBRARY_SAMPLE_TITLE}
      extraWord={LIBRARY_SAMPLE_SURNAME}
      extraWordsMessage={
        <>
          That search included more than &ldquo;{LIBRARY_SAMPLE_TITLE}.&rdquo; Search your
          library&apos;s catalog for just {LIBRARY_SAMPLE_TITLE}, then paste the new results
          address.
        </>
      }
      previewLabel="Books will link like this:"
      testQuery={`${LIBRARY_SAMPLE_TITLE} ${LIBRARY_SAMPLE_AUTHOR}`}
      placeholder={`https://catalog.example.org/search?q=${LIBRARY_SAMPLE_TITLE}`}
      value={value}
      onUse={onUse}
    />
  )
}

export function AuthorSearchLink({ value, onUse, onRemove }: LinkProps & { onRemove: () => void }) {
  return (
    <GuidedSearchLink
      id="library-author-paste"
      label="Author search link (optional)"
      pasteLabel="Address of the author search results"
      instruction={
        <>
          If your catalog has a separate author search, use it to search for{' '}
          <strong>{AUTHOR_SAMPLE_SURNAME}</strong>, then paste the address of the results page
          below.
        </>
      }
      searchWord={AUTHOR_SAMPLE_SURNAME}
      extraWord={AUTHOR_SAMPLE_GIVEN}
      extraWordsMessage={
        <>
          That search included more than &ldquo;{AUTHOR_SAMPLE_SURNAME}.&rdquo; Use your
          catalog&apos;s author search to search for just {AUTHOR_SAMPLE_SURNAME}, then paste the
          new results address.
        </>
      }
      previewLabel="Author names will link like this:"
      testQuery={AUTHOR_SAMPLE}
      placeholder={`https://catalog.example.org/search?author=${AUTHOR_SAMPLE_SURNAME}`}
      value={value}
      onUse={onUse}
      onRemove={onRemove}
    />
  )
}
