import { describe } from "vitest"
import { it, expect } from "@effect/vitest"
import { Effect } from "effect"
import { PhysicsService } from "../services/Physics.js"

// PhysicsService uses the `succeed` form — pure functions, zero setup.
// No mocking, no async, no browser. Just provide the Default layer and call methods.
describe("PhysicsService", () => {
  const provide = Effect.provide(PhysicsService.Default)

  it.effect("straight-line motion with no gravity masses", () =>
    Effect.gen(function* () {
      const physics = yield* PhysicsService
      const proj = {
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 5, y: 0, z: 0 },
        firedBy: 0 as const,
      }
      const stepped = physics.step(proj, [], 0.1)
      expect(stepped.position.x).toBeCloseTo(0.5)
      expect(stepped.position.z).toBeCloseTo(0)
      expect(stepped.velocity.x).toBeCloseTo(5) // velocity unchanged with no masses
    }).pipe(provide)
  )

  it.effect("a gravity mass pulls the projectile toward it", () =>
    Effect.gen(function* () {
      const physics = yield* PhysicsService
      const proj = {
        position: { x: -2, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        firedBy: 0 as const,
      }
      const mass = { position: { x: 2, y: 0, z: 0 }, strength: 10, ownerId: 0 as const }
      const stepped = physics.step(proj, [mass], 0.1)
      // Projectile should now have positive x velocity (pulled right toward mass)
      expect(stepped.velocity.x).toBeGreaterThan(0)
      expect(stepped.position.x).toBeGreaterThan(-2)
    }).pipe(provide)
  )

  it.effect("two equal masses on opposite sides cancel out", () =>
    Effect.gen(function* () {
      const physics = yield* PhysicsService
      const proj = {
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        firedBy: 0 as const,
      }
      const masses = [
        { position: { x: -3, y: 0, z: 0 }, strength: 5, ownerId: 0 as const },
        { position: { x: 3, y: 0, z: 0 }, strength: 5, ownerId: 1 as const },
      ]
      const stepped = physics.step(proj, masses, 0.1)
      // Net x force is zero; projectile shouldn't move horizontally
      expect(stepped.velocity.x).toBeCloseTo(0, 5)
    }).pipe(provide)
  )

  it.effect("isOutOfBounds rejects positions past the safety margin", () =>
    Effect.gen(function* () {
      const physics = yield* PhysicsService
      expect(physics.isOutOfBounds({ x: 0, y: 0, z: 0 }, 5, 4)).toBe(false)
      expect(physics.isOutOfBounds({ x: 7.9, y: 0, z: 0 }, 5, 4)).toBe(false)
      expect(physics.isOutOfBounds({ x: 8.1, y: 0, z: 0 }, 5, 4)).toBe(true)
      expect(physics.isOutOfBounds({ x: 0, y: 0, z: 7.1 }, 5, 4)).toBe(true)
    }).pipe(provide)
  )

  it.effect("hitPlayer detects a collision within radius", () =>
    Effect.gen(function* () {
      const physics = yield* PhysicsService
      const players = [
        { id: 1 as const, position: { x: 4, y: 0, z: 0 }, isAlive: true },
      ]
      expect(physics.hitPlayer({ x: 4.4, y: 0, z: 0 }, players, 0.65)).toBe(1)
      expect(physics.hitPlayer({ x: 5.0, y: 0, z: 0 }, players, 0.65)).toBe(null)
    }).pipe(provide)
  )

  it.effect("hitPlayer skips dead players", () =>
    Effect.gen(function* () {
      const physics = yield* PhysicsService
      const players = [
        { id: 1 as const, position: { x: 4, y: 0, z: 0 }, isAlive: false },
      ]
      expect(physics.hitPlayer({ x: 4, y: 0, z: 0 }, players, 0.65)).toBe(null)
    }).pipe(provide)
  )
})
