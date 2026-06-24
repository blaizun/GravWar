// Multiplayer client loop.
//
// Compared to game.ts (single-player), this loop is simpler: the server owns
// all state transitions and physics. The client only renders received state
// and sends input when it's that player's turn.

import { Effect, Option } from "effect"
import { RendererService } from "./services/Renderer.js"
import { InputService } from "./services/Input.js"
import { NetworkService } from "./services/Network.js"
import { PhysicsService } from "./services/Physics.js"
import { PLATFORM, type GamePhase } from "./schema.js"
import { isMyTurn, velocityToward } from "./shared/gameLogic.js"

const PROJECTILE_SPEED = 7.5

const nextFrame: Effect.Effect<number> = Effect.async((resume) => {
  const id = requestAnimationFrame((t) => resume(Effect.succeed(t)))
  return Effect.sync(() => cancelAnimationFrame(id))
})

function phaseHUD(phase: GamePhase, myId: 0 | 1): [string, string] {
  if (!isMyTurn(phase, myId)) {
    return ["Opponent's turn", ""]
  }
  switch (phase) {
    case "placement_p1":
    case "placement_p2":
      return [`Player ${myId + 1} — Place gravity well`, "Click anywhere on the platform"]
    case "aiming_p1":
    case "aiming_p2":
      return [`Player ${myId + 1} — Fire!`, "Click a target — your shot will curve around gravity wells"]
    default:
      return ["", ""]
  }
}

export const multiplayerLoop = Effect.gen(function* () {
  const network  = yield* NetworkService
  const renderer = yield* RendererService
  const input    = yield* InputService
  const physics  = yield* PhysicsService

  while (true) {
    yield* nextFrame

    const status   = yield* network.getStatus
    const rawState = yield* network.getState
    const myId     = yield* network.getPlayerId

    // ── Pre-game screens ─────────────────────────────────────────────────────
    if (status === "connecting") {
      renderer.setHUD("Connecting to server…", "")
      renderer.render()
      continue
    }

    if (status === "failed") {
      renderer.setHUD("Could not reach server", "Run  npm run server  then refresh")
      renderer.render()
      continue
    }

    if (status === "waiting" || rawState === null) {
      renderer.setHUD(
        "Waiting for opponent…",
        myId !== null ? `You are Player ${myId + 1}` : ""
      )
      renderer.render()
      continue
    }

    const state = rawState

    // Always drain the click queue so clicks from the opponent's turn don't
    // queue up and fire immediately when it becomes this player's turn.
    const maybeClick = yield* input.pollClick
    const myTurn = myId !== null && isMyTurn(state.phase, myId)

    if (myTurn) {
      const click = Option.getOrNull(maybeClick)

      if (click) {
        const worldPos = renderer.raycastToGround(click)
        if (worldPos) {
          if (state.phase === "placement_p1" || state.phase === "placement_p2") {
            if (Math.abs(worldPos.x) <= PLATFORM.halfW && Math.abs(worldPos.z) <= PLATFORM.halfD) {
              yield* network.send({ type: "place_mass", position: worldPos })
            }
          } else if (state.phase === "aiming_p1" || state.phase === "aiming_p2") {
            yield* network.send({ type: "fire", target: worldPos })
          }
        }
      }
    }

    // ── HUD ──────────────────────────────────────────────────────────────────
    if (state.phase === "gameover") {
      const w = state.winner
      const youWon = w !== null && w === myId
      renderer.setHUD(
        youWon ? "You win the round!" : w !== null ? "Opponent wins the round!" : "Draw!",
        "Next round starting soon…"
      )
    } else if (state.phase === "simulating") {
      renderer.setHUD("", "")
    } else {
      if (myId !== null) renderer.setHUD(...phaseHUD(state.phase, myId))
    }

    renderer.setScore(state.scores, state.round)

    // ── Previews — one mouse read drives both ghost mass and shot arc ─────────
    const mouseNDC   = yield* input.getMousePos
    const mouseWorld = mouseNDC ? renderer.raycastToGround(mouseNDC) : null
    const isPlacement = state.phase === "placement_p1" || state.phase === "placement_p2"
    const isAiming    = state.phase === "aiming_p1"    || state.phase === "aiming_p2"

    if (myId !== null && isPlacement && myTurn) {
      const onPlatform = mouseWorld !== null
        && Math.abs(mouseWorld.x) <= PLATFORM.halfW
        && Math.abs(mouseWorld.z) <= PLATFORM.halfD
      renderer.setGhostMass(onPlatform ? mouseWorld : null, myId)
      renderer.setShotPreview(null)
    } else if (myId !== null && isAiming && myTurn && mouseWorld) {
      renderer.setGhostMass(null, 0)
      const origin = state.players[myId].position
      renderer.setShotPreview(physics.simulateTrajectory(
        origin,
        velocityToward(origin, mouseWorld, PROJECTILE_SPEED),
        state.masses,
        150, 1 / 60,
        PLATFORM.halfW, PLATFORM.halfD,
      ))
    } else {
      renderer.setGhostMass(null, 0)
      renderer.setShotPreview(null)
    }

    renderer.syncState(state)
    renderer.render()
  }
})
