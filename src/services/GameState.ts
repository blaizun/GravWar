import { Effect, Ref } from "effect"
import type { GameState } from "../schema.js"

// Effect.Service with the `effect` form: setup runs once, returns the service API.
// The Ref holds all mutable game state — single source of truth, no globals.

const initial: GameState = {
  phase: "placement_p1",
  players: [
    { id: 0, position: { x: -4, y: 0, z: 0 }, isAlive: true },
    { id: 1, position: { x: 4, y: 0, z: 0 }, isAlive: true },
  ],
  masses: [],
  projectile: null,
  winner: null,
  scores: [0, 0],
  round: 1,
}

export class GameStateService extends Effect.Service<GameStateService>()(
  "GravWar/GameStateService",
  {
    effect: Effect.gen(function* () {
      const ref = yield* Ref.make<GameState>(initial)
      return {
        get: Ref.get(ref),
        set: (s: GameState) => Ref.set(ref, s),
        update: (f: (s: GameState) => GameState) => Ref.update(ref, f),
      }
    }),
  }
) {}
