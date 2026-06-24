// Pure functions shared between client (game.ts) and server (server/main.ts).
// No browser APIs, no Effect runtime — just data transformations.

import type { GameState, GamePhase, Vec3 } from "../schema.js"

export function nextRound(s: GameState): GameState {
  return {
    ...s,
    phase: "placement_p1",
    projectile: null,
    masses: [],
    winner: null,
    round: s.round + 1,
    players: [
      { id: 0, position: { x: -4, y: 0, z: 0 }, isAlive: true },
      { id: 1, position: { x: 4, y: 0, z: 0 }, isAlive: true },
    ],
  }
}

export function velocityToward(from: Vec3, to: Vec3, speed: number): Vec3 {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const len = Math.sqrt(dx * dx + dz * dz) || 1
  return { x: (dx / len) * speed, y: 0, z: (dz / len) * speed }
}

export function isMyTurn(phase: GamePhase, myId: 0 | 1): boolean {
  return (
    (phase === "placement_p1" && myId === 0) ||
    (phase === "placement_p2" && myId === 1) ||
    (phase === "aiming_p1"    && myId === 0) ||
    (phase === "aiming_p2"    && myId === 1)
  )
}
