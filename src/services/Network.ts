import { Effect, Ref, Schema } from "effect"
import type { GameState } from "../schema.js"
import { ServerMsg, type ClientMsg } from "../shared/messages.js"

export type ConnectionStatus = "connecting" | "waiting" | "playing" | "failed"

export class NetworkService extends Effect.Service<NetworkService>()(
  "GravWar/NetworkService",
  {
    scoped: Effect.gen(function* () {
      const ws = new WebSocket(`ws://${location.hostname}:3001`)

      const stateRef    = yield* Ref.make<GameState | null>(null)
      const playerIdRef = yield* Ref.make<0 | 1 | null>(null)
      const statusRef   = yield* Ref.make<ConnectionStatus>("connecting")

      ws.onmessage = (evt) => {
        let msg: typeof ServerMsg.Type
        try {
          msg = Schema.decodeUnknownSync(ServerMsg)(JSON.parse(evt.data as string))
        } catch {
          return
        }

        if (msg.type === "assigned") {
          Effect.runSync(Ref.set(playerIdRef, msg.playerId))
          Effect.runSync(Ref.set(statusRef, "waiting"))
        } else if (msg.type === "waiting") {
          Effect.runSync(Ref.set(statusRef, "waiting"))
        } else if (msg.type === "state_update") {
          Effect.runSync(Ref.set(stateRef, msg.state))
          Effect.runSync(Ref.set(statusRef, "playing"))
        }
      }

      ws.onerror = () => Effect.runSync(Ref.set(statusRef, "failed"))
      ws.onclose = (ev) => {
        // Only mark failed if we never made it past "connecting"
        Effect.runSync(
          Ref.update(statusRef, (s) => (s === "connecting" ? "failed" : s))
        )
      }

      yield* Effect.addFinalizer((_exit) => Effect.sync(() => ws.close()))

      return {
        getState:    Ref.get(stateRef),
        getPlayerId: Ref.get(playerIdRef),
        getStatus:   Ref.get(statusRef),
        send: (msg: ClientMsg) =>
          Effect.sync(() => {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
          }),
      }
    }),
  }
) {}
