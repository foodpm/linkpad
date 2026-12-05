// 仿真鱼缸 3D 引擎：生命周期 + 鱼行为 + 氧气泵气泡/水流 + 鱼食 + 拖拽旋转/视角锁定 + 点击喂食
// 画布透明（alpha），鱼缸直接浮在首页壁纸上，不画任何房间场景
import * as THREE from 'three'
import { HUNGER_S, MAX_FISH, THEMES, clamp, type FishConfig, type FishSpecies, type TankStyle } from './types'
import { SPECIES3D, buildFish, disposeFish, type FishRig } from './fishModel'
import { CAMERA, FIT_BOX, TANK_IN, WATER_H, buildTank, envTexture, fitDistance, type TankScene } from './tankScene'

const MAX_ACTIVE_RENDERERS = 8 // 单页 WebGL 上下文预算
const FISH_LEN = 0.17         // 体长基准（世界单位，缸宽 1.0）
const REF_TANK_W = 250        // 物种表的 px/s 归一化基准缸宽
const EL_MIN = 0.08
const EL_MAX = 1.2
const DRAG_PX = 4             // 指针移动超过即视为拖拽
const CLICK_MS = 500          // 按下到抬起超过即不算点击
const PUMP_BUBBLES = 64       // 氧气泵气泡柱的气泡数
const PUMP_COL_R = 0.075      // 气泡柱半径（鱼会避开）

let activeRenderers = 0

export type FailReason = 'webgl' | 'budget'

export interface EngineOptions {
  theme: TankStyle
  fish: FishConfig[]
  lastFed: number
  /** 初始视角（locked 时保持不回正） */
  view: { locked: boolean; az: number; el: number }
  /** 投食时回调（组件据此更新 lastFed） */
  onFeed: () => void
  /** 锁定状态下拖动结束回调（组件据此持久化新视角） */
  onViewChange: (az: number, el: number) => void
  /** WebGL 不可用 / 超出上下文预算 */
  onFail: (reason: FailReason) => void
}

interface FishRuntime {
  id: string
  species: FishSpecies
  rig: FishRig
  vmax: number
  cruise: number
  school: boolean
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  tx: number; ty: number; tz: number
  retarget: number
  pulse: number
  /** 个体食欲 0.15~1.0，决定它是否会主动抢食（避免全体同步涌上） */
  appetite: number
  /** 发现食物后的反应时刻（0=未锁定），形成错峰取食 */
  reactAt: number
}

interface Ripple { mesh: THREE.Mesh; born: number; max: number; opacity: number }

