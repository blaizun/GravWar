import { Effect } from "effect"
import type { GravityMass, Projectile, Vec3 } from "../schema.js"

// PhysicsService uses the `succeed` form: pure functions, no setup Effects needed.
// This is an important pattern to show — not every service needs async setup.

const G = 30 // gravitational constant tuned for fun, not realism

const add       = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const scale     = (v: Vec3, s: number): Vec3 => ({ x: v.x * s, y: v.y * s, z: v.z * s })
const lenSq     = (v: Vec3) => v.x * v.x + v.y * v.y + v.z * v.z
const normalize = (v: Vec3): Vec3 => {
  const l = Math.sqrt(lenSq(v))
  return l > 0 ? scale(v, 1 / l) : { x: 0, y: 0, z: 0 }
}

// Extracted to module level so simulateTrajectory can call them without `this`.

function step(proj: Projectile, masses: ReadonlyArray<GravityMass>, dt: number): Projectile {
  let vel = { ...proj.velocity }
  for (const mass of masses) {
    const dir: Vec3 = { x: mass.position.x - proj.position.x, y: 0, z: mass.position.z - proj.position.z }
    const distSq = Math.max(lenSq(dir), 0.25)
    const accel = (G * mass.strength) / distSq
    vel = add(vel, scale(normalize(dir), accel * dt))
  }
  return { ...proj, position: add(proj.position, scale(vel, dt)), velocity: vel }
}

function isOutOfBounds(pos: Vec3, halfW: number, halfD: number): boolean {
  return Math.abs(pos.x) > halfW + 3 || Math.abs(pos.z) > halfD + 3
}

function hitPlayer(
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
}

// Runs a dry simulation and returns sampled world positions along the path.
// Used to render the shot-preview arc without touching game state.
function simulateTrajectory(
  startPos: Vec3,
  velocity: Vec3,
  masses: ReadonlyArray<GravityMass>,
  steps: number,
  dt: number,
  halfW: number,
  halfD: number
): Vec3[] {
  const points: Vec3[] = [startPos]
  let proj: Projectile = { position: startPos, velocity, firedBy: 0 }
  for (let i = 0; i < steps; i++) {
    proj = step(proj, masses, dt)
    points.push({ ...proj.position })
    if (isOutOfBounds(proj.position, halfW, halfD)) break
  }
  return points
}

export class PhysicsService extends Effect.Service<PhysicsService>()(
  "GravWar/PhysicsService",
  {
    succeed: { step, isOutOfBounds, hitPlayer, simulateTrajectory },
  }
) {}
