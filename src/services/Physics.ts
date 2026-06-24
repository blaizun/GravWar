import { Effect } from "effect"
import type { GravityMass, GameState, Projectile, Vec3 } from "../schema.js"

// PhysicsService uses the `succeed` form: pure functions, no setup Effects needed.
// This is an important pattern to show — not every service needs async setup.

const G = 30 // gravitational constant tuned for fun, not realism

const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const scale = (v: Vec3, s: number): Vec3 => ({ x: v.x * s, y: v.y * s, z: v.z * s })
const lenSq = (v: Vec3) => v.x * v.x + v.y * v.y + v.z * v.z
const normalize = (v: Vec3): Vec3 => {
  const l = Math.sqrt(lenSq(v))
  return l > 0 ? scale(v, 1 / l) : { x: 0, y: 0, z: 0 }
}

export class PhysicsService extends Effect.Service<PhysicsService>()(
  "GravWar/PhysicsService",
  {
    succeed: {
      // Euler integration step: apply gravity from each mass, then integrate velocity.
      // Both projectile and masses live at y=0, so the trajectory stays in the XZ plane.
      step(proj: Projectile, masses: ReadonlyArray<GravityMass>, dt: number): Projectile {
        let vel = { ...proj.velocity }

        for (const mass of masses) {
          const dir: Vec3 = {
            x: mass.position.x - proj.position.x,
            y: 0,
            z: mass.position.z - proj.position.z,
          }
          // Clamp minimum distance to avoid singularities near the mass
          const distSq = Math.max(lenSq(dir), 0.25)
          const accel = (G * mass.strength) / distSq
          vel = add(vel, scale(normalize(dir), accel * dt))
        }

        return {
          ...proj,
          position: add(proj.position, scale(vel, dt)),
          velocity: vel,
        }
      },

      isOutOfBounds(pos: Vec3, halfW: number, halfD: number): boolean {
        return Math.abs(pos.x) > halfW + 3 || Math.abs(pos.z) > halfD + 3
      },

      // Returns the id of whichever player was hit, or null
      hitPlayer(
        pos: Vec3,
        players: ReadonlyArray<{ id: 0 | 1; position: Vec3; isAlive: boolean }>,
        radius: number
      ): 0 | 1 | null {
        for (const p of players) {
          if (!p.isAlive) continue
          const dx = pos.x - p.position.x
          const dz = pos.z - p.position.z
          if (dx * dx + dz * dz < radius * radius) return p.id
        }
        return null
      },
    },
  }
) {}
