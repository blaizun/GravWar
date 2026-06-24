import { Effect, Queue } from "effect"

// InputService bridges the DOM event world into Effect's world via Queue.
// `scoped` form + Effect.addFinalizer = automatic listener cleanup on teardown.

export type NDC = { readonly x: number; readonly y: number } // Normalized Device Coords [-1,1]

export class InputService extends Effect.Service<InputService>()(
  "GravWar/InputService",
  {
    scoped: Effect.gen(function* () {
      const clicks = yield* Queue.unbounded<NDC>()
      const keys = yield* Queue.unbounded<string>()

      const handleClick = (e: MouseEvent) => {
        const ndc: NDC = {
          x: (e.clientX / window.innerWidth) * 2 - 1,
          y: -(e.clientY / window.innerHeight) * 2 + 1,
        }
        // Queue.offer on an unbounded queue is always synchronous under the hood
        Effect.runSync(Queue.offer(clicks, ndc))
      }

      const handleKey = (e: KeyboardEvent) => {
        Effect.runSync(Queue.offer(keys, e.code))
      }

      window.addEventListener("click", handleClick)
      window.addEventListener("keydown", handleKey)

      yield* Effect.addFinalizer((_exit) =>
        Effect.sync(() => {
          window.removeEventListener("click", handleClick)
          window.removeEventListener("keydown", handleKey)
        })
      )

      return {
        // Non-blocking peek — returns Option<NDC>
        pollClick: Queue.poll(clicks),
        pollKey: Queue.poll(keys),
      }
    }),
  }
) {}
