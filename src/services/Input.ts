import { Effect, Queue, Ref } from "effect"

// InputService bridges the DOM event world into Effect's world via Queue.
// `scoped` form + Effect.addFinalizer = automatic listener cleanup on teardown.

export type NDC = { readonly x: number; readonly y: number } // Normalized Device Coords [-1,1]

export class InputService extends Effect.Service<InputService>()(
  "GravWar/InputService",
  {
    scoped: Effect.gen(function* () {
      const clicks   = yield* Queue.unbounded<NDC>()
      const keys     = yield* Queue.unbounded<string>()
      const mousePos = yield* Ref.make<NDC | null>(null)

      const handleClick = (e: MouseEvent) => {
        const ndc: NDC = {
          x: (e.clientX / window.innerWidth) * 2 - 1,
          y: -(e.clientY / window.innerHeight) * 2 + 1,
        }
        Effect.runSync(Queue.offer(clicks, ndc))
      }

      const handleKey = (e: KeyboardEvent) => {
        Effect.runSync(Queue.offer(keys, e.code))
      }

      const handleMove = (e: MouseEvent) => {
        Effect.runSync(Ref.set(mousePos, {
          x: (e.clientX / window.innerWidth) * 2 - 1,
          y: -(e.clientY / window.innerHeight) * 2 + 1,
        }))
      }

      window.addEventListener("click", handleClick)
      window.addEventListener("keydown", handleKey)
      window.addEventListener("mousemove", handleMove)

      yield* Effect.addFinalizer((_exit) =>
        Effect.sync(() => {
          window.removeEventListener("click", handleClick)
          window.removeEventListener("keydown", handleKey)
          window.removeEventListener("mousemove", handleMove)
        })
      )

      return {
        pollClick:   Queue.poll(clicks),
        pollKey:     Queue.poll(keys),
        getMousePos: Ref.get(mousePos),
      }
    }),
  }
) {}
