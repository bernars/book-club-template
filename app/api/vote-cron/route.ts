import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import {
  loadActiveVoteRound,
  advanceVoteRoundToVoting,
  extendVoteRound,
  closeVoteRound,
  loadVotesNeeded,
  sendVoteEmailDirect,
} from '@/lib/data-server'
import { isCronRequest } from '@/lib/cron-auth'
import { recordCronRun } from '@/lib/setup-checks'

// Called daily by Vercel Cron (see vercel.json). Drives the vote round state
// machine:
//   suggesting → voting → (extended →) complete / fallback
// Admin manual controls remain and take priority — all transitions are idempotent.

export async function GET(request: Request) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Heartbeat for the Setup checks tab: record that this scheduled job started,
  // before the early return for "no active round". Each way out below records
  // how the run ended, so Setup checks can say "part of the run failed" (#252).
  await recordCronRun('vote_cron')

  // Include stranded rounds: an expired voting/extended round is precisely what
  // the cron needs to find so it can close it. The default guard would hide it.
  const { round, failed: roundReadFailed } = await loadActiveVoteRound({ includeStranded: true })
  if (roundReadFailed) {
    // Used to read as "no round open", so a failed read looked like a quiet day.
    console.error('Vote cron: could not read the active vote round')
    await recordCronRun('vote_cron', 'error')
    return NextResponse.json({ actions: ['round_read_failed'] }, { status: 500 })
  }
  if (!round) {
    await recordCronRun('vote_cron', 'ok')
    return NextResponse.json({ noop: true })
  }

  const { count, error: countError } = await supabaseAdmin
    .from('ranked_votes')
    .select('*', { count: 'exact', head: true })
    .eq('round_id', round.id)

  // null when the count failed. It used to read as zero votes, so the
  // extend/close decision and quorum warnings ran on a number that wasn't real.
  // Every decision that needs the count waits for the next run instead.
  if (countError) console.error('Failed to count votes for round', round.id, ':', countError)
  const needed = await loadVotesNeeded()
  const voteCount = countError || needed === null ? null : (count ?? 0)
  const now = new Date()
  const actions: string[] = []
  if (voteCount === null) actions.push('vote_count_failed')

  /** Records how the run ended: any `*_failed` action makes it an error. */
  async function respond() {
    const failed = actions.some(a => a.endsWith('_failed'))
    await recordCronRun('vote_cron', failed ? 'error' : 'ok')
    return NextResponse.json({ actions })
  }

  /** Closes the round, then announces the winner only if the close worked. */
  async function closeAndAnnounce(roundId: string) {
    if ((await closeVoteRound(roundId)) === null) {
      actions.push('close_failed')
      console.error('Failed to close vote round', roundId)
      return
    }
    actions.push('closed')

    const emailResult = await sendVoteEmailDirect(roundId, 'winner')
    if (emailResult.ok && 'sent' in emailResult && emailResult.sent) {
      actions.push('sent_winner')
    } else if (!emailResult.ok) {
      actions.push('winner_email_failed')
      console.error('Failed to send winner email for round', roundId, ':', emailResult.error)
    }
  }

  if (round.status === 'suggesting') {
    const suggestionCloses = round.suggestion_closes_at
      ? new Date(round.suggestion_closes_at)
      : null

    if (suggestionCloses && suggestionCloses <= now) {
      const advanceResult = await advanceVoteRoundToVoting(round.id)
      if (!advanceResult.ok) {
        actions.push('advance_failed')
        console.error('Failed to advance vote round', round.id, ':', advanceResult.error)
        return respond()
      }
      actions.push('advanced_to_voting')

      const emailResult = await sendVoteEmailDirect(round.id, 'vote_opens')
      if (emailResult.ok && 'sent' in emailResult && emailResult.sent) {
        actions.push('sent_vote_opens')
      } else if (!emailResult.ok) {
        actions.push('vote_opens_email_failed')
        console.error('Failed to send vote_opens email for round', round.id, ':', emailResult.error)
      }
    }
  } else if (round.status === 'voting') {
    // Send vote_opens email if not yet sent — catches cases where the previous
    // attempt failed or the round was advanced outside the cron.
    const voteOpensEmail = await sendVoteEmailDirect(round.id, 'vote_opens')
    if (voteOpensEmail.ok && 'sent' in voteOpensEmail && voteOpensEmail.sent) {
      actions.push('sent_vote_opens')
    } else if (!voteOpensEmail.ok) {
      actions.push('vote_opens_email_failed')
      console.error('Failed to send vote_opens email for round', round.id, ':', voteOpensEmail.error)
    }

    const voteCloses = new Date(round.vote_closes_at)

    if (voteCount === null || needed === null) {
      // No count, no decision (see above).
    } else if (voteCloses <= now) {
      if (voteCount < needed) {
        // Quorum not met — extend by 2 days
        const extendResult = await extendVoteRound(round.id)
        if (extendResult.error) {
          actions.push('extend_failed')
          console.error('Failed to extend vote round', round.id, ':', extendResult.error)
        } else {
          actions.push('extended')

          const emailResult = await sendVoteEmailDirect(round.id, 'quorum_warning')
          if (emailResult.ok && 'sent' in emailResult && emailResult.sent) {
            actions.push('sent_quorum_warning')
          } else if (!emailResult.ok) {
            actions.push('quorum_warning_email_failed')
            console.error('Failed to send quorum warning for round', round.id, ':', emailResult.error)
          }
        }
      } else {
        // Quorum met — close and declare winner
        await closeAndAnnounce(round.id)
      }
    } else {
      // Voting still open — send early quorum warning if within 48h and votes are low
      const hoursUntilClose = (voteCloses.getTime() - now.getTime()) / (1000 * 60 * 60)
      if (hoursUntilClose <= 48 && voteCount < needed) {
        const emailResult = await sendVoteEmailDirect(round.id, 'quorum_warning')
        if (emailResult.ok && 'sent' in emailResult && emailResult.sent) {
          actions.push('sent_quorum_warning')
        } else if (!emailResult.ok) {
          actions.push('quorum_warning_email_failed')
          console.error('Failed to send quorum warning for round', round.id, ':', emailResult.error)
        }
      }
    }
  } else if (round.status === 'extended') {
    const extendedCloses = round.extended_closes_at
      ? new Date(round.extended_closes_at)
      : null

    if (extendedCloses && extendedCloses <= now) {
      await closeAndAnnounce(round.id)
    }
  }

  return respond()
}
