/**
 * How many votes a round needs before the ranked votes are counted: more than
 * half the club's active members. With fewer, the round is extended, and then
 * the book with the most interest wins. It was a fixed 5, which a club of four
 * could never reach.
 */
export function votesNeeded(activeMembers: number): number {
  return Math.floor(activeMembers / 2) + 1
}
