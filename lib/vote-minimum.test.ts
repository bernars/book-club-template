import { it, expect } from 'vitest'
import { votesNeeded } from './vote-minimum'

it.each([[1, 1], [2, 2], [3, 2], [4, 3], [5, 3], [6, 4], [7, 4], [8, 5], [9, 5]])(
  'a club of %i needs %i votes, more than half',
  (members, needed) => expect(votesNeeded(members)).toBe(needed),
)
