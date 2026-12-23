'use client'

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
      <p className="text-4xl">😬</p>
      <h2 className="text-xl font-semibold">Something went wrong</h2>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        There was a problem loading this page.
      </p>
      <button
        onClick={reset}
        className="text-sm px-4 py-2 rounded-lg"
        style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
      >
        Try again
      </button>
    </div>
  )
}
