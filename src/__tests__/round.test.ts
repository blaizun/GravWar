import { describe } from "vitest"
import { it, expect } from "@effect/vitest"
import { Effect, Layer, Queue } from "effect"
import { GameStateService } from "../services/GameState.js"
import { PhysicsService } from "../services/Physics.js"
import { RendererService } from "../services/Renderer.js"
import { InputService, type NDC } from "../services/Input.js"
import type { GameState, Vec3 } from "../schema.js"

// ── Test doubles ──────────────────────────────────────────────────────────────
//
// This is the core Effect showcase: the same Layer API used in production lets
// us drop in test doubles for anything that touches the browser. The real game
// runs under RendererService.Default (Three.js + DOM); tests use TestRenderer
// (zero dependencies). Nothing else changes — not the physics, not the state
// machine, not the scoring logic.

/**
 * No-op renderer.  raycastToGround maps NDC linearly to platform world coords
 * so scripted clicks land at predictable positions without WebGL or a camera.
 */
// Effect.Service classes carry an internal `_tag` that plain objects lack.
// `as unknown as ServiceClass` is the standard cast for test doubles.
const TestRendererLayer = Layer.succeed(RendererService, {
  raycastToGround: (ndc: { x: number; y: number }): Vec3 | null => ({
    x: ndc.x * 5,
    y: 0,
    z: -ndc.y * 4,
  }),
  syncState: (_state: GameState) => {},
  setHUD: (_phase: string, _instruction: string) => {},
  setScore: (_scores: readonly [number, number], _round: number) => {},
  setGhostMass: (_pos: Vec3 | null, _ownerId: 0 | 1) => {},
  setShotPreview: (_points: Vec3[] | null) => {},
  render: () => {},
} as unknown as RendererService)

/**
 * Pre-loads a Queue with scripted clicks; each yield* pollClick drains one.
 * When exhausted it returns None (same as a real InputService with no pending clicks).
 */
const makeInputLayer = (clicks: NDC[]) =>
  Layer.effect(
    InputService,
    Effect.gen(function* () {
      const clickQ = yield* Queue.unbounded<NDC>()
      const keyQ = yield* Queue.unbounded<string>()
      for (const c of clicks) yield* Queue.offer(clickQ, c)
      return {
        pollClick:   Queue.poll(clickQ),
        pollKey:     Queue.poll(keyQ),
        getMousePos: Effect.succeed(null),
      } as unknown as InputService
    })
  )

// ── Helpers ───────────────────────────────────────────────────────────────────

const HIT_RADIUS = 0.65
const MASS_STRENGTH = 10

/**
 * Simulate the "simulating" phase by stepping physics until the projectile
 * either goes out of bounds or hits a player.  Returns the resolved state.
 * This is what the game loop does frame-by-frame; here we run it synchronously
 * in a tight loop so tests finish instantly.
 */
const runSimulation = (maxSteps = 2000) =>
  Effect.gen(function* () {
    const gs = yield* GameStateService
    const physics = yield* PhysicsService

    for (let i = 0; i < maxSteps; i++) {
      const state = yield* gs.get
      const proj = state.projectile
      if (!proj || state.phase !== "simulating") return state

      const next = physics.step(proj, state.masses, 0.016)

      if (physics.isOutOfBounds(next.position, 5, 4)) {
        yield* gs.update((s) => ({ ...s, projectile: null, phase: "aiming_p2" as const }))
        return yield* gs.get
      }

      const opponents = state.players.filter((p) => p.id !== proj.firedBy)
      const hitId = physics.hitPlayer(next.position, opponents, HIT_RADIUS)
      if (hitId !== null) {
        const winner: 0 | 1 = hitId === 0 ? 1 : 0
        yield* gs.update((s) => ({
          ...s,
          projectile: null,
          players: [
            s.players[0].id === hitId ? { ...s.players[0], isAlive: false } : s.players[0],
            s.players[1].id === hitId ? { ...s.players[1], isAlive: false } : s.players[1],
          ] as GameState["players"],
          scores: [
            winner === 0 ? s.scores[0] + 1 : s.scores[0],
            winner === 1 ? s.scores[1] + 1 : s.scores[1],
          ] as GameState["scores"],
          phase: "gameover" as const,
          winner,
        }))
        return yield* gs.get
      }

      yield* gs.update((s) => ({ ...s, projectile: next }))
    }
    return yield* gs.get
  })

// ── Game-loop excerpt ─────────────────────────────────────────────────────────
// Handles one input click against the current game phase.  This mirrors the
// switch block in game.ts so we can drive the state machine without running
// the full rAF loop.

