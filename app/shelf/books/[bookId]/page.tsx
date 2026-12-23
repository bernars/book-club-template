import { redirect } from 'next/navigation'

export default async function ShelfBookPageRedirect({
  params,
}: {
  params: Promise<{ bookId: string }>
}) {
  const { bookId } = await params
  redirect(`/books/${bookId}?from=shelf`)
}
