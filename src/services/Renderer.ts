import { Effect } from "effect"
import * as THREE from "three"
import type { GameState, Vec3 } from "../schema.js"

// RendererService owns all Three.js objects. Effect.acquireRelease ensures the
// WebGLRenderer is disposed and the canvas is removed if the runtime shuts down.

const PLAYER_COLORS = [0x4488ff, 0xff4444] as const
const TRAIL_LEN = 30

export class RendererService extends Effect.Service<RendererService>()(
  "GravWar/RendererService",
  {
    scoped: Effect.gen(function* () {
      // ── Scene ────────────────────────────────────────────────────────────
      const scene = new THREE.Scene()
      scene.background = new THREE.Color(0x06060f)
      scene.fog = new THREE.FogExp2(0x06060f, 0.018)

      // ── Camera ───────────────────────────────────────────────────────────
      const camera = new THREE.PerspectiveCamera(
        52,
        window.innerWidth / window.innerHeight,
        0.1,
        200
      )
      camera.position.set(0, 15, 11)
      camera.lookAt(0, 0, 0)

      // ── Renderer (scoped resource) ────────────────────────────────────────
      const renderer = yield* Effect.acquireRelease(
        Effect.sync(() => {
          const r = new THREE.WebGLRenderer({ antialias: true })
          r.setSize(window.innerWidth, window.innerHeight)
          r.setPixelRatio(Math.min(devicePixelRatio, 2))
          r.shadowMap.enabled = true
          r.shadowMap.type = THREE.PCFSoftShadowMap
          document.body.appendChild(r.domElement)
          return r
        }),
        (r) =>
          Effect.sync(() => {
            r.dispose()
            if (r.domElement.parentNode) {
              document.body.removeChild(r.domElement)
            }
          })
      )

      // ── Starfield ────────────────────────────────────────────────────────
      const starPositions = new Float32Array(1500 * 3)
      for (let i = 0; i < 1500; i++) {
        starPositions[i * 3 + 0] = (Math.random() - 0.5) * 150
        starPositions[i * 3 + 1] = (Math.random() - 0.5) * 150
        starPositions[i * 3 + 2] = (Math.random() - 0.5) * 150
      }
      const starGeo = new THREE.BufferGeometry()
      starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3))
      scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.08 })))

      // ── Platform ─────────────────────────────────────────────────────────
      const platform = new THREE.Mesh(
        new THREE.BoxGeometry(10, 0.35, 8),
        new THREE.MeshLambertMaterial({ color: 0x1a2f45 })
      )
      platform.position.y = -0.175
      platform.receiveShadow = true
      scene.add(platform)

      // Platform edge glow
      const edgeMesh = new THREE.LineSegments(
        new THREE.EdgesGeometry(platform.geometry),
        new THREE.LineBasicMaterial({ color: 0x2a6fa8 })
      )
      platform.add(edgeMesh)

      // ── Lighting ─────────────────────────────────────────────────────────
      scene.add(new THREE.AmbientLight(0x2a3050, 1.5))
      const sun = new THREE.DirectionalLight(0xffffff, 1.8)
      sun.position.set(6, 14, 8)
      sun.castShadow = true
      sun.shadow.mapSize.set(1024, 1024)
      scene.add(sun)

      // ── Player meshes ────────────────────────────────────────────────────
      const playerMeshes = PLAYER_COLORS.map((color) => {
        const mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.33, 0.75, 8),
          new THREE.MeshLambertMaterial({ color })
        )
        mesh.castShadow = true
        scene.add(mesh)
        return mesh
      })

      // ── Gravity mass meshes (one per player) ─────────────────────────────
      const massMeshes = PLAYER_COLORS.map((color, i) => {
        const group = new THREE.Group()

        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.45, 20, 20),
          new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.65 })
        )
        orb.castShadow = true
        group.add(orb)

        // Gravity field ring
        for (let r = 1; r <= 2; r++) {
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(r * 0.9, r * 0.9 + 0.06, 48),
            new THREE.MeshBasicMaterial({
              color,
              transparent: true,
              opacity: 0.15 / r,
              side: THREE.DoubleSide,
            })
          )
          ring.rotation.x = -Math.PI / 2
          group.add(ring)
        }

        group.visible = false
        scene.add(group)
        return group
      })

      // ── Ghost gravity well (placement preview) ───────────────────────────
      const ghostOrbMat = new THREE.MeshLambertMaterial({
        transparent: true,
        opacity: 0.3,
      })
      const ghostRingMats = [1, 2].map(
        () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.08, side: THREE.DoubleSide })
      )
      const ghostGroup = new THREE.Group()
      ghostGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 20), ghostOrbMat))
      for (let r = 1; r <= 2; r++) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(r * 0.9, r * 0.9 + 0.06, 48),
          ghostRingMats[r - 1]
        )
        ring.rotation.x = -Math.PI / 2
        ghostGroup.add(ring)
      }
      ghostGroup.visible = false
      scene.add(ghostGroup)

      // ── Projectile + trail ───────────────────────────────────────────────
      const projectileMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 12, 12),
        new THREE.MeshLambertMaterial({ color: 0xffdd00, emissive: 0x443300 })
      )
      projectileMesh.castShadow = true
      projectileMesh.visible = false
      scene.add(projectileMesh)

      const trailBuf = new Float32Array(TRAIL_LEN * 3)
      const trailAttr = new THREE.BufferAttribute(trailBuf, 3)
      const trailGeo = new THREE.BufferGeometry()
      trailGeo.setAttribute("position", trailAttr)
      const trailLine = new THREE.Line(
        trailGeo,
        new THREE.LineBasicMaterial({ color: 0xffdd00, transparent: true, opacity: 0.35 })
      )
      trailLine.visible = false
      scene.add(trailLine)

      const trail: Vec3[] = []

      // ── Shot preview (dashed arc shown during aiming) ────────────────────
      const PREVIEW_MAX = 150
      const previewBuf  = new Float32Array(PREVIEW_MAX * 3)
      const previewAttr = new THREE.BufferAttribute(previewBuf, 3)
      const previewGeo  = new THREE.BufferGeometry()
      previewGeo.setAttribute("position", previewAttr)
      previewGeo.setDrawRange(0, 0)
      const previewLine = new THREE.Line(
        previewGeo,
        new THREE.LineDashedMaterial({
          color: 0xaaddff,
          transparent: true,
          opacity: 0.5,
          dashSize: 0.28,
          gapSize: 0.14,
        })
      )
      previewLine.visible = false
      scene.add(previewLine)

      // ── HUD elements ─────────────────────────────────────────────────────
      const phaseEl = document.getElementById("phase")!
      const instructionEl = document.getElementById("instruction")!
      const s1El = document.getElementById("s1")!
      const s2El = document.getElementById("s2")!
      const roundLabelEl = document.getElementById("round-label")!

      // ── Raycaster (shared, reused each frame) ────────────────────────────
      const raycaster = new THREE.Raycaster()
      const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

      // ── Resize handler ────────────────────────────────────────────────────
      const onResize = () => {
        camera.aspect = window.innerWidth / window.innerHeight
        camera.updateProjectionMatrix()
        renderer.setSize(window.innerWidth, window.innerHeight)
      }
      window.addEventListener("resize", onResize)
      yield* Effect.addFinalizer((_exit) =>
        Effect.sync(() => window.removeEventListener("resize", onResize))
      )

      // ── Service API ──────────────────────────────────────────────────────
      return {
        // Convert NDC screen coords to a Y=0 world position via raycasting.
        raycastToGround(ndc: { x: number; y: number }): Vec3 | null {
          raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera)
          const target = new THREE.Vector3()
          return raycaster.ray.intersectPlane(groundPlane, target)
            ? { x: target.x, y: 0, z: target.z }
            : null
        },

        // Mirror game state into Three.js objects every frame.
        syncState(state: GameState): void {
          state.players.forEach((p, i) => {
            playerMeshes[i].position.set(p.position.x, p.position.y + 0.375, p.position.z)
            playerMeshes[i].visible = p.isAlive
          })

          massMeshes.forEach((g, i) => {
            g.visible = i < state.masses.length
          })
          state.masses.forEach((m, i) => {
            massMeshes[i].position.set(m.position.x, 0.45, m.position.z)
          })

          if (state.projectile) {
            const pos = state.projectile.position
            projectileMesh.position.set(pos.x, 0.18, pos.z)
            projectileMesh.visible = true
            trailLine.visible = true

            trail.push({ ...pos })
            if (trail.length > TRAIL_LEN) trail.shift()

            for (let i = 0; i < TRAIL_LEN; i++) {
              const t = trail[i] ?? pos
              trailBuf[i * 3 + 0] = t.x
              trailBuf[i * 3 + 1] = 0.18
              trailBuf[i * 3 + 2] = t.z
            }
            trailAttr.needsUpdate = true
          } else {
            projectileMesh.visible = false
            trailLine.visible = false
            trail.length = 0
          }
        },

        setShotPreview(points: Vec3[] | null): void {
          if (!points || points.length === 0) {
            previewLine.visible = false
            return
          }
          const count = Math.min(points.length, PREVIEW_MAX)
          for (let i = 0; i < count; i++) {
            previewBuf[i * 3 + 0] = points[i].x
            previewBuf[i * 3 + 1] = 0.18
            previewBuf[i * 3 + 2] = points[i].z
          }
          previewAttr.needsUpdate = true
          previewGeo.setDrawRange(0, count)
          previewLine.computeLineDistances()
          previewLine.visible = true
        },

        setGhostMass(pos: Vec3 | null, ownerId: 0 | 1): void {
          if (pos === null) {
            ghostGroup.visible = false
            return
          }
          const color = PLAYER_COLORS[ownerId]
          ghostOrbMat.color.set(color)
          ghostRingMats.forEach((m) => m.color.set(color))
          ghostGroup.position.set(pos.x, 0.45, pos.z)
          ghostGroup.visible = true
        },

        setHUD(phase: string, instruction: string): void {
          phaseEl.textContent = phase
          instructionEl.textContent = instruction
        },

        setScore(scores: readonly [number, number], round: number): void {
          s1El.textContent = String(scores[0])
          s2El.textContent = String(scores[1])
          roundLabelEl.textContent = `Round ${round}`
        },

        render(): void {
          renderer.render(scene, camera)
        },
      }
    }),
  }
) {}
