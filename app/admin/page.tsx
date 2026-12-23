import AdminGate from '@/components/AdminGate'

/** `?tab=members` opens a specific tab, e.g. from the join-request email (#226). */
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>
}) {
  const { tab } = await searchParams
  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <AdminGate initialTab={typeof tab === 'string' ? tab : undefined} />
    </div>
  )
}