const processClick = (ndc: NDC) =>
  Effect.gen(function* () {
    const gs = yield* GameStateService
    const renderer = yield* RendererService
    const state = yield* gs.get

    switch (state.phase) {
      case "placement_p1":
      case "placement_p2": {
        const pid = state.phase === "placement_p1" ? 0 : 1
        const pos = renderer.raycastToGround(ndc)
        if (pos && Math.abs(pos.x) <= 5 && Math.abs(pos.z) <= 4) {
          yield* gs.update((s) => ({
            ...s,
            masses: [...s.masses, { position: pos, strength: MASS_STRENGTH, ownerId: pid as 0 | 1 }],
            phase: pid === 0 ? ("placement_p2" as const) : ("aiming_p1" as const),
          }))
        }
        break
      }
      case "aiming_p1":
      case "aiming_p2": {
        const pid = state.phase === "aiming_p1" ? 0 : 1
        const target = renderer.raycastToGround(ndc)
        if (target) {
          const origin = { ...state.players[pid].position }
          const dx = target.x - origin.x
          const dz = target.z - origin.z
          const len = Math.sqrt(dx * dx + dz * dz) || 1
          yield* gs.update((s) => ({
            ...s,
            projectile: {
              position: origin,
              velocity: { x: (dx / len) * 7.5, y: 0, z: (dz / len) * 7.5 },
              firedBy: pid as 0 | 1,
            },
            phase: "simulating" as const,
          }))
        }
        break
      }
    }
  })

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("round state machine", () => {
  // Shared layer: real physics + real state, test doubles for everything browser-touching
  const BaseLayer = Layer.mergeAll(
    GameStateService.Default,
    PhysicsService.Default,
    TestRendererLayer
  )

  it.effect("initial state starts at placement_p1 with zero scores", () =>
    Effect.gen(function* () {
      const gs = yield* GameStateService
      const state = yield* gs.get
      expect(state.phase).toBe("placement_p1")
      expect(state.scores).toEqual([0, 0])
      expect(state.round).toBe(1)
      expect(state.masses).toHaveLength(0)
    }).pipe(Effect.provide(BaseLayer))
  )

  it.effect("placing both masses advances phase to aiming_p1", () =>
    Effect.gen(function* () {
      // NDC (0, 0) → world (0, 0, 0) via TestRenderer — centre of platform, valid
      yield* processClick({ x: 0, y: 0 }) // P1 places mass
      const mid = yield* (yield* GameStateService).get
      expect(mid.phase).toBe("placement_p2")
      expect(mid.masses).toHaveLength(1)

      yield* processClick({ x: 0.2, y: 0.1 }) // P2 places mass
      const after = yield* (yield* GameStateService).get
      expect(after.phase).toBe("aiming_p1")
      expect(after.masses).toHaveLength(2)
    }).pipe(Effect.provide(BaseLayer))
  )

  it.effect("a direct hit ends the round and increments the winner's score", () =>
    Effect.gen(function* () {
      const gs = yield* GameStateService

      // Place two inert masses (strength 0 = no gravity, so shot travels straight)
      yield* gs.update((s) => ({
        ...s,
        masses: [
          { position: { x: -1, y: 0, z: 2 }, strength: 0, ownerId: 0 as const },
          { position: { x: 1, y: 0, z: 2 }, strength: 0, ownerId: 1 as const },
        ],
        phase: "aiming_p1" as const,
      }))

      // Fire directly at P2 (world x=4, z=0).  With no gravity masses the shot is straight.
      // NDC (0.8, 0) → world (4, 0, 0) via TestRenderer — P2 stands at (4, 0, 0).
      yield* processClick({ x: 0.8, y: 0 })

      const afterFire = yield* gs.get
      expect(afterFire.phase).toBe("simulating")

      const final = yield* runSimulation()
      expect(final.phase).toBe("gameover")
      expect(final.winner).toBe(0)        // P1 (id=0) fired, P2 (id=1) was hit → P1 wins
      expect(final.scores[0]).toBe(1)     // P1 score ticked up
      expect(final.scores[1]).toBe(0)
      expect(final.players[1].isAlive).toBe(false)
    }).pipe(Effect.provide(BaseLayer))
  )

  it.effect("a missed shot hands the turn to the other player", () =>
    Effect.gen(function* () {
      const gs = yield* GameStateService
      yield* gs.update((s) => ({
        ...s,
        masses: [],
        phase: "aiming_p1" as const,
      }))

      // Fire away from P2 — NDC (-0.8, -0.8) → world (-4, 3.2, 0)
      // With no gravity, the shot heads into empty space and exits the bounds.
      yield* processClick({ x: -0.8, y: -0.8 })
      const final = yield* runSimulation()
      expect(final.phase).toBe("aiming_p2") // turn passed to P2
      expect(final.scores).toEqual([0, 0])   // nobody scored
    }).pipe(Effect.provide(BaseLayer))
  )

  it.effect("scores accumulate across rounds", () =>
    Effect.gen(function* () {
      const gs = yield* GameStateService

      // Everything is yield* — no await, no callbacks, just composable Effects
      const fireAt = (ndc: NDC, fromPlayer: "p1" | "p2") =>
        Effect.gen(function* () {
          yield* gs.update((s) => ({
            ...s,
            masses: [],
            phase: (fromPlayer === "p1" ? "aiming_p1" : "aiming_p2") as GameState["phase"],
          }))
          yield* processClick(ndc)
          return yield* runSimulation()
        })

      // Round 1: P1 hits P2
      yield* fireAt({ x: 0.8, y: 0 }, "p1")
      let s = yield* gs.get
      expect(s.scores[0]).toBe(1)

      // Simulate the nextRound() reset that game.ts does automatically
      yield* gs.update((st) => ({
        ...st,
        phase: "aiming_p2" as const,
        projectile: null,
        winner: null,
        players: [
          { id: 0 as const, position: { x: -4, y: 0, z: 0 }, isAlive: true },
          { id: 1 as const, position: { x: 4, y: 0, z: 0 }, isAlive: true },
        ],
        round: 2,
      }))

      // Round 2: P2 fires from right side, aims left at P1 (x=-4)
      yield* fireAt({ x: -0.8, y: 0 }, "p2")
      s = yield* gs.get
      expect(s.scores[0]).toBe(1) // P1 still has 1
      expect(s.scores[1]).toBe(1) // P2 now also has 1
      expect(s.round).toBe(2)
    }).pipe(Effect.provide(BaseLayer))
  )
})