export class FishTankEngine {
  private host: HTMLElement
  private opts: EngineOptions
  private renderer: THREE.WebGLRenderer | null = null
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.05, 40)
  private fog = new THREE.Fog('#1d4f6b', 1, 3)
  private envMap: THREE.Texture | null = null
  private tank: TankScene | null = null
  private theme: TankStyle
  private fishGroup = new THREE.Group()
  private fish: FishRuntime[] = []
  private food: { mesh: THREE.Mesh; vy: number; settledAt: number | null }[] = []
  private foodPool: THREE.Mesh[] = []
  private bubbles: { mesh: THREE.Mesh; vy: number; phase: number; born: number }[] = []
  private bubblePool: THREE.Mesh[] = []
  private ripples: Ripple[] = []
  private ripplePool: THREE.Mesh[] = []
  private uTime = { value: 0 }
  private hunger = 0
  private t = 0
  private raf = 0
  private lastTs = 0
  private running = false
  private destroyed = false
  private inView = true
  private docHidden = false
  private ctxLost = false
  private reducedMotion = false
  private skipFrame = false
  private bubbleAcc = 0
  private pumpRippleAcc = 0
  private W = 1
  private H = 1
  // 相机（绕缸体转）
  private az = CAMERA.az0
  private el = CAMERA.el0
  private azT = CAMERA.az0
  private elT = CAMERA.el0
  private dist = 0
  private locked = false
  private lastInteract = -10
  // 指针
  private pressing = false
  private dragging = false
  private moved = 0
  private downX = 0
  private downY = 0
  private lastX = 0
  private lastY = 0
  private downTs = 0
  private restoreDrag: (() => void) | null = null
  // 资源
  private foodGeo = new THREE.SphereGeometry(0.008, 6, 5)
  private foodMat = new THREE.MeshStandardMaterial({ color: 0xb98a4a, roughness: 0.85, metalness: 0 })
  private bubbleGeo = new THREE.SphereGeometry(1, 8, 6)
  private bubbleMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.5, clearcoat: 1, envMapIntensity: 2.4 })
  private rippleGeo = new THREE.RingGeometry(0.8, 1, 24)
  // 氧气泵气泡柱：一个 InstancedMesh
  private pumpMesh: THREE.InstancedMesh | null = null
  private pumpState = new Float32Array(PUMP_BUBBLES * 6) // x, y, z, vy, phase, size
  private pumpM4 = new THREE.Matrix4()
  private ro: ResizeObserver | null = null
  private io: IntersectionObserver | null = null
  private raycaster = new THREE.Raycaster()
  private waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TANK_IN.waterTop)
  private waterBox = new THREE.Box3(
    new THREE.Vector3(-TANK_IN.w / 2, TANK_IN.yFloor, -TANK_IN.d / 2),
    new THREE.Vector3(TANK_IN.w / 2, TANK_IN.waterTop, TANK_IN.d / 2),
  )

  constructor(host: HTMLElement, opts: EngineOptions) {
    this.host = host
    this.opts = opts
    this.theme = opts.theme
    if (activeRenderers >= MAX_ACTIVE_RENDERERS) { this.destroyed = true; opts.onFail('budget'); return }
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' })
    } catch {
      this.destroyed = true
      opts.onFail('webgl')
      return
    }
    activeRenderers++
    this.renderer = renderer
    renderer.setClearColor(0x000000, 0)
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    const cv = renderer.domElement
    cv.style.width = '100%'
    cv.style.height = '100%'
    cv.style.display = 'block'
    host.appendChild(cv)

    // 环境反射：玻璃质感的关键（不设 scene.background，画布保持透明）
    const env = envTexture()
    const pmrem = new THREE.PMREMGenerator(renderer)
    this.envMap = pmrem.fromEquirectangular(env).texture
    this.scene.environment = this.envMap
    env.dispose()
    pmrem.dispose()

    this.scene.fog = this.fog
    this.scene.add(this.fishGroup)

    // 氧气泵气泡柱
    this.pumpMesh = new THREE.InstancedMesh(this.bubbleGeo, this.bubbleMat, PUMP_BUBBLES)
    this.pumpMesh.renderOrder = 3
    this.pumpMesh.frustumCulled = false
    this.scene.add(this.pumpMesh)

    this.setLastFed(opts.lastFed)
    this.rebuildTank()
    this.resetPumpBubbles()
    this.setFish(opts.fish)
    this.setView(opts.view.az, opts.view.el, opts.view.locked)

    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    this.docHidden = document.hidden
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    this.io = new IntersectionObserver(es => {
      this.inView = es[0]?.isIntersecting ?? true
      this.syncRun()
    }, { threshold: 0.01 })
    this.io.observe(host)
    document.addEventListener('visibilitychange', this.onVis)
    window.addEventListener('dragstart', this.onDragStartCapture, true)
    host.addEventListener('pointerdown', this.onPointerDown)
    host.addEventListener('pointermove', this.onPointerMove)
    host.addEventListener('pointerup', this.onPointerUp)
    host.addEventListener('pointercancel', this.onPointerCancel)
    cv.addEventListener('webglcontextlost', this.onCtxLost)
    cv.addEventListener('webglcontextrestored', this.onCtxRestored)

    this.resize()
    this.syncRun()
  }

  // ---- 公开 API ----

  setTheme(theme: TankStyle): void {
    if (this.destroyed || !THEMES[theme]) return
    if (theme === this.theme && this.tank) return
    this.theme = theme
    this.rebuildTank()
    this.resetPumpBubbles()
    this.placeFish()
  }

  setFish(cfgs: FishConfig[]): void {
    if (this.destroyed) return
    const byId = new Map(this.fish.map(f => [f.id, f]))
    const next: FishRuntime[] = []
    for (const c of cfgs.slice(0, MAX_FISH)) {
      const ex = byId.get(c.id)
      if (ex) { next.push(ex); continue }
      next.push(this.makeFish(c))
    }
    for (const f of this.fish) {
      if (!next.includes(f)) {
        this.fishGroup.remove(f.rig.group)
        disposeFish(f.rig)
      }
    }
    this.fish = next
    this.placeFish()
  }

  setLastFed(ts: number): void {
    if (!ts) return
    this.hunger = Math.max(this.hunger, clamp((Date.now() - ts) / 1000 / HUNGER_S, 0, 1))
  }

  /** 视角：locked=true 时保持给定视角不再回正（拖动后仍可继续调整） */
  setView(az: number, el: number, locked: boolean): void {
    if (this.destroyed) return
    this.locked = locked
    if (locked) {
      this.az = this.azT = az
      this.el = this.elT = clamp(el, EL_MIN, EL_MAX)
      this.lastInteract = this.t
    }
  }

  getView(): { az: number; el: number } {
    return { az: this.az, el: this.el }
  }

  /** 随机位置投食（设置面板 / 喂食按钮用） */
  feedRandom(): void {
    if (this.destroyed || !this.renderer) return
    this.dropFood((Math.random() - 0.5) * TANK_IN.w * 0.7, (Math.random() - 0.5) * TANK_IN.d * 0.6)
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.syncRun()
    try { this.ro?.disconnect() } catch { /* noop */ }
    try { this.io?.disconnect() } catch { /* noop */ }
    document.removeEventListener('visibilitychange', this.onVis)
    window.removeEventListener('dragstart', this.onDragStartCapture, true)
    this.host.removeEventListener('pointerdown', this.onPointerDown)
    this.host.removeEventListener('pointermove', this.onPointerMove)
    this.host.removeEventListener('pointerup', this.onPointerUp)
    this.host.removeEventListener('pointercancel', this.onPointerCancel)
    this.restoreAncestorDrag()

    for (const f of this.fish) disposeFish(f.rig)
    this.fish = []
    this.fishGroup.clear()
    for (const m of [...this.foodPool, ...this.bubblePool, ...this.ripplePool, ...this.food.map(f => f.mesh), ...this.bubbles.map(b => b.mesh), ...this.ripples.map(r => r.mesh)]) {
      m.removeFromParent()
    }
    for (const r of [...this.ripplePool, ...this.ripples.map(x => x.mesh)]) (r.material as THREE.Material).dispose()
    this.foodPool = []; this.bubblePool = []; this.ripplePool = []
    this.food = []; this.bubbles = []; this.ripples = []
    this.foodGeo.dispose(); this.foodMat.dispose()
    this.bubbleGeo.dispose(); this.bubbleMat.dispose()
    this.rippleGeo.dispose()
    this.pumpMesh?.dispose()
    this.pumpMesh = null

    if (this.tank) {
      this.scene.remove(this.tank.group)
      this.tank.dispose()
      this.tank = null
    }
    this.envMap?.dispose()
    this.envMap = null
    this.scene.environment = null

    if (this.renderer) {
      const cv = this.renderer.domElement
      cv.removeEventListener('webglcontextlost', this.onCtxLost)
      cv.removeEventListener('webglcontextrestored', this.onCtxRestored)
      this.renderer.dispose()
      this.renderer.forceContextLoss()
      cv.remove()
      this.renderer = null
    }
    activeRenderers--
  }

  // ---- 内部：生命周期 ----

  private onVis = (): void => { this.docHidden = document.hidden; this.syncRun() }

  private onCtxLost = (e: Event): void => {
    e.preventDefault()
    this.ctxLost = true
    this.syncRun()
  }

  private onCtxRestored = (): void => {
    this.ctxLost = false
    this.syncRun()
  }

  private syncRun(): void {
    const should = this.inView && !this.docHidden && !this.ctxLost && !this.destroyed
    if (should && !this.running) {
      this.running = true
      this.lastTs = 0
      this.raf = requestAnimationFrame(this.loop)
    } else if (!should && this.running) {
      this.running = false
      cancelAnimationFrame(this.raf)
    }
  }

  private loop = (ts: number): void => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.loop)
    if (!this.lastTs) { this.lastTs = ts; return }
    let dt = (ts - this.lastTs) / 1000
    this.lastTs = ts
    if (dt > 0.05) dt = 0.05
    if (dt <= 0) return
    // 减少动态效果：降到 30fps
    if (this.reducedMotion) {
      this.skipFrame = !this.skipFrame
      if (this.skipFrame) return
    }
    this.t += dt
    this.update(dt)
    this.renderFrame()
  }

  private resize(): void {
    if (this.destroyed || !this.renderer) return
    const rect = this.host.getBoundingClientRect()
    if (rect.width < 4 || rect.height < 4) return
    this.W = rect.width
    this.H = rect.height
    this.renderer.setSize(rect.width, rect.height, false)
    this.camera.aspect = rect.width / rect.height
    this.camera.updateProjectionMatrix()
    this.applyCamera(0, true)
    this.renderFrame()
  }

  private renderFrame(): void {
    this.renderer?.render(this.scene, this.camera)
  }

  // ---- 内部：环境 ----

  private rebuildTank(): void {
    const theme = THEMES[this.theme]
    if (this.tank) {
      this.scene.remove(this.tank.group)
      this.tank.dispose()
    }
    this.tank = buildTank(theme, this.uTime)
    this.scene.add(this.tank.group)
    this.fog.color.set(theme.water.bottom)
    if (this.renderer) this.renderer.toneMappingExposure = theme.lights.exposure
  }

  private yBot(): number {
    return (this.tank ? this.tank.sandTop : TANK_IN.yFloor + 0.1) + 0.04
  }

  // ---- 内部：氧气泵 ----

  /** 气泡从气石表面出生，沿柱体上升，越高越散、越大 */
  private resetPumpBubbles(): void {
    const p = this.tank?.pump
    const s = this.pumpState
    for (let i = 0; i < PUMP_BUBBLES; i++) {
      const o = i * 6
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.014
      s[o] = (p?.x ?? 0) + Math.cos(a) * r
      s[o + 1] = (p?.y ?? 0) + Math.random() * (TANK_IN.waterTop - (p?.y ?? 0))
      s[o + 2] = (p?.z ?? 0) + Math.sin(a) * r
      s[o + 3] = 0.2 + Math.random() * 0.16
      s[o + 4] = Math.random() * Math.PI * 2
      s[o + 5] = 0.005 + Math.random() * 0.006
    }
  }

  private updatePump(dt: number): void {
    if (!this.pumpMesh || !this.tank) return
    const p = this.tank.pump
    const s = this.pumpState
    const top = TANK_IN.waterTop - 0.008
    const span = Math.max(0.01, top - p.y)
    const m4 = this.pumpM4
    for (let i = 0; i < PUMP_BUBBLES; i++) {
      const o = i * 6
      let x = s[o], y = s[o + 1], z = s[o + 2]
      const ph = s[o + 4]
      y += s[o + 3] * dt
      // 上升时左右摇摆并逐渐散开
      const prog = (y - p.y) / span
      x += Math.sin(this.t * 7 + ph) * 0.05 * dt + (x - p.x) * 0.5 * dt
      z += Math.cos(this.t * 6 + ph * 1.3) * 0.05 * dt + (z - p.z) * 0.5 * dt
      if (y > top) {
        // 到达水面：破裂，回到气石重新出生
        const a = Math.random() * Math.PI * 2, r = Math.random() * 0.014
        x = p.x + Math.cos(a) * r
        y = p.y + Math.random() * 0.02
        z = p.z + Math.sin(a) * r
        s[o + 3] = 0.2 + Math.random() * 0.16
      }
      s[o] = x; s[o + 1] = y; s[o + 2] = z
      const size = s[o + 5] * (1 + prog * 0.8)
      m4.makeScale(size, size, size)
      m4.setPosition(x, y, z)
      this.pumpMesh.setMatrixAt(i, m4)
    }
    this.pumpMesh.instanceMatrix.needsUpdate = true

    // 气泡柱顶破水面：持续的小涟漪
    this.pumpRippleAcc += dt
    if (this.pumpRippleAcc > 0.22 && this.ripples.length < 6) {
      this.pumpRippleAcc = 0
      this.spawnRipple(p.x + (Math.random() - 0.5) * 0.05, p.z + (Math.random() - 0.5) * 0.05, 0.035 + Math.random() * 0.03, 0.32)
    }
  }

  // ---- 内部：鱼 ----

  private makeFish(cfg: FishConfig): FishRuntime {
    const sp = SPECIES3D[cfg.species] ?? SPECIES3D.goldfish
    const seed = Math.floor(Math.random() * 1e9)
    const len = FISH_LEN * sp.size * (cfg.size || 1)
    const speedScale = 1 / REF_TANK_W
    const rig = buildFish(cfg.species, len, seed, this.uTime)
    this.fishGroup.add(rig.group)
    return {
      id: cfg.id,
      species: cfg.species,
      rig,
      vmax: sp.speed[1] * speedScale * (0.9 + Math.random() * 0.3),
      cruise: (sp.speed[0] + Math.random() * (sp.speed[1] - sp.speed[0]) * 0.5) * speedScale,
      school: !!sp.school,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      tx: 0, ty: 0, tz: 0, retarget: 0, pulse: 0,
      appetite: 0.15 + Math.random() * 0.85,
      reactAt: 0,
    }
  }

  private placeFish(): void {
    const { w, d, waterTop } = TANK_IN
    const yBot = this.yBot()
    for (const f of this.fish) {
      f.x = clamp(f.x || (Math.random() - 0.5) * w * 0.7, -w * 0.4, w * 0.4)
      f.y = clamp(f.y || yBot + Math.random() * (waterTop - yBot) * 0.6, yBot, waterTop - 0.06)
      f.z = clamp(f.z || (Math.random() - 0.5) * d * 0.6, -d * 0.35, d * 0.35)
      f.tx = f.x; f.ty = f.y; f.tz = f.z
    }
  }

  // ---- 内部：交互 ----

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.destroyed) return
    this.pressing = true
    this.dragging = false
    this.moved = 0
    this.downX = this.lastX = e.clientX
    this.downY = this.lastY = e.clientY
    this.downTs = performance.now()
    this.freezeAncestorDrag()
    try { this.host.setPointerCapture(e.pointerId) } catch { /* noop */ }
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.pressing) return
    const dx = e.clientX - this.lastX, dy = e.clientY - this.lastY
    this.lastX = e.clientX
    this.lastY = e.clientY
    this.moved = Math.max(this.moved, Math.hypot(e.clientX - this.downX, e.clientY - this.downY))
    if (this.moved > DRAG_PX) this.dragging = true
    if (this.dragging) {
      this.azT -= dx * 0.0085
      this.elT = clamp(this.elT + dy * 0.0065, EL_MIN, EL_MAX)
      this.lastInteract = this.t
    }
  }

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.pressing) return
    this.pressing = false
    const wasDragging = this.dragging
    this.dragging = false
    this.restoreAncestorDrag()
    try { this.host.releasePointerCapture(e.pointerId) } catch { /* noop */ }
    const quick = performance.now() - this.downTs < CLICK_MS
    if (!wasDragging && quick) this.feedAtClient(e.clientX, e.clientY)
    this.lastInteract = this.t
    // 锁定状态下把新视角交给组件持久化
    if (wasDragging && this.locked) this.opts.onViewChange(this.azT, this.elT)
  }

  private onPointerCancel = (): void => {
    if (!this.pressing) return
    this.pressing = false
    this.dragging = false
    this.restoreAncestorDrag()
    this.lastInteract = this.t
  }

  /** 卡片外层 wrapper 是 HTML5 draggable 的：按住鱼缸时临时关掉，避免触发排序拖拽 */
  private freezeAncestorDrag(): void {
    const wrap = this.host.closest('[draggable]') as HTMLElement | null
    if (!wrap) return
    const prev = wrap.getAttribute('draggable')
    wrap.setAttribute('draggable', 'false')
    this.restoreDrag = () => {
      if (prev === null) wrap.removeAttribute('draggable')
      else wrap.setAttribute('draggable', prev)
      this.restoreDrag = null
    }
  }

  private restoreAncestorDrag(): void {
    this.restoreDrag?.()
  }

  /** dragstart 派发在拖拽源（draggable 祖先）上，不经过子元素，只能在捕获阶段拦 */
  private onDragStartCapture = (e: DragEvent): void => {
    if (this.pressing) e.preventDefault()
  }

  /** 屏幕坐标 → 缸内坐标：先打水面，打不中再打水体盒；点在缸外不投食 */
  private feedAtClient(cx: number, cy: number): void {
    if (!this.renderer) return
    const r = this.renderer.domElement.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -(((cy - r.top) / r.height) * 2 - 1))
    this.raycaster.setFromCamera(ndc, this.camera)
    const ray = this.raycaster.ray
    const hit = new THREE.Vector3()
    let p: THREE.Vector3 | null = null
    if (ray.intersectPlane(this.waterPlane, hit) && Math.abs(hit.x) <= TANK_IN.w / 2 && Math.abs(hit.z) <= TANK_IN.d / 2) {
      p = hit
    } else if (ray.intersectBox(this.waterBox, hit)) {
      p = hit
    }
    if (!p) return
    this.dropFood(
      clamp(p.x, -TANK_IN.w / 2 + 0.05, TANK_IN.w / 2 - 0.05),
      clamp(p.z, -TANK_IN.d / 2 + 0.05, TANK_IN.d / 2 - 0.05),
    )
  }

  private dropFood(x: number, z: number): void {
    if (this.food.length > 60) return
    const n = 6 + Math.floor(Math.random() * 4)
    for (let i = 0; i < n; i++) {
      const mesh = this.foodPool.pop() || new THREE.Mesh(this.foodGeo, this.foodMat)
      mesh.position.set(x + (Math.random() - 0.5) * 0.05, TANK_IN.waterTop - 0.02, z + (Math.random() - 0.5) * 0.05)
      mesh.visible = true
      mesh.scale.setScalar(0.8 + Math.random() * 0.7)
      this.scene.add(mesh)
      this.food.push({ mesh, vy: 0.05 + Math.random() * 0.06, settledAt: null })
    }
    this.spawnRipple(x, z, 0.12, 0.5)
    this.hunger = Math.max(this.hunger, 0.7)
    this.opts.onFeed()
  }

  private spawnRipple(x: number, z: number, max: number, opacity: number): void {
    const mesh = this.ripplePool.pop() || new THREE.Mesh(this.rippleGeo, new THREE.MeshBasicMaterial({
      color: '#ffffff', transparent: true, opacity, depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: false,
    }))
    mesh.position.set(x, TANK_IN.waterTop + 0.002, z)
    mesh.rotation.set(-Math.PI / 2, 0, 0)
    mesh.scale.setScalar(max * 0.17)
    mesh.renderOrder = 5
    this.scene.add(mesh)
    this.ripples.push({ mesh, born: this.t, max, opacity })
  }

  private spawnBubble(): void {
    const size = THEMES[this.theme].bubbles.size
    const mesh = this.bubblePool.pop() || new THREE.Mesh(this.bubbleGeo, this.bubbleMat)
    mesh.position.set((Math.random() - 0.5) * TANK_IN.w * 0.9, this.yBot() - 0.02, (Math.random() - 0.5) * TANK_IN.d * 0.6)
    mesh.scale.setScalar(0.006 * size)
    mesh.renderOrder = 3
    this.scene.add(mesh)
    this.bubbles.push({ mesh, vy: 0.09 + Math.random() * 0.12, phase: Math.random() * Math.PI * 2, born: this.t })
  }

  // ---- 内部：更新 ----

  private update(dt: number): void {
    this.uTime.value = this.t
    this.hunger = Math.min(1, this.hunger + dt / HUNGER_S)
    this.tank?.update(this.t, this.az, dt)
    this.updatePump(dt)

    // 鱼食：下沉 → 落底 → 11s 后淡出回收
    const floor = this.yBot() - 0.01
    for (let i = this.food.length - 1; i >= 0; i--) {
      const p = this.food[i]
      if (p.mesh.position.y > floor) {
        p.vy = Math.min(0.28, p.vy + 0.12 * dt)
        p.mesh.position.y -= p.vy * dt
        p.mesh.position.x += Math.sin(this.t * 2 + i) * 0.01 * dt
      } else if (p.settledAt == null) {
        p.settledAt = this.t
      }
      if (p.settledAt != null && this.t - p.settledAt > 11) {
        p.mesh.removeFromParent()
        p.mesh.visible = false
        this.foodPool.push(p.mesh)
        this.food.splice(i, 1)
      }
    }

    for (const f of this.fish) this.updateFish(f, dt)

    // 零星气泡（底砂里偶尔冒出的）
    this.bubbleAcc += dt * THEMES[this.theme].bubbles.rate
    while (this.bubbleAcc > 1 && this.bubbles.length < 10) {
      this.bubbleAcc -= 1
      this.spawnBubble()
    }
    const bSize = THEMES[this.theme].bubbles.size
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i]
      b.mesh.position.y += b.vy * dt
      b.mesh.position.x += Math.sin(this.t * 2.5 + b.phase) * 0.02 * dt
      const age = this.t - b.born
      b.mesh.scale.setScalar(Math.min(0.016 * bSize, 0.006 * bSize + age * 0.012))
      if (b.mesh.position.y > TANK_IN.waterTop - 0.02) {
        b.mesh.removeFromParent()
        this.bubblePool.push(b.mesh)
        this.bubbles.splice(i, 1)
      }
    }

    // 涟漪
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]
      const k = (this.t - r.born) / 0.7
      if (k >= 1) {
        r.mesh.removeFromParent()
        this.ripplePool.push(r.mesh)
        this.ripples.splice(i, 1)
        continue
      }
      r.mesh.scale.setScalar(r.max * (0.17 + 0.83 * k))
      ;(r.mesh.material as THREE.MeshBasicMaterial).opacity = r.opacity * (1 - k)
    }

    this.updateCamera(dt)
  }

  private updateCamera(dt: number): void {
    if (this.dragging || this.locked) {
      // 跟手阻尼（锁定时保持当前视角，不回正）
      const k = 1 - Math.exp(-22 * dt)
      this.az += (this.azT - this.az) * k
      this.el += (this.elT - this.el) * k
    } else if (this.t - this.lastInteract > 0.9) {
      // 松手 0.9s 后回正：az 先归一到 (-π, π]，保证走最短路径
      this.az = Math.atan2(Math.sin(this.az), Math.cos(this.az))
      const k = 1 - Math.exp(-2.4 * dt)
      this.az += (CAMERA.az0 - this.az) * k
      this.el += (CAMERA.el0 - this.el) * k
      this.azT = this.az
      this.elT = this.el
    }
    this.applyCamera(dt, false)
  }

  private applyCamera(dt: number, snap: boolean): void {
    const fovY = THREE.MathUtils.degToRad(CAMERA.fov)
    const fit = fitDistance(FIT_BOX, this.az, this.el, fovY, this.W / this.H, CAMERA.margin)
    // 转动时缸体始终"刚好装满"，低通避免抖动
    this.dist = snap || this.dist <= 0 ? fit : this.dist + (fit - this.dist) * (1 - Math.exp(-6 * dt))
    const ce = Math.cos(this.el), se = Math.sin(this.el)
    const c = FIT_BOX.getCenter(new THREE.Vector3())
    this.camera.position.set(c.x + ce * Math.sin(this.az) * this.dist, c.y + se * this.dist, c.z + ce * Math.cos(this.az) * this.dist)
    this.camera.lookAt(c)
    // 深度雾：只让最后方的造景略微融进水色，不能把鱼洗白
    this.fog.near = this.dist - 0.3
    this.fog.far = this.dist + 2.6
  }

  private updateFish(f: FishRuntime, dt: number): void {
    const { w: W, d: D, waterTop } = TANK_IN
    const len = f.rig.len
    const yTop = waterTop - 0.06
    const yBot = this.yBot()
    let dx = 0, dy = 0, dz = 0, spd = f.cruise

    // 觅食：视野范围 + 个体食欲 + 反应延迟，避免全体瞬间同步涌上
    let target: { mesh: THREE.Mesh } | null = null
    if (this.food.length > 0) {
      let bd = Infinity
      for (const p of this.food) {
        const d = (p.mesh.position.x - f.x) ** 2 + (p.mesh.position.y - f.y) ** 2 + (p.mesh.position.z - f.z) ** 2
        if (d < bd) { bd = d; target = p }
      }
      const visionR = Math.max(W, WATER_H) * 0.6
      const aware = bd < visionR * visionR && this.hunger * f.appetite > 0.5
      if (!aware) {
        f.reactAt = 0
        target = null
      } else if (f.reactAt === 0) {
        // 首次看到食物：随机延迟后再动身，令反应错峰
        f.reactAt = this.t + 0.3 + Math.random() * 1.5
        target = null
      } else if (this.t < f.reactAt) {
        target = null
      }
      if (target) {
        const px = target.mesh.position.x, py = target.mesh.position.y, pz = target.mesh.position.z
        const d = Math.sqrt(bd) || 1
        dx = px - f.x; dy = py - f.y; dz = pz - f.z
        spd = f.vmax * (1.0 + this.hunger * 0.4)
        if (d < len * 0.3) {
          target.mesh.removeFromParent()
          target.mesh.visible = false
          this.foodPool.push(target.mesh)
          this.food.splice(this.food.indexOf(target as typeof this.food[number]), 1)
          this.hunger = Math.max(0, this.hunger - 0.12)
          f.pulse = 1
          f.reactAt = 0
          target = null
        }
      }
    } else {
      f.reactAt = 0
    }

    if (!target) {
      f.retarget -= dt
      if (f.retarget <= 0) {
        f.retarget = 2 + Math.random() * 3
        f.tx = (Math.random() - 0.5) * (W - len * 1.4)
        f.ty = yBot + Math.random() * (yTop - yBot)
        f.tz = (Math.random() - 0.5) * (D - 0.15)
        if (this.hunger > 0.6 && this.food.length === 0) f.ty = yBot + Math.random() * 0.05
      }
      dx = f.tx - f.x; dy = f.ty - f.y; dz = f.tz - f.z
      spd = f.cruise * (this.hunger > 0.35 && this.food.length === 0 ? 0.8 : 1)
    }

    const dl = Math.hypot(dx, dy, dz) || 1
    let ndx = dx / dl, ndy = dy / dl, ndz = dz / dl

    // 软边界
    const m = len * 0.6
    if (f.x < -W / 2 + m) ndx += ((-W / 2 + m) - f.x) * 2
    if (f.x > W / 2 - m) ndx -= (f.x - (W / 2 - m)) * 2
    if (f.y < yBot + m * 0.5) ndy += ((yBot + m * 0.5) - f.y) * 3
    if (f.y > yTop - m * 0.5) ndy -= (f.y - (yTop - m * 0.5)) * 3
    if (f.z < -D / 2 + m) ndz += ((-D / 2 + m) - f.z) * 2
    if (f.z > D / 2 - m) ndz -= (f.z - (D / 2 - m)) * 2

    // 成群：同种小鱼向群体质心靠拢并对齐方向
    if (f.school) {
      let cx = 0, cy = 0, cz = 0, avx = 0, avy = 0, avz = 0, n = 0
      for (const o of this.fish) {
        if (o === f || o.species !== f.species) continue
        const ex = o.x - f.x, ey = o.y - f.y, ez = o.z - f.z
        if (ex * ex + ey * ey + ez * ez < 0.16) {
          cx += o.x; cy += o.y; cz += o.z
          avx += o.vx; avy += o.vy; avz += o.vz
          n++
        }
      }
      if (n > 0) {
        ndx += (cx / n - f.x) * 1.6 + avx / n * 4
        ndy += (cy / n - f.y) * 1.6 + avy / n * 4
        ndz += (cz / n - f.z) * 1.6 + avz / n * 4
      }
    }

    // 氧气泵：鱼会避开气泡柱，并被上升水流轻轻托起
    const pump = this.tank?.pump
    if (pump) {
      const px = f.x - pump.x, pz = f.z - pump.z
      const pd = Math.hypot(px, pz)
      if (pd < PUMP_COL_R) {
        const k = 1 - pd / PUMP_COL_R
        const inv = pd > 1e-4 ? 1 / pd : 0
        ndx += px * inv * k * 1.5
        ndz += pz * inv * k * 1.5
        ndy += k * 0.5
      }
    }

    // 分离
    for (const o of this.fish) {
      if (o === f) continue
      const ex = f.x - o.x, ey = f.y - o.y, ez = f.z - o.z
      const d2 = ex * ex + ey * ey + ez * ez
      const rr = (len + o.rig.len) * 0.42
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2), push = 1.2 * (1 - d / rr)
        ndx += ex / d * push; ndy += ey / d * push; ndz += ez / d * push
      }
    }

    const nl = Math.hypot(ndx, ndy, ndz) || 1
    const k = 1 - Math.exp(-2.5 * dt)
    f.vx += (ndx / nl * spd - f.vx) * k
    f.vy += (ndy / nl * spd - f.vy) * k
    f.vz += (ndz / nl * spd - f.vz) * k
    f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt
    f.x = clamp(f.x, -W / 2 + len * 0.2, W / 2 - len * 0.2)
    f.y = clamp(f.y, yBot, yTop)
    f.z = clamp(f.z, -D / 2 + len * 0.2, D / 2 - len * 0.2)

    // 姿态：局部 +X 为前进方向
    const v = Math.hypot(f.vx, f.vy, f.vz) || 0.001
    const fwd = new THREE.Vector3(f.vx / v, f.vy / v, f.vz / v)
    const up = new THREE.Vector3(0, 1, 0)
    const right = new THREE.Vector3().crossVectors(fwd, up)
    if (right.lengthSq() < 1e-5) right.set(0, 0, 1)
    right.normalize()
    const up2 = new THREE.Vector3().crossVectors(right, fwd).normalize()
    f.rig.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fwd, up2, right))
    // 侧倾（转弯时）
    f.rig.group.rotateZ(clamp(f.vx * f.vz * 0.02, -0.25, 0.25))
    f.rig.group.position.set(f.x, f.y, f.z)

    // 摆尾相位随速度；身体波动幅度也随速度变化（游得快摆得大）
    f.pulse = Math.max(0, f.pulse - dt * 3)
    const speedK = Math.min(1, v / f.vmax)
    const beat = Math.sin(this.t * (3 + v * 0.6)) * 0.28 * (0.6 + 0.4 * speedK)
    f.rig.tailBase.rotation.y = beat
    const shader = (f.rig.bodyMat as THREE.Material & { userData?: { shader?: { uniforms: { uWave: { value: THREE.Vector4 } } } } }).userData?.shader
    if (shader) shader.uniforms.uWave.value.x = f.rig.bodyAmp * (0.45 + 0.8 * speedK)
  }
}
