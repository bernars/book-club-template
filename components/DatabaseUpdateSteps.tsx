'use client'

import { useState } from 'react'
import { supabaseDashboardUrl } from '@/lib/supabase-dashboard'
import { ExternalButton, NumberedStep, input, secondaryBtn } from './setup/ui'

/**
 * How to run the database updates this club is missing. `sql` is all of them, in
 * order; it's one thing to copy, so the wording calls it "the update" either way.
 * Written for someone who has never seen code.
 */
export default function DatabaseUpdateSteps({ sql }: { sql: string }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'blocked'>('idle')

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(sql)
      setCopy('copied')
      setTimeout(() => setCopy(c => (c === 'copied' ? 'idle' : c)), 2000)
    } catch {
      setCopy('blocked')
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm">
        Your app has a new version, and the place where it stores your club&apos;s information needs to be updated to
        match. Until then, some things may not work.
      </p>
      <ol className="space-y-4">
        <NumberedStep
          n={1}
          text="Copy the update. It's a short piece of code, and you don't need to understand or change it."
        >
          <button type="button" onClick={handleCopy} style={secondaryBtn}>
            {copy === 'copied' ? 'Copied ✓' : 'Copy the update'}
          </button>
          <span role="status" className="sr-only">
            {copy === 'copied' ? 'Copied' : ''}
          </span>
          {copy === 'blocked' && (
            <div className="space-y-2">
              <p role="alert" className="text-sm">
                Your browser didn&apos;t allow copying. Select all of this text and copy it instead.
              </p>
              <textarea
                readOnly
                aria-label="The update to copy"
                value={sql}
                rows={6}
                onFocus={e => e.currentTarget.select()}
                style={{ ...input, fontFamily: 'ui-monospace, monospace' }}
              />
            </div>
          )}
        </NumberedStep>
        <NumberedStep
          n={2}
          text="Open Supabase, where your club's information is stored. You'll see an empty box for code, which Supabase calls the SQL Editor."
        >
          <ExternalButton href={supabaseDashboardUrl('/sql/new')}>Open Supabase</ExternalButton>
        </NumberedStep>
        <NumberedStep
          n={3}
          text={
            <>
              Paste the update into the empty box, then select <strong>Run</strong>.
            </>
          }
        />
        <NumberedStep
          n={4}
          text={
            <>
              Come back here and select <strong>Check again</strong> to make sure it worked.
            </>
          }
        />
      </ol>
    </div>
  )
}
