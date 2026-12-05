// 天气特效画布引擎（Canvas 2D，从 0 实现）
// 天空层（阳光光柱 / 星空 / 云 / 雾）+ 降水（雨 / 雪 / 冰雹 / 雷暴）+ 浏览器底部积攒 + 一键清除
// 画布铺满视口、pointer-events:none，粒子落在视口底部并堆积成积雪 / 积水 / 冰粒堆
import type { FxKind, FxSpec } from './types'

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v
}

export interface FxOptions {
  spec: FxSpec
  /** 风速 km/h，决定雨雪斜度与飘移 */
  wind: number
  /** 是否在底部积攒 */
  accumulate: boolean
}

type AccumMode = 'none' | 'water' | 'pile'

const COL_W = 3            // 高度图列宽（px）
const SNOW_CAP = 0.2       // 积雪最高占视口高度比例
const HAIL_CAP = 0.13
const WATER_CAP = 0.16     // 积水最高占视口高度比例

interface Drop { x: number; y: number; len: number; speed: number; alpha: number; lw: number; layer: number }
interface Flake { x: number; y: number; r: number; vy: number; vx: number; phase: number; sway: number; alpha: number }
interface Pellet { x: number; y: number; vx: number; vy: number; r: number; bounces: number }
interface Ripple { x: number; y: number; age: number; max: number }
interface Splash { x: number; y: number; vx: number; vy: number; life: number }
interface Mote { x: number; y: number; vx: number; vy: number; size: number; phase: number; alpha: number }
interface Star { x: number; y: number; r: number; phase: number; speed: number }
interface Blob { x: number; y: number; rx: number; ry: number; speed: number; alpha: number }
interface Settled { x: number; y: number; r: number }

