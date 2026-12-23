import { describe, it, expect, vi } from 'vitest'

// A private reaction is shown to no one, but the meeting page passes its
// ratings to client components, so the text reached every visitor's browser
// (#232). Ratings leave the server with private reactions blanked.

const meeting = {
  id: 'meeting-1',
  ratings: [
    { id: 'r1', member_id: 'm1', stars: 5, reaction: 'Loved it', reaction_is_private: false },
    { id: 'r2', member_id: 'm2', stars: 2, reaction: 'Secretly hated it', reaction_is_private: true },
  ],
}

vi.mock('@/lib/supabase-admin', () => {
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'lt', 'neq', 'not', 'order']) chain[m] = () => chain
  chain.maybeSingle = async () => ({ data: meeting, error: null })
  chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [meeting], error: null })
  return { supabaseAdmin: { from: () => chain } }
})

import { getMeetingServer, getPastMeetingsServer, getMeetingsForBookServer } from './data-server'

describe('ratings sent from the server', () => {
  it.each([
    ['getMeetingServer', async () => [await getMeetingServer('meeting-1')]],
    ['getPastMeetingsServer', () => getPastMeetingsServer()],
    ['getMeetingsForBookServer', () => getMeetingsForBookServer('book-1')],
  ])('%s blanks private reactions and keeps public ones', async (_name, load) => {
    const [result] = await load()
    const reactions = result!.ratings!.map(r => [r.id, r.reaction])
    expect(reactions).toEqual([['r1', 'Loved it'], ['r2', null]])
  })
})
