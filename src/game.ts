import { Effect, Option } from "effect"
import { GameStateService } from "./services/GameState.js"
import { PhysicsService } from "./services/Physics.js"
import { RendererService } from "./services/Renderer.js"
import { InputService } from "./services/Input.js"
import { PLATFORM, type GamePhase, type GameState, type Vec3 } from "./schema.js"

const PROJECTILE_SPEED = 7.5 // units/sec at launch
const HIT_RADIUS = 0.65
const MASS_STRENGTH = 10

// Wrap requestAnimationFrame so the game loop can yield* between frames.
// The returned cleanup Effect cancels the pending frame if the fiber is interrupted.
const nextFrame: Effect.Effect<number> = Effect.async((resume) => {
  const id = requestAnimationFrame((t) => resume(Effect.succeed(t)))
  return Effect.sync(() => cancelAnimationFrame(id))
})

function hudText(phase: GamePhase): [string, string] {
  switch (phase) {
    case "placement_p1": return ["Player 1 — Place gravity well", "Click anywhere on the platform"]
    case "placement_p2": return ["Player 2 — Place gravity well", "Click anywhere on the platform"]
    case "aiming_p1":    return ["Player 1 — Fire!", "Click a target — your shot will curve around gravity wells"]
    case "aiming_p2":    return ["Player 2 — Fire!", "Click a target — your shot will curve around gravity wells"]
    case "simulating":   return ["", ""]
    case "gameover":     return ["Game Over", "Refresh to play again"]
  }
}

function velocityToward(from: Vec3, to: Vec3, speed: number): Vec3 {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const len = Math.sqrt(dx * dx + dz * dz) || 1
  return { x: (dx / len) * speed, y: 0, z: (dz / len) * speed }
}

// The main game loop: all four services are acquired once, then the loop runs forever.
// A switch on `phase` drives the state machine each frame.
export const gameLoop = Effect.gen(function* () {
  const gs = yield* GameStateService
  const physics = yield* PhysicsService
  const renderer = yield* RendererService
  const input = yield* InputService

  let prevTime = performance.now()

  while (true) {
    const now = yield* nextFrame
    const dt = Math.min((now - prevTime) / 1000, 0.05) // cap to avoid spiral-of-death
    prevTime = now

    const state = yield* gs.get
    const maybeClick = yield* input.pollClick
    const click = Option.getOrNull(maybeClick)

    switch (state.phase) {
      // ── Placement phases ────────────────────────────────────────────────
      case "placement_p1":
      case "placement_p2": {
        const pid = state.phase === "placement_p1" ? 0 : 1
        renderer.setHUD(...hudText(state.phase))

        if (click) {
          const pos = renderer.raycastToGround(click)
          if (pos && Math.abs(pos.x) <= PLATFORM.halfW && Math.abs(pos.z) <= PLATFORM.halfD) {
            yield* gs.update((s) => ({
              ...s,
              masses: [...s.masses, { position: pos, strength: MASS_STRENGTH, ownerId: pid as 0 | 1 }],
              phase: pid === 0 ? "placement_p2" : "aiming_p1",
            }))
          }
        }
        break
      }

      // ── Aiming phases ───────────────────────────────────────────────────
      case "aiming_p1":
      case "aiming_p2": {
        const pid = state.phase === "aiming_p1" ? 0 : 1
        renderer.setHUD(...hudText(state.phase))

        if (click) {
          const target = renderer.raycastToGround(click)
          if (target) {
            const origin = { ...state.players[pid].position }
            yield* gs.update((s) => ({
              ...s,
              projectile: {
                position: origin,
                velocity: velocityToward(origin, target, PROJECTILE_SPEED),
                firedBy: pid as 0 | 1,
              },
              phase: "simulating",
            }))
          }
        }
        break
      }

      // ── Physics simulation ───────────────────────────────────────────────
      case "simulating": {
        renderer.setHUD(...hudText("simulating"))

        const proj = state.projectile
        if (proj) {
          const next = physics.step(proj, state.masses, dt)

          if (physics.isOutOfBounds(next.position, PLATFORM.halfW, PLATFORM.halfD)) {
            // Miss — hand turn to the other player
            const next_phase: GamePhase = proj.firedBy === 0 ? "aiming_p2" : "aiming_p1"
            yield* gs.update((s) => ({ ...s, projectile: null, phase: next_phase }))
            break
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
              phase: "gameover",
              winner,
            }))
            break
          }

          yield* gs.update((s) => ({ ...s, projectile: next }))
        }
        break
      }

      // ── Game over ────────────────────────────────────────────────────────
      case "gameover": {
        const w = state.winner
        renderer.setHUD(
          "Game Over",
          w !== null ? `Player ${w + 1} wins! Refresh to play again.` : "Draw! Refresh to play again."
        )
        break
      }
    }

    // Sync visual state and draw — always happens, every frame
    renderer.syncState(yield* gs.get)
    renderer.render()
  }
})
