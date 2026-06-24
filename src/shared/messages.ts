// Wire protocol between client and server.
// Importing Schema here means every message crossing the WebSocket is
// validated at runtime — malformed payloads are rejected, not silently corrupted.

import { Schema } from "effect"
import { Vec3, GameState } from "../schema.js"

// ── Client → Server ──────────────────────────────────────────────────────────

export const PlaceMassMsg = Schema.Struct({
  type: Schema.Literal("place_mass"),
  position: Vec3,
})

export const FireMsg = Schema.Struct({
  type: Schema.Literal("fire"),
  target: Vec3,
})

export const ClientMsg = Schema.Union(PlaceMassMsg, FireMsg)
export type ClientMsg = Schema.Schema.Type<typeof ClientMsg>

// ── Server → Client ──────────────────────────────────────────────────────────

export const AssignedMsg = Schema.Struct({
  type: Schema.Literal("assigned"),
  playerId: Schema.Literal(0, 1),
})

export const WaitingMsg = Schema.Struct({
  type: Schema.Literal("waiting"),
})

export const StateUpdateMsg = Schema.Struct({
  type: Schema.Literal("state_update"),
  state: GameState,
})

export const ServerMsg = Schema.Union(AssignedMsg, WaitingMsg, StateUpdateMsg)
export type ServerMsg = Schema.Schema.Type<typeof ServerMsg>
