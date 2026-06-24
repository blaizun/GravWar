import { Layer, ManagedRuntime } from "effect"
import { GameStateService } from "./services/GameState.js"
import { PhysicsService } from "./services/Physics.js"
import { RendererService } from "./services/Renderer.js"
import { InputService } from "./services/Input.js"
import { gameLoop } from "./game.js"

// Layer composition: this is where Effect's dependency injection shines.
// Each service is independent here, but if one depended on another you'd
// write Layer.provide(DependentService.Default, ProviderService.Default)
// and the compiler would enforce the wiring at build time.
const AppLayer = Layer.mergeAll(
  GameStateService.Default,
  PhysicsService.Default,
  RendererService.Default,
  InputService.Default
)

// ManagedRuntime builds all layers once and handles scoped resource cleanup
// (Three.js renderer, DOM event listeners) if the runtime is disposed.
const runtime = ManagedRuntime.make(AppLayer)

runtime.runFork(gameLoop)
