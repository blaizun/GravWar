import { Data } from "effect"

// Typed errors are one of Effect's biggest selling points — they appear
// in function signatures, so callers are forced to handle them.

export class InvalidPlacementError extends Data.TaggedError("InvalidPlacementError")<{
  readonly reason: string
}> {}

export class ProjectileOutOfBoundsError extends Data.TaggedError(
  "ProjectileOutOfBoundsError"
)<{
  readonly x: number
  readonly z: number
}> {}

export class PlayerHitError extends Data.TaggedError("PlayerHitError")<{
  readonly hitPlayerId: 0 | 1
  readonly winnerId: 0 | 1
}> {}
