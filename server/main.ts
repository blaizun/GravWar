// Authoritative game server.
//
// PhysicsService and GameStateService contain zero browser APIs — they import
// cleanly into Node.js. Only RendererService and InputService are browser-only,
// and the server never touches those. This is Effect's dependency injection
// story made concrete: business logic is portable, I/O is swappable.

import { WebSocketServer } from "ws"
import type { WebSocket } from "ws"
import { Effect, Layer, ManagedRuntime, Schedule, Schema } from "effect"
import { GameStateService } from "../src/services/GameState.js"
import { PhysicsService } from "../src/services/Physics.js"
import { PLATFORM } from "../src/schema.js"
import type { GameState, GamePhase } from "../src/schema.js"
import { ClientMsg, ServerMsg } from "../src/shared/messages.js"
import type { ServerMsg as ServerMsgType } from "../src/shared/messages.js"
import { nextRound } from "../src/shared/gameLogic.js"

const HIT_RADIUS = 0.65
const MASS_STRENGTH = 10
const ROUND_OVER_DELAY_MS = 3000

// ── Connection registry ───────────────────────────────────────────────────────
// Module-level because there is exactly one room per server process.

const sockets: [WebSocket | null, WebSocket | null] = [null, null]
let roundEndTime: number | null = null

function broadcast(msg: ServerMsgType): void {
  const json = JSON.stringify(msg)
  for (const ws of sockets) {
    if (ws?.readyState === 1 /* OPEN */) ws.send(json)
  }
}

// ── Server-side Effects ───────────────────────────────────────────────────────

// Handles one parsed action from a connected player.
const handleMessage = (playerId: 0 | 1, raw: string) =>
  Effect.gen(function* () {
    const gs = yield* GameStateService
    const state = yield* gs.get

    let msg: typeof ClientMsg.Type
    try {
      msg = Schema.decodeUnknownSync(ClientMsg)(JSON.parse(raw))
    } catch {
      return // drop malformed payloads
    }

    if (msg.type === "place_mass") {
      const validPhase: GamePhase = playerId === 0 ? "placement_p1" : "placement_p2"
      if (state.phase !== validPhase) return
      const pos = msg.position
      if (Math.abs(pos.x) > PLATFORM.halfW || Math.abs(pos.z) > PLATFORM.halfD) return

      yield* gs.update((s) => ({
        ...s,
        masses: [...s.masses, { position: pos, strength: MASS_STRENGTH, ownerId: playerId }],
        phase: (playerId === 0 ? "placement_p2" : "aiming_p1") as GamePhase,
      }))
    }

    if (msg.type === "fire") {
      const validPhase: GamePhase = playerId === 0 ? "aiming_p1" : "aiming_p2"
      if (state.phase !== validPhase) return
      const origin = state.players[playerId].position
      const dx = msg.target.x - origin.x
      const dz = msg.target.z - origin.z
      const len = Math.sqrt(dx * dx + dz * dz) || 1

      yield* gs.update((s) => ({
        ...s,
        projectile: {
          position: { ...origin },
          velocity: { x: (dx / len) * 7.5, y: 0, z: (dz / len) * 7.5 },
          firedBy: playerId,
        },
        phase: "simulating" as GamePhase,
      }))
    }

    broadcast({ type: "state_update", state: yield* gs.get })
  })

// Physics tick — runs every ~16 ms. Only does work when a projectile is in flight.
const serverTick = Effect.gen(function* () {
  const gs = yield* GameStateService
  const physics = yield* PhysicsService
  const state = yield* gs.get

  // Auto-advance after round-over delay
  if (state.phase === "gameover") {
    if (roundEndTime === null) roundEndTime = Date.now()
    if (Date.now() - roundEndTime >= ROUND_OVER_DELAY_MS) {
      roundEndTime = null
      yield* gs.update(nextRound)
      broadcast({ type: "state_update", state: yield* gs.get })
    }
    return
  }

  if (state.phase !== "simulating" || !state.projectile) return

  const proj = state.projectile
  const next = physics.step(proj, state.masses, 0.016)

  if (physics.isOutOfBounds(next.position, PLATFORM.halfW, PLATFORM.halfD)) {
    const nextPhase: GamePhase = proj.firedBy === 0 ? "aiming_p2" : "aiming_p1"
    yield* gs.update((s) => ({ ...s, projectile: null, phase: nextPhase }))
    broadcast({ type: "state_update", state: yield* gs.get })
    return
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
      phase: "gameover" as GamePhase,
      winner,
    }))
    broadcast({ type: "state_update", state: yield* gs.get })
    return
  }

  yield* gs.update((s) => ({ ...s, projectile: next }))
  broadcast({ type: "state_update", state: yield* gs.get })
})

// ── Startup ───────────────────────────────────────────────────────────────────

// Same Layer composition as the client — just different services in scope.
const ServerLayer = Layer.mergeAll(GameStateService.Default, PhysicsService.Default)
const runtime = ManagedRuntime.make(ServerLayer)

const wss = new WebSocketServer({ port: 3001 })

wss.on("connection", (ws) => {
  let playerId: 0 | 1 | null = null

  if (sockets[0] === null) {
    sockets[0] = ws
    playerId = 0
  } else if (sockets[1] === null) {
    sockets[1] = ws
    playerId = 1
  } else {
    ws.close(1000, "Game full — wait for a slot to open")
    return
  }

  ws.send(JSON.stringify({ type: "assigned", playerId } satisfies ServerMsgType))

  if (sockets[0] !== null && sockets[1] !== null) {
    // Both seats filled — push the initial state so both clients sync up
    runtime.runFork(
      Effect.gen(function* () {
        const gs = yield* GameStateService
        broadcast({ type: "state_update", state: yield* gs.get })
      })
    )
  } else {
    ws.send(JSON.stringify({ type: "waiting" } satisfies ServerMsgType))
  }

  ws.on("message", (data) => {
    if (playerId === null) return
    runtime.runFork(handleMessage(playerId, data.toString()))
  })

  ws.on("close", () => {
    if (playerId !== null) {
      sockets[playerId] = null
      console.log(`Player ${playerId} disconnected`)
      const other = sockets[playerId === 0 ? 1 : 0]
      if (other?.readyState === 1) {
        other.send(JSON.stringify({ type: "waiting" } satisfies ServerMsgType))
      }
    }
  })
})

// Physics runs independently of player input — same rhythm as rAF on the client
runtime.runFork(Effect.repeat(serverTick, Schedule.spaced("16 millis")))

console.log("GravWar server  →  ws://localhost:3001")