export class WeatherFxEngine {
  private cv: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private W = 1
  private H = 1
  private dpr = 1
  private spec: FxSpec = { kind: 'sun', intensity: 1 }
  private wind = 0
  private accumulate = true
  private mode: AccumMode = 'none'
  private t = 0
  private raf = 0
  private last = 0
  private running = false
  private destroyed = false
  private frame = 0
  // 粒子
  private drops: Drop[] = []
  private flakes: Flake[] = []
  private pellets: Pellet[] = []
  private ripples: Ripple[] = []
  private splashes: Splash[] = []
  private motes: Mote[] = []
  private stars: Star[] = []
  private blobs: Blob[] = []
  // 积攒
  private heights = new Float32Array(0)
  private cols = 0
  private water = 0
  private settled: Settled[] = []
  private clearing = false
  // 闪电
  private flash = 0
  private bolt: { pts: [number, number][]; life: number } | null = null
  private nextBolt = 4
  private sprite: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement) {
    this.cv = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas unavailable')
    this.ctx = ctx
    this.sprite = makeFlakeSprite()
    this.resize()
    document.addEventListener('visibilitychange', this.onVis)
    this.start()
  }

  // ---- 公开 API ----

  setWeather(o: FxOptions): void {
    const prevKind = this.spec.kind
    this.spec = o.spec
    this.wind = o.wind
    this.accumulate = o.accumulate
    const mode = this.modeOf(o.spec.kind)
    if (mode !== this.mode || prevKind !== o.spec.kind) {
      // 积攒形态变了（积水 ↔ 堆积 ↔ 无）就清空重来
      this.mode = mode
      this.water = 0
      this.heights.fill(0)
      this.settled = []
      this.clearing = false
    }
    this.build()
  }

  setAccumulate(on: boolean): void {
    this.accumulate = on
  }

  /** 一键清除：积雪融化 / 积水排空 */
  clear(): void {
    if (this.getAccumulation() <= 0) return
    this.clearing = true
  }

  /** 当前积攒量 0~1 */
  getAccumulation(): number {
    if (this.mode === 'water') return clamp(this.water / (this.H * WATER_CAP), 0, 1)
    if (this.mode === 'pile') {
      let m = 0
      for (let i = 0; i < this.cols; i++) if (this.heights[i] > m) m = this.heights[i]
      const cap = this.H * (this.spec.kind === 'hail' ? HAIL_CAP : SNOW_CAP)
      return clamp(m / cap, 0, 1)
    }
    return 0
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.stop()
    document.removeEventListener('visibilitychange', this.onVis)
  }

  // ---- 生命周期 ----

  private onVis = (): void => {
    if (document.hidden) this.stop()
    else this.start()
  }

  private start(): void {
    if (this.running || this.destroyed) return
    this.running = true
    this.last = 0
    this.raf = requestAnimationFrame(this.loop)
  }

  private stop(): void {
    if (!this.running) return
    this.running = false
    cancelAnimationFrame(this.raf)
  }

  private loop = (ts: number): void => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.loop)
    if (!this.last) { this.last = ts; return }
    let dt = (ts - this.last) / 1000
    this.last = ts
    if (dt > 0.05) dt = 0.05
    if (dt <= 0) return
    this.t += dt
    this.frame++
    this.update(dt)
    this.draw()
  }

  private resize(): void {
    const w = Math.max(1, this.cv.clientWidth || window.innerWidth)
    const h = Math.max(1, this.cv.clientHeight || window.innerHeight)
    this.W = w
    this.H = h
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.cv.width = Math.round(w * this.dpr)
    this.cv.height = Math.round(h * this.dpr)
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    // 高度图按比例重采样，保留已有积雪
    const cols = Math.max(1, Math.ceil(w / COL_W))
    if (cols !== this.cols) {
      const next = new Float32Array(cols)
      for (let i = 0; i < cols; i++) {
        const src = this.cols ? Math.min(this.cols - 1, Math.floor(i / cols * this.cols)) : 0
        next[i] = this.cols ? this.heights[src] : 0
      }
      this.heights = next
      this.cols = cols
    }
    this.build()
  }

  /** 视口尺寸变化时由外部调用 */
  handleResize(): void {
    if (this.destroyed) return
    this.resize()
  }

  private modeOf(kind: FxKind): AccumMode {
    if (kind === 'rain' || kind === 'storm') return 'water'
    if (kind === 'snow' || kind === 'hail') return 'pile'
    return 'none'
  }

  // ---- 构建粒子 ----

  private build(): void {
    const { W, H } = this
    const area = W * H
    const k = this.spec.intensity
    const kind = this.spec.kind

    if (kind === 'rain' || kind === 'storm') {
      const n = Math.round(clamp(area / 9000, 60, 420) * (0.35 + 0.65 * k) * (kind === 'storm' ? 1.25 : 1))
      this.drops = Array.from({ length: n }, () => this.newDrop(false))
    } else this.drops = []

    if (kind === 'snow') {
      const n = Math.round(clamp(area / 6500, 60, 320) * (0.4 + 0.6 * k))
      this.flakes = Array.from({ length: n }, () => this.newFlake(false))
    } else this.flakes = []

    if (kind === 'hail') {
      const n = Math.round(clamp(area / 20000, 24, 120) * (0.5 + 0.5 * k))
      this.pellets = Array.from({ length: n }, () => this.newPellet(false))
    } else this.pellets = []

    if (kind === 'sun') {
      this.motes = Array.from({ length: 46 }, () => ({
        x: Math.random() * W, y: Math.random() * H,
        vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.5) * 8 - 3,
        size: 0.8 + Math.random() * 1.8, phase: Math.random() * 6.28, alpha: 0.25 + Math.random() * 0.5,
      }))
    } else this.motes = []

    if (kind === 'stars') {
      this.stars = Array.from({ length: 150 }, () => ({
        x: Math.random() * W, y: Math.random() * H * 0.85,
        r: 0.5 + Math.random() * 1.2, phase: Math.random() * 6.28, speed: 0.6 + Math.random() * 2.2,
      }))
    } else this.stars = []

    const cloudAmount = kind === 'cloud' ? 0.5 + 0.5 * k : (this.spec.clouds ?? 0)
    if (kind === 'cloud' || kind === 'fog' || cloudAmount > 0) {
      const n = kind === 'fog' ? 7 : Math.round(6 + 5 * cloudAmount)
      this.blobs = Array.from({ length: n }, () => {
        const fog = kind === 'fog'
        return {
          x: Math.random() * (W + 600) - 300,
          y: fog ? H * (0.2 + Math.random() * 0.7) : H * (Math.random() * 0.6),
          rx: fog ? W * (0.4 + Math.random() * 0.3) : W * (0.22 + Math.random() * 0.2),
          ry: fog ? H * (0.07 + Math.random() * 0.09) : H * (0.09 + Math.random() * 0.08),
          speed: (fog ? 6 : 10) + Math.random() * 14,
          alpha: fog ? 0.14 + Math.random() * 0.1 : (0.16 + Math.random() * 0.16) * (0.55 + 0.45 * cloudAmount),
        }
      })
    } else this.blobs = []
  }

  private newDrop(initial: boolean): Drop {
    const layer = Math.random() // 0 远 → 1 近
    const speed = 520 + layer * 780 + Math.random() * 120
    return {
      x: Math.random() * (this.W + 240) - 120,
      y: initial ? Math.random() * this.H : -20 - Math.random() * 260,
      len: 10 + layer * 22 + Math.random() * 8,
      speed,
      alpha: 0.16 + layer * 0.42,
      lw: 0.8 + layer * 0.9,
      layer,
    }
  }

  private newFlake(initial: boolean): Flake {
    const r = 1.2 + Math.random() * 2.6
    return {
      x: Math.random() * (this.W + 120) - 60,
      y: initial ? Math.random() * this.H : -10 - Math.random() * 120,
      r,
      vy: 38 + r * 16 + Math.random() * 24,
      vx: (Math.random() - 0.5) * 12,
      phase: Math.random() * 6.28,
      sway: 14 + Math.random() * 26,
      alpha: 0.55 + Math.random() * 0.4,
    }
  }

  private newPellet(initial: boolean): Pellet {
    return {
      x: Math.random() * (this.W + 160) - 80,
      y: initial ? Math.random() * this.H * 0.7 : -10 - Math.random() * 300,
      vx: (Math.random() - 0.5) * 60,
      vy: 300 + Math.random() * 260,
      r: 2 + Math.random() * 2.4,
      bounces: 0,
    }
  }

  // ---- 积攒 ----

  /** 视口底部"表面"高度：积水 / 堆积 / 地面 */
  private surfaceY(x: number): number {
    if (this.mode === 'water') return this.H - this.water
    if (this.mode === 'pile') {
      const c = clamp(Math.floor(x / COL_W), 0, this.cols - 1)
      return this.H - this.heights[c]
    }
    return this.H
  }

  private addPile(x: number, amount: number): void {
    const c = Math.floor(x / COL_W)
    if (c < 0 || c >= this.cols) return
    const cap = this.H * (this.spec.kind === 'hail' ? HAIL_CAP : SNOW_CAP)
    const h = this.heights
    h[c] = Math.min(cap, h[c] + amount)
    // 向两侧摊开一点，形成自然的坡面
    if (c > 0) h[c - 1] = Math.min(cap, h[c - 1] + amount * 0.6)
    if (c < this.cols - 1) h[c + 1] = Math.min(cap, h[c + 1] + amount * 0.6)
  }

  /** 堆积物太陡时向两侧滑落，避免出现"柱子" */
  private relax(): void {
    const h = this.heights
    for (let i = 1; i < this.cols - 1; i++) {
      const avg = (h[i - 1] + h[i + 1]) / 2
      if (h[i] > avg + 5) {
        const move = (h[i] - avg - 5) * 0.3
        h[i] -= move
        h[i - 1] += move / 2
        h[i + 1] += move / 2
      }
    }
  }

  // ---- 更新 ----

  private update(dt: number): void {
    const { W, H } = this
    const kind = this.spec.kind
    const k = this.spec.intensity

    // 清除动画：积雪融化 / 积水排空
    if (this.clearing) {
      if (this.mode === 'water') {
        this.water -= Math.max(140, this.water * 3.2) * dt
        if (this.water <= 0) { this.water = 0; this.clearing = false }
      } else if (this.mode === 'pile') {
        let any = false
        for (let i = 0; i < this.cols; i++) {
          const v = this.heights[i] - Math.max(70, this.heights[i] * 3.6) * dt
          if (v > 0.3) { this.heights[i] = v; any = true } else this.heights[i] = 0
        }
        if (!any) { this.clearing = false; this.settled = [] }
      } else this.clearing = false
    }

    // 天空层
    for (const b of this.blobs) {
      b.x += b.speed * dt
      if (b.x - b.rx > W) b.x = -b.rx
    }
    for (const m of this.motes) {
      m.x += m.vx * dt
      m.y += m.vy * dt
      if (m.x < -10) m.x = W + 10
      if (m.x > W + 10) m.x = -10
      if (m.y < -10) m.y = H + 10
      if (m.y > H + 10) m.y = -10
    }

    // 雨
    if (this.drops.length) {
      const ang = clamp(this.wind / 45, -0.7, 0.7)
      const sin = Math.sin(ang), cos = Math.cos(ang)
      for (const d of this.drops) {
        d.y += d.speed * cos * dt
        d.x += d.speed * sin * dt
        const surface = this.surfaceY(d.x)
        if (d.y >= surface) {
          if (this.ripples.length < 36) this.ripples.push({ x: d.x, y: surface, age: 0, max: 8 + d.layer * 12 })
          if (this.splashes.length < 50 && Math.random() < 0.45) {
            for (let i = 0; i < 2; i++) {
              this.splashes.push({ x: d.x, y: surface, vx: (Math.random() - 0.5) * 90, vy: -60 - Math.random() * 80, life: 0.28 + Math.random() * 0.2 })
            }
          }
          Object.assign(d, this.newDrop(false))
        } else if (d.x < -140 || d.x > W + 140) {
          Object.assign(d, this.newDrop(false))
        }
      }
      // 积水随时间上涨
      if (this.accumulate && !this.clearing && this.mode === 'water') {
        this.water = Math.min(H * WATER_CAP, this.water + dt * 5.5 * k)
      }
    }

    // 雪
    for (const f of this.flakes) {
      f.phase += dt * 1.5
      f.y += f.vy * dt
      f.x += (f.vx + Math.sin(f.phase) * f.sway + this.wind * 0.6) * dt
      const surface = this.surfaceY(f.x) - f.r
      if (f.y >= surface) {
        if (this.accumulate && !this.clearing && this.mode === 'pile') this.addPile(f.x, f.r * 1.7)
        Object.assign(f, this.newFlake(false))
      } else if (f.x < -80 || f.x > W + 80) {
        Object.assign(f, this.newFlake(false))
      }
    }

    // 冰雹：落地弹两下再落定
    for (const p of this.pellets) {
      p.vy += 950 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      const surface = this.surfaceY(p.x) - p.r
      if (p.y >= surface && p.vy > 0) {
        p.y = surface
        if (p.bounces < 2) {
          p.vy = -p.vy * (0.26 + Math.random() * 0.14)
          p.vx = (Math.random() - 0.5) * 130 + this.wind * 0.8
          p.bounces++
        } else {
          if (this.accumulate && !this.clearing && this.mode === 'pile') {
            this.addPile(p.x, p.r * 2.2)
            if (this.settled.length < 500) this.settled.push({ x: p.x, y: this.surfaceY(p.x), r: p.r })
          }
          Object.assign(p, this.newPellet(false))
        }
      } else if (p.x < -100 || p.x > W + 100) {
        Object.assign(p, this.newPellet(false))
      }
    }

    if (this.mode === 'pile' && this.frame % 6 === 0) this.relax()

    // 涟漪 / 水花
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]
      r.age += dt
      if (r.age > 0.6) this.ripples.splice(i, 1)
    }
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const s = this.splashes[i]
      s.life -= dt
      s.vy += 420 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      if (s.life <= 0) this.splashes.splice(i, 1)
    }

    // 闪电
    if (kind === 'storm') {
      this.nextBolt -= dt
      if (this.nextBolt <= 0) {
        this.nextBolt = 3 + Math.random() * 6
        this.flash = 1
        this.bolt = this.makeBolt()
      }
    }
    this.flash = Math.max(0, this.flash - dt * 3.2)
    if (this.bolt) {
      this.bolt.life -= dt
      if (this.bolt.life <= 0) this.bolt = null
    }
  }

  private makeBolt(): { pts: [number, number][]; life: number } {
    const pts: [number, number][] = []
    let x = Math.random() * this.W
    let y = -10
    const end = this.H * (0.45 + Math.random() * 0.35)
    while (y < end) {
      pts.push([x, y])
      y += 18 + Math.random() * 34
      x += (Math.random() - 0.5) * 70
    }
    return { pts, life: 0.2 }
  }

  // ---- 绘制 ----

  private draw(): void {
    const { ctx, W, H } = this
    ctx.clearRect(0, 0, W, H)
    const kind = this.spec.kind

    if (kind === 'sun') this.drawSun()
    else if (kind === 'stars') this.drawStars()
    if (this.blobs.length) this.drawBlobs(kind)
    if (this.mode === 'water') this.drawWater()
    if (this.mode === 'pile') this.drawPile()

    if (this.drops.length) this.drawRain()
    if (this.flakes.length) this.drawSnow()
    if (this.pellets.length) this.drawHail()
    this.drawRipples()

    if (this.flash > 0 || this.bolt) this.drawLightning()
  }

  /** 晴天：左上角射下的阳光光柱 + 光晕 + 光里漂浮的微尘 */
  private drawSun(): void {
    const { ctx, W, H } = this
    const k = this.spec.intensity
    const sx = W * 0.02, sy = -H * 0.12
    const len = Math.hypot(W, H) * 1.25
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.max(W, H) * 0.8)
    glow.addColorStop(0, `rgba(255,238,200,${0.5 * k})`)
    glow.addColorStop(0.35, `rgba(255,230,180,${0.15 * k})`)
    glow.addColorStop(1, 'rgba(255,230,180,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, W, H)
    const beams = 6
    for (let i = 0; i < beams; i++) {
      const a = 0.16 + i * 0.17 + Math.sin(this.t * 0.12 + i * 1.9) * 0.025
      const w = 0.034 + 0.02 * Math.sin(i * 2.1) + 0.012 * Math.sin(this.t * 0.3 + i)
      const al = (0.13 + 0.05 * Math.sin(this.t * 0.4 + i * 2.3)) * k
      // 每道光画三层由宽到窄的三角形，边缘自然羽化（比硬边真实）
      for (let layer = 0; layer < 3; layer++) {
        const wl = w * (1.9 - layer * 0.45)
        const g = ctx.createLinearGradient(sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len)
        g.addColorStop(0, `rgba(255,244,214,${al * (0.4 + layer * 0.3)})`)
        g.addColorStop(0.55, `rgba(255,238,196,${al * (0.4 + layer * 0.3) * 0.4})`)
        g.addColorStop(1, 'rgba(255,238,196,0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        ctx.lineTo(sx + Math.cos(a - wl) * len, sy + Math.sin(a - wl) * len)
        ctx.lineTo(sx + Math.cos(a + wl) * len, sy + Math.sin(a + wl) * len)
        ctx.closePath()
        ctx.fill()
      }
    }
    for (const m of this.motes) {
      const tw = 0.5 + 0.5 * Math.sin(this.t * 1.3 + m.phase)
      ctx.fillStyle = `rgba(255,246,220,${m.alpha * tw * k})`
      ctx.beginPath()
      ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  /** 晴夜：闪烁的星空 + 月晕 */
  private drawStars(): void {
    const { ctx, W, H } = this
    const k = this.spec.intensity
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const mx = W * 0.84, my = H * 0.14
    const moon = ctx.createRadialGradient(mx, my, 0, mx, my, Math.min(W, H) * 0.28)
    moon.addColorStop(0, `rgba(220,232,255,${0.34 * k})`)
    moon.addColorStop(0.25, `rgba(190,210,255,${0.1 * k})`)
    moon.addColorStop(1, 'rgba(190,210,255,0)')
    ctx.fillStyle = moon
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = `rgba(245,248,255,${0.9 * k})`
    ctx.beginPath()
    ctx.arc(mx, my, Math.min(W, H) * 0.022, 0, Math.PI * 2)
    ctx.fill()
    for (const s of this.stars) {
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.t * s.speed + s.phase))
      ctx.fillStyle = `rgba(235,242,255,${tw * k})`
      ctx.beginPath()
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  /** 云 / 雾：缓慢漂移的柔边团块（阴天再压一层灰） */
  private drawBlobs(kind: FxKind): void {
    const { ctx, W, H } = this
    for (const b of this.blobs) {
      ctx.save()
      ctx.translate(b.x, b.y)
      ctx.scale(1, b.ry / b.rx)
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, b.rx)
      const c = kind === 'fog' ? '235,240,246' : '255,255,255'
      g.addColorStop(0, `rgba(${c},${b.alpha})`)
      g.addColorStop(0.6, `rgba(${c},${b.alpha * 0.45})`)
      g.addColorStop(1, `rgba(${c},0)`)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(0, 0, b.rx, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
    if (kind === 'cloud') {
      const g = ctx.createLinearGradient(0, 0, 0, H * 0.6)
      g.addColorStop(0, `rgba(70,80,96,${0.2 * this.spec.intensity})`)
      g.addColorStop(1, 'rgba(70,80,96,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H * 0.6)
    }
  }

  /** 积水：半透明水体 + 波动水面 + 高光 */
  private drawWater(): void {
    const { ctx, W, H } = this
    if (this.water < 0.5) return
    const top = H - this.water
    const amp = Math.min(3.2, this.water * 0.16)
    const wave = (x: number) => top + Math.sin(x * 0.021 + this.t * 2.2) * amp + Math.sin(x * 0.052 - this.t * 3.1) * amp * 0.4
    ctx.beginPath()
    ctx.moveTo(0, H)
    for (let x = 0; x <= W; x += 10) ctx.lineTo(x, wave(x))
    ctx.lineTo(W, H)
    ctx.closePath()
    const g = ctx.createLinearGradient(0, top, 0, H)
    g.addColorStop(0, 'rgba(150,196,236,0.4)')
    g.addColorStop(1, 'rgba(58,108,170,0.62)')
    ctx.fillStyle = g
    ctx.fill()
    ctx.strokeStyle = 'rgba(236,246,255,0.6)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    for (let x = 0; x <= W; x += 10) {
      if (x === 0) ctx.moveTo(x, wave(x))
      else ctx.lineTo(x, wave(x))
    }
    ctx.stroke()
  }

  /** 积雪 / 冰粒堆：沿高度图堆出的坡面 */
  private drawPile(): void {
    const { ctx, W, H } = this
    const h = this.heights
    let max = 0
    for (let i = 0; i < this.cols; i++) if (h[i] > max) max = h[i]
    if (max < 0.5) return
    const hail = this.spec.kind === 'hail'
    ctx.beginPath()
    ctx.moveTo(0, H)
    for (let i = 0; i < this.cols; i++) ctx.lineTo(i * COL_W, H - h[i])
    ctx.lineTo(W, H)
    ctx.closePath()
    const g = ctx.createLinearGradient(0, H - max, 0, H)
    if (hail) {
      g.addColorStop(0, 'rgba(232,242,252,0.94)')
      g.addColorStop(1, 'rgba(168,194,220,0.9)')
    } else {
      g.addColorStop(0, 'rgba(255,255,255,0.97)')
      g.addColorStop(1, 'rgba(212,226,244,0.92)')
    }
    ctx.fillStyle = g
    ctx.fill()
    // 顶边柔光
    ctx.strokeStyle = hail ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.95)'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    for (let i = 0; i < this.cols; i++) {
      const x = i * COL_W, y = H - h[i]
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
    // 冰雹：把落定的冰粒画出来，堆面才像一颗颗冰粒
    if (hail) {
      for (const s of this.settled) {
        const y = H - (this.heights[clamp(Math.floor(s.x / COL_W), 0, this.cols - 1)] || 0)
        ctx.fillStyle = 'rgba(244,250,255,0.9)'
        ctx.beginPath()
        ctx.arc(s.x, y - s.r * 0.3, s.r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  private drawRain(): void {
    const { ctx } = this
    const ang = clamp(this.wind / 45, -0.7, 0.7)
    const sin = Math.sin(ang), cos = Math.cos(ang)
    ctx.lineCap = 'round'
    // 按远近分 3 批画，每批一次 stroke
    for (let band = 0; band < 3; band++) {
      const lo = band / 3, hi = (band + 1) / 3
      ctx.strokeStyle = `rgba(206,228,255,${0.2 + band * 0.2})`
      ctx.lineWidth = 0.9 + band * 0.5
      ctx.beginPath()
      for (const d of this.drops) {
        if (d.layer < lo || d.layer >= hi) continue
        ctx.moveTo(d.x, d.y)
        ctx.lineTo(d.x - sin * d.len, d.y - cos * d.len)
      }
      ctx.stroke()
    }
  }

  private drawSnow(): void {
    const { ctx, sprite } = this
    for (const f of this.flakes) {
      ctx.globalAlpha = f.alpha
      const s = f.r * 2.4
      ctx.drawImage(sprite, f.x - s, f.y - s, s * 2, s * 2)
    }
    ctx.globalAlpha = 1
  }

  private drawHail(): void {
    const { ctx } = this
    for (const p of this.pellets) {
      ctx.fillStyle = 'rgba(236,246,255,0.92)'
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(255,255,255,0.95)'
      ctx.beginPath()
      ctx.arc(p.x - p.r * 0.3, p.y - p.r * 0.35, p.r * 0.32, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  private drawRipples(): void {
    const { ctx } = this
    for (const r of this.ripples) {
      const k = r.age / 0.6
      ctx.strokeStyle = `rgba(232,244,255,${0.5 * (1 - k)})`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.ellipse(r.x, r.y, r.max * k, r.max * k * 0.3, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.fillStyle = 'rgba(226,240,255,0.75)'
    for (const s of this.splashes) {
      ctx.beginPath()
      ctx.arc(s.x, s.y, 1.1, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  private drawLightning(): void {
    const { ctx, W, H } = this
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(235,242,255,${this.flash * 0.26})`
      ctx.fillRect(0, 0, W, H)
    }
    if (this.bolt) {
      ctx.save()
      ctx.strokeStyle = `rgba(255,255,255,${Math.min(1, this.bolt.life / 0.2)})`
      ctx.lineWidth = 2.2
      ctx.shadowColor = 'rgba(200,220,255,0.9)'
      ctx.shadowBlur = 16
      ctx.beginPath()
      this.bolt.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
      ctx.stroke()
      ctx.restore()
    }
  }
}

/** 雪花柔光精灵：画一次，drawImage 缩放使用 */
function makeFlakeSprite(): HTMLCanvasElement {
  const size = 32
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.45, 'rgba(255,255,255,0.75)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  return c
}
