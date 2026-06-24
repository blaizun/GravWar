import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    // Node environment — no DOM, no WebGL.
    // This is only possible because Effect's Layer lets us swap out
    // RendererService and InputService for test doubles.
    environment: "node",
  },
})
