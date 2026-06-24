import { Layer, ManagedRuntime } from "effect"
import { GameStateService } from "./services/GameState.js"
import { PhysicsService } from "./services/Physics.js"
import { RendererService } from "./services/Renderer.js"
import { InputService } from "./services/Input.js"
import { NetworkService } from "./services/Network.js"
import { gameLoop } from "./game.js"
import { multiplayerLoop } from "./multiplayer.js"

// ?multi in the URL → networked multiplayer (requires server/main.ts running)
// no query param   → local hot-seat
const isMultiplayer = new URLSearchParams(location.search).has("multi")

if (isMultiplayer) {
  // Networked: swap GameStateService + PhysicsService for NetworkService.
  // RendererService and InputService are unchanged — same visuals, same input.
  const MultiLayer = Layer.mergeAll(
    RendererService.Default,
    InputService.Default,
    NetworkService.Default,
    PhysicsService.Default,
  )
  ManagedRuntime.make(MultiLayer).runFork(multiplayerLoop)
} else {
  const AppLayer = Layer.mergeAll(
    GameStateService.Default,
    PhysicsService.Default,
    RendererService.Default,
    InputService.Default,
  )
  ManagedRuntime.make(AppLayer).runFork(gameLoop)
}
