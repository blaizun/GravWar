import { Effect, Option } from "effect"
import { GameStateService } from "./services/GameState.js"
import { PhysicsService } from "./services/Physics.js"
import { RendererService } from "./services/Renderer.js"
import { InputService } from "./services/Input.js"
import { PLATFORM, type GamePhase, type GameState, type Vec3 } from "./schema.js"
import { nextRound, velocityToward } from "./shared/gameLogic.js"

const PROJECTILE_SPEED = 7.5
const HIT_RADIUS = 0.65
const MASS_STRENGTH = 10
const ROUND_OVER_DELAY_MS = 3000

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
    case "gameover":     return ["", ""] // handled inline with countdown
  }
}


export const gameLoop = Effect.gen(function* () {
  const gs = yield* GameStateService
  const physics = yield* PhysicsService
  const renderer = yield* RendererService
  const input = yield* InputService

  let prevTime = performance.now()
  let roundEndTime: number | null = null // rAF timestamp when gameover was reached

  while (true) {
    const now = yield* nextFrame
    const dt = Math.min((now - prevTime) / 1000, 0.05)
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
              scores: [
                winner === 0 ? s.scores[0] + 1 : s.scores[0],
                winner === 1 ? s.scores[1] + 1 : s.scores[1],
              ] as GameState["scores"],
              phase: "gameover",
              winner,
            }))
            break
          }

          yield* gs.update((s) => ({ ...s, projectile: next }))
        }
        break
      }

      // ── Round over — show result, then auto-reset ─────────────────────
      case "gameover": {
        if (roundEndTime === null) roundEndTime = now

        const elapsed = now - roundEndTime
        const secondsLeft = Math.ceil((ROUND_OVER_DELAY_MS - elapsed) / 1000)
        const w = state.winner
        const winnerLabel = w !== null ? `Player ${w + 1} wins the round!` : "Draw!"
        renderer.setHUD(winnerLabel, `Next round in ${secondsLeft}…`)

        if (elapsed >= ROUND_OVER_DELAY_MS) {
          roundEndTime = null
          yield* gs.update(nextRound)
        }
        break
      }
    }

    const finalState = yield* gs.get
    renderer.setScore(finalState.scores, finalState.round)

    // Both previews share one mouse-position read per frame
    const mouseNDC   = yield* input.getMousePos
    const mouseWorld = mouseNDC ? renderer.raycastToGround(mouseNDC) : null

    if (finalState.phase === "placement_p1" || finalState.phase === "placement_p2") {
      const ownerId: 0 | 1 = finalState.phase === "placement_p1" ? 0 : 1
      const onPlatform = mouseWorld !== null
        && Math.abs(mouseWorld.x) <= PLATFORM.halfW
        && Math.abs(mouseWorld.z) <= PLATFORM.halfD
      renderer.setGhostMass(onPlatform ? mouseWorld : null, ownerId)
      renderer.setShotPreview(null)
    } else if (finalState.phase === "aiming_p1" || finalState.phase === "aiming_p2") {
      const ownerId: 0 | 1 = finalState.phase === "aiming_p1" ? 0 : 1
      renderer.setGhostMass(null, 0)
      if (mouseWorld) {
        const origin = finalState.players[ownerId].position
        renderer.setShotPreview(physics.simulateTrajectory(
          origin,
          velocityToward(origin, mouseWorld, PROJECTILE_SPEED),
          finalState.masses,
          150, 1 / 60,
          PLATFORM.halfW, PLATFORM.halfD,
        ))
      } else {
        renderer.setShotPreview(null)
      }
    } else {
      renderer.setGhostMass(null, 0)
      renderer.setShotPreview(null)
    }

    renderer.syncState(finalState)
    renderer.render()
  }
})
