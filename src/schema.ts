import { Schema } from "effect"

// Schema serves dual purpose: compile-time types AND runtime validation.
// Anything crossing a trust boundary (e.g. network messages in multiplayer) can
// be decoded with Schema.decodeUnknown and failures are typed + descriptive.

export const Vec3 = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  z: Schema.Number,
})
export type Vec3 = Schema.Schema.Type<typeof Vec3>

export const PlayerId = Schema.Literal(0, 1)
export type PlayerId = Schema.Schema.Type<typeof PlayerId>

export const Player = Schema.Struct({
  id: PlayerId,
  position: Vec3,
  isAlive: Schema.Boolean,
})
export type Player = Schema.Schema.Type<typeof Player>

export const GravityMass = Schema.Struct({
  position: Vec3,
  strength: Schema.Number,
  ownerId: PlayerId,
})
export type GravityMass = Schema.Schema.Type<typeof GravityMass>

export const Projectile = Schema.Struct({
  position: Vec3,
  velocity: Vec3,
  firedBy: PlayerId,
})
export type Projectile = Schema.Schema.Type<typeof Projectile>

export const GamePhase = Schema.Literal(
  "placement_p1",
  "placement_p2",
  "aiming_p1",
  "aiming_p2",
  "simulating",
  "gameover"
)
export type GamePhase = Schema.Schema.Type<typeof GamePhase>

export const GameState = Schema.Struct({
  phase: GamePhase,
  players: Schema.Tuple(Player, Player),
  masses: Schema.Array(GravityMass),
  projectile: Schema.NullOr(Projectile),
  winner: Schema.NullOr(PlayerId),
  scores: Schema.Tuple(Schema.Number, Schema.Number),
  round: Schema.Number,
})
export type GameState = Schema.Schema.Type<typeof GameState>

// Platform half-extents in world units
export const PLATFORM = { halfW: 5, halfD: 4 } as const
