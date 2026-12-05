// 程序化 3D 鱼：参数化身体放样 + 鳍膜 + 鳞片法线 + 顶点着色器摆动
// 局部坐标：+X 为前进方向，Y 向上，Z 为体宽
import * as THREE from 'three'
import { clamp, mulberry32, type FishSpecies } from './types'

// ---------- 通用工具 ----------

/** 一维 Catmull-Rom 采样：keys 为 [x, y] 升序数组 */
function sampleKeys(keys: [number, number][], s: number): number {
  const n = keys.length
  if (s <= keys[0][0]) return keys[0][1]
  if (s >= keys[n - 1][0]) return keys[n - 1][1]
  let i = 0
  while (i < n - 2 && s > keys[i + 1][0]) i++
  const p0 = keys[Math.max(0, i - 1)], p1 = keys[i], p2 = keys[i + 1], p3 = keys[Math.min(n - 1, i + 2)]
  const t = (s - p1[0]) / (p2[0] - p1[0] || 1)
  const t2 = t * t, t3 = t2 * t
  return 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
}

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')!
  return [c, ctx]
}

// ---------- 程序化纹理 ----------

/** 高度图 → 法线贴图（Sobel） */
export function heightToNormal(height: HTMLCanvasElement, strength = 1.6): THREE.CanvasTexture {
  const w = height.width, h = height.height
  const src = height.getContext('2d')!.getImageData(0, 0, w, h).data
  const [cv, ctx] = makeCanvas(w, h)
  const out = ctx.createImageData(w, h)
  const at = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) / 255 * strength
      const dy = (at(x, y + 1) - at(x, y - 1)) / 255 * strength
      const nx = -dx, ny = -dy, nz = 1
      const len = Math.hypot(nx, ny, nz) || 1
      const o = (y * w + x) * 4
      out.data[o] = (nx / len * 0.5 + 0.5) * 255
      out.data[o + 1] = (ny / len * 0.5 + 0.5) * 255
      out.data[o + 2] = (nz / len * 0.5 + 0.5) * 255
      out.data[o + 3] = 255
    }
  }
  ctx.putImageData(out, 0, 0)
  const tex = new THREE.CanvasTexture(cv)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

/** 鳞片高度图（叠瓦状半圆，行错位） */
function scaleHeightCanvas(size = 256, rows = 10): HTMLCanvasElement {
  const [cv, ctx] = makeCanvas(size, size)
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, size, size)
  const tw = size / rows, th = size / rows
  for (let r = -1; r <= rows; r++) {
    const off = (r % 2 === 0) ? 0 : tw * 0.5
    for (let c = -1; c <= rows; c++) {
      const x = c * tw + off, y = r * th
      const g = ctx.createRadialGradient(x, y - th * 0.35, 1, x, y, th * 0.95)
      g.addColorStop(0, 'rgba(235,235,235,1)')
      g.addColorStop(0.55, 'rgba(150,150,150,1)')
      g.addColorStop(1, 'rgba(70,70,70,1)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, th * 0.78, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  return cv
}

/** 鳞片法线：所有鱼共用一份（模块级单例，避免每条鱼重算一次 Sobel） */
let scaleNormalTex: THREE.CanvasTexture | null = null
function scaleNormal(): THREE.CanvasTexture {
  if (!scaleNormalTex) {
    scaleNormalTex = heightToNormal(scaleHeightCanvas(256, 11), 1.4)
    scaleNormalTex.repeat.set(3, 2)
  }
  return scaleNormalTex
}

/** 身体颜色贴图：u=体长方向(0尾→1头)，v=环向(0.25背 / 0.75腹) */
function bodyColorTexture(col: { top: string; mid: string; belly: string }, pattern: string, seed: number, vein?: string): THREE.CanvasTexture {
  const w = 256, h = 256
  const [cv, ctx] = makeCanvas(w, h)
  // 环向渐变（无缝：0 与 1 对齐，0.25=背暗 / 0.75=腹亮）
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0.0, col.mid)
  g.addColorStop(0.25, col.top)
  g.addColorStop(0.5, col.mid)
  g.addColorStop(0.75, col.belly)
  g.addColorStop(1.0, col.mid)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  // 多倍频斑驳：三档尺度叠加，消除"平涂/塑料"感
  const rnd = mulberry32(seed)
  const mottle = (n: number, rMin: number, rMax: number, alpha: number) => {
    ctx.globalAlpha = alpha
    for (let i = 0; i < n; i++) {
      const x = rnd() * w, y = rnd() * h, r = rMin + rnd() * (rMax - rMin)
      const mg = ctx.createRadialGradient(x, y, 0, x, y, r)
      mg.addColorStop(0, rnd() < 0.5 ? '#ffffff' : '#000000')
      mg.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = mg
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
    }
    ctx.globalAlpha = 1
  }
  mottle(60, 8, 30, 0.05)
  mottle(160, 2, 8, 0.05)
  mottle(420, 0.5, 1.8, 0.28)
  // 体侧中段极淡的冷色虹彩带，压一压纯橙的塑料感
  const ir = ctx.createLinearGradient(w * 0.28, 0, w * 0.62, 0)
  ir.addColorStop(0, 'rgba(120,225,205,0)')
  ir.addColorStop(0.5, 'rgba(130,235,215,0.10)')
  ir.addColorStop(1, 'rgba(120,225,205,0)')
  ctx.fillStyle = ir
  ctx.fillRect(0, h * 0.08, w, h * 0.36)
  // 鳞片：错位叠瓦状暗弧 + 亮边（越靠头越淡，头部无鳞）
  const sCols = 14, sRows = 12
  const sw = w / sCols, sh = h / sRows
  ctx.lineWidth = 1.2
  for (let r = 0; r < sRows; r++) {
    const off = (r % 2) * sw * 0.5
    for (let c = 0; c < sCols; c++) {
      const x = c * sw + off + sw * 0.5, y = (r + 0.5) * sh
      if (x > w * 0.76 || x < w * 0.03) continue
      const fade = 0.3 + 0.7 * Math.min(1, (w * 0.76 - x) / (w * 0.28))
      ctx.globalAlpha = 0.34 * fade
      ctx.strokeStyle = '#000000'
      ctx.beginPath(); ctx.arc(x, y, sh * 0.62, 0.6 * Math.PI, 1.4 * Math.PI); ctx.stroke()
      ctx.globalAlpha = 0.2 * fade
      ctx.strokeStyle = '#ffffff'
      ctx.beginPath(); ctx.arc(x - 1.2, y, sh * 0.6, 0.65 * Math.PI, 1.35 * Math.PI); ctx.stroke()
    }
  }
  // 侧线：体侧中上部一道细线
  ctx.globalAlpha = 0.16
  ctx.strokeStyle = '#000000'
  ctx.lineWidth = 1.5
  ctx.beginPath(); ctx.moveTo(w * 0.1, h * 0.42); ctx.lineTo(w * 0.76, h * 0.44); ctx.stroke()
  // 鳃盖：头部后方一道弧形暗线 + 亮边
  ctx.globalAlpha = 0.32
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.arc(w * 0.83, h * 0.5, h * 0.28, 0.62 * Math.PI, 1.38 * Math.PI); ctx.stroke()
  ctx.globalAlpha = 0.2
  ctx.strokeStyle = '#ffffff'
  ctx.beginPath(); ctx.arc(w * 0.845, h * 0.5, h * 0.28, 0.66 * Math.PI, 1.34 * Math.PI); ctx.stroke()
  // 嘴：吻端一道短暗缝
  ctx.globalAlpha = 0.5
  ctx.strokeStyle = '#000000'
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(w * 0.995, h * 0.52); ctx.lineTo(w * 0.95, h * 0.56); ctx.stroke()
  ctx.globalAlpha = 1
  // 花纹
  if (pattern === 'patches') {
    ctx.globalAlpha = 0.85
    for (let i = 0; i < 5; i++) {
      const px = 30 + rnd() * (w - 60), py = h * 0.18 + rnd() * h * 0.64
      const pr = 14 + rnd() * 30
      ctx.fillStyle = vein || '#e8482f'
      ctx.beginPath()
      ctx.ellipse(px, py, pr * (1 + rnd() * 0.5), pr, rnd() * 1.2, 0, Math.PI * 2)
      ctx.fill()
    }
  } else if (pattern === 'clown') {
    ctx.globalAlpha = 0.95
    ctx.fillStyle = '#ffffff'
    for (let i = 0; i < 3; i++) {
      const cx = 46 + i * 78
      ctx.fillRect(cx - 13, 0, 26, h)
    }
  } else if (pattern === 'vstripe') {
    ctx.globalAlpha = 0.75
    ctx.fillStyle = vein || '#2a3238'
    for (let i = 0; i < 4; i++) {
      const cx = 52 + i * 56
      ctx.fillRect(cx - 6, 0, 12, h)
    }
  } else if (pattern === 'hstripe') {
    ctx.globalAlpha = 0.8
    ctx.fillStyle = vein || '#3a6ea8'
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(0, h * 0.2 + i * h * 0.13, w, 7)
    }
  } else if (pattern === 'neon') {
    ctx.globalAlpha = 0.95
    ctx.fillStyle = vein || '#3ee6ff'
    ctx.fillRect(0, h * 0.2, w, h * 0.06)
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  return tex
}

/** 鳍膜贴图：uv.x=离根部距离(0根→1缘)，uv.y=角度。径向鳍条脉络 + 边缘透明 */
function finTexture(base: string, veinColor: string, seed: number): THREE.CanvasTexture {
  const w = 256, h = 256
  const [cv, ctx] = makeCanvas(w, h)
  // 基底不透明，边缘淡出用 alpha 蒙版在后面统一处理
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  // 鳍条脉络
  const rnd = mulberry32(seed)
  const n = 11
  for (let i = 0; i < n; i++) {
    const y = (i + 0.5) / n * h
    ctx.strokeStyle = veinColor
    ctx.globalAlpha = 0.22 + rnd() * 0.14
    ctx.lineWidth = 1.1
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.quadraticCurveTo(w * 0.5, y + (rnd() - 0.5) * 10, w, y + (rnd() - 0.5) * 20)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  // 根→缘 alpha 淡出：destination-in 只削透明度、不改颜色
  ctx.globalCompositeOperation = 'destination-in'
  const ag = ctx.createLinearGradient(0, 0, w, 0)
  ag.addColorStop(0, 'rgba(0,0,0,1)')
  ag.addColorStop(0.3, 'rgba(0,0,0,1)')
  ag.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = ag
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'source-over'
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

// ---------- 物种 3D 参数 ----------

export type TailKind = 'veil' | 'fan' | 'fork' | 'triangle'

export interface Species3D {
  size: number
  top: [number, number][]
  bot: [number, number][]
  wid: [number, number][]
  tail: TailKind
  tailScale: number
  dorsal: number
  pattern: string
  vein?: string
  colors: { top: string; mid: string; belly: string; fin: string; finVein: string; iris: string }
  /** 巡游速度（px/s，引擎里按缸宽归一化） */
  speed: [number, number]
  /** 小型鱼成群游动 */
  school?: boolean
  /** 体型瘦身系数：轮廓表偏圆时用它压扁体高 / 体宽，让鱼更像真鱼 */
  sy?: number
  sz?: number
}

export const SPECIES3D: Record<FishSpecies, Species3D> = {
  // 金鱼：蛋形圆腹、深橙背浅黄腹、飘逸蝶尾
  goldfish: {
    size: 1.0,
    top: [[0, 0.02], [0.08, 0.08], [0.18, 0.15], [0.32, 0.23], [0.45, 0.29], [0.58, 0.28], [0.7, 0.24], [0.82, 0.18], [0.9, 0.12], [1, 0.05]],
    bot: [[0, 0.02], [0.08, 0.11], [0.18, 0.22], [0.32, 0.33], [0.45, 0.41], [0.58, 0.39], [0.7, 0.33], [0.82, 0.23], [0.9, 0.12], [1, 0.05]],
    wid: [[0, 0.02], [0.1, 0.10], [0.3, 0.21], [0.5, 0.25], [0.7, 0.21], [0.9, 0.10], [1, 0.05]],
    tail: 'veil', tailScale: 0.9, dorsal: 0.30,
    pattern: 'plain',
    colors: { top: '#f2791f', mid: '#ff9a3c', belly: '#ffe6b0', fin: '#ffb45e', finVein: '#e06a20', iris: '#2a1a10' },
    speed: [10, 20], sy: 0.85, sz: 0.82,
  },
  koi: {
    size: 1.15,
    top: [[0, 0.02], [0.1, 0.10], [0.25, 0.18], [0.45, 0.24], [0.6, 0.24], [0.78, 0.18], [0.92, 0.09], [1, 0.02]],
    bot: [[0, 0.02], [0.1, 0.11], [0.25, 0.20], [0.45, 0.27], [0.6, 0.27], [0.78, 0.20], [0.92, 0.10], [1, 0.02]],
    wid: [[0, 0.02], [0.12, 0.13], [0.4, 0.20], [0.7, 0.18], [0.92, 0.08], [1, 0.02]],
    tail: 'fan', tailScale: 0.95, dorsal: 0.2,
    pattern: 'patches', vein: '#e8482f',
    colors: { top: '#efe9dc', mid: '#fbf7ee', belly: '#ffffff', fin: '#f4ded0', finVein: '#d8a878', iris: '#2a1a10' },
    speed: [16, 28], sy: 0.62, sz: 0.6,
  },
  guppy: {
    size: 0.6,
    top: [[0, 0.02], [0.12, 0.12], [0.35, 0.22], [0.6, 0.22], [0.85, 0.12], [1, 0.02]],
    bot: [[0, 0.02], [0.12, 0.13], [0.35, 0.24], [0.6, 0.24], [0.85, 0.13], [1, 0.02]],
    wid: [[0, 0.02], [0.15, 0.12], [0.5, 0.18], [0.85, 0.10], [1, 0.02]],
    tail: 'fan', tailScale: 0.85, dorsal: 0.28,
    pattern: 'hstripe', vein: '#8f5cff',
    colors: { top: '#8fa4c4', mid: '#cfd8e6', belly: '#eef2f7', fin: '#ff6fa5', finVein: '#8f5cff', iris: '#2a1a10' },
    speed: [26, 46], school: true, sy: 0.72, sz: 0.68,
  },
  angelfish: {
    size: 0.9,
    top: [[0, 0.03], [0.12, 0.20], [0.3, 0.34], [0.5, 0.36], [0.68, 0.30], [0.82, 0.20], [0.93, 0.09], [1, 0.03]],
    bot: [[0, 0.03], [0.12, 0.24], [0.3, 0.40], [0.5, 0.44], [0.68, 0.38], [0.82, 0.24], [0.93, 0.10], [1, 0.03]],
    wid: [[0, 0.02], [0.15, 0.08], [0.5, 0.12], [0.85, 0.06], [1, 0.02]],
    tail: 'triangle', tailScale: 0.9, dorsal: 1.15,
    pattern: 'vstripe', vein: '#2a3238',
    colors: { top: '#d7e0e8', mid: '#eef3f6', belly: '#fbfdfe', fin: '#dbe4ea', finVein: '#8a97a3', iris: '#2a1a10' },
    speed: [9, 16], sy: 0.9, sz: 0.9,
  },
  zebrafish: {
    size: 0.5,
    top: [[0, 0.02], [0.15, 0.10], [0.4, 0.16], [0.65, 0.15], [0.88, 0.09], [1, 0.02]],
    bot: [[0, 0.02], [0.15, 0.11], [0.4, 0.17], [0.65, 0.16], [0.88, 0.10], [1, 0.02]],
    wid: [[0, 0.02], [0.2, 0.10], [0.5, 0.13], [0.88, 0.07], [1, 0.02]],
    tail: 'fork', tailScale: 0.9, dorsal: 0.18,
    pattern: 'hstripe', vein: '#3a6ea8',
    colors: { top: '#b8c8d8', mid: '#dfe9f2', belly: '#f2f7fb', fin: '#cfdbe6', finVein: '#7f9ab5', iris: '#2a1a10' },
    speed: [32, 52], school: true, sy: 0.72, sz: 0.7,
  },
  betta: {
    size: 0.75,
    top: [[0, 0.02], [0.12, 0.14], [0.35, 0.24], [0.55, 0.24], [0.78, 0.17], [0.92, 0.08], [1, 0.02]],
    bot: [[0, 0.02], [0.12, 0.16], [0.35, 0.28], [0.55, 0.28], [0.78, 0.19], [0.92, 0.09], [1, 0.02]],
    wid: [[0, 0.02], [0.15, 0.10], [0.5, 0.16], [0.85, 0.09], [1, 0.02]],
    tail: 'veil', tailScale: 1.0, dorsal: 0.5,
    pattern: 'plain',
    colors: { top: '#a8243c', mid: '#c2334d', belly: '#d95f70', fin: '#d94f66', finVein: '#8c1f33', iris: '#2a1a10' },
    speed: [7, 13], sy: 0.7, sz: 0.7,
  },
  clownfish: {
    size: 0.65,
    top: [[0, 0.02], [0.12, 0.14], [0.4, 0.22], [0.62, 0.22], [0.85, 0.12], [1, 0.02]],
    bot: [[0, 0.02], [0.12, 0.15], [0.4, 0.24], [0.62, 0.24], [0.85, 0.13], [1, 0.02]],
    wid: [[0, 0.02], [0.15, 0.12], [0.5, 0.18], [0.85, 0.10], [1, 0.02]],
    tail: 'fan', tailScale: 0.85, dorsal: 0.26,
    pattern: 'clown',
    colors: { top: '#ee7222', mid: '#ff8c33', belly: '#ffa356', fin: '#f28040', finVein: '#c05515', iris: '#2a1a10' },
    speed: [14, 26], sy: 0.76, sz: 0.7,
  },
  neon: {
    size: 0.45,
    top: [[0, 0.02], [0.15, 0.09], [0.4, 0.15], [0.65, 0.14], [0.88, 0.08], [1, 0.02]],
    bot: [[0, 0.02], [0.15, 0.10], [0.4, 0.16], [0.65, 0.15], [0.88, 0.09], [1, 0.02]],
    wid: [[0, 0.02], [0.2, 0.09], [0.5, 0.12], [0.88, 0.06], [1, 0.02]],
    tail: 'fork', tailScale: 0.8, dorsal: 0.16,
    pattern: 'neon', vein: '#3ee6ff',
    colors: { top: '#a8c4d4', mid: '#d8e8f0', belly: '#f0f7fb', fin: '#c8d8e2', finVein: '#6f97b0', iris: '#2a1a10' },
    speed: [28, 46], school: true, sy: 0.7, sz: 0.68,
  },
}

// ---------- 波形着色器注入 ----------

interface WaveOpts {
  amp: number   // 位移幅度
  freq: number  // 时间频率
  k: number     // 沿轴波长
  axis: 'x' | 'y' | 'z'
  driveU: number // 1=幅度随 uv.x 增长；-1=随 1-uv.x（尾强）；0=恒定 ampBase
  ampBase: number
}

/** 给材质注入顶点摆动；uTime 每个引擎独立，多缸同屏互不抢相位 */
function makeWaveMaterial(base: THREE.Material, opts: WaveOpts, phase: number, uTime: { value: number }): THREE.Material {
  const mat = base as THREE.Material & { userData: any }
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime
    shader.uniforms.uWave = { value: new THREE.Vector4(opts.amp, opts.freq, opts.k, phase) }
    shader.uniforms.uWaveCfg = { value: new THREE.Vector2(opts.ampBase, opts.driveU) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        uniform vec4 uWave;
        uniform vec2 uWaveCfg;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float travel = uWave.z * transformed.x;
          float ph = uTime * uWave.y + travel + uWave.w;
          // 三频叠加的非周期摆动，避免完美正弦的机械感
          float w = sin(ph) * 0.6 + sin(ph * 1.8 + 1.3) * 0.3 + sin(ph * 0.53 + 2.7) * 0.15;
          float grow = uv.x;
          if (uWaveCfg.y < -0.5) grow = 1.0 - uv.x;
          else if (uWaveCfg.y < 0.5) grow = 1.0;
          grow = max(grow, uWaveCfg.x);
          transformed.${opts.axis} += w * uWave.x * grow;
        }`)
    mat.userData.shader = shader
  }
  // 注入的 GLSL 随 axis 不同，缓存键必须区分，否则会复用错轴向的 program
  mat.customProgramCacheKey = () => `wave-${opts.axis}`
  return mat
}

// ---------- 几何构建 ----------

/** 参数化身体：沿脊柱放样椭圆截面 */
function buildBodyGeometry(sp: Species3D, len: number): THREE.BufferGeometry {
  const NA = 56, NR = 28
  const sy = sp.sy ?? 1, sz = sp.sz ?? 1
  const pos: number[] = []
  const uv: number[] = []
  const index: number[] = []
  for (let i = 0; i <= NA; i++) {
    const s = i / NA
    const x = -len * 0.5 + len * s
    const hTop = sampleKeys(sp.top, s) * len * sy
    const hBot = sampleKeys(sp.bot, s) * len * sy
    const hw = sampleKeys(sp.wid, s) * len * sz
    for (let j = 0; j <= NR; j++) {
      const a = (j / NR) * Math.PI * 2
      const sa = Math.sin(a)
      const r = sa >= 0 ? hTop : hBot
      pos.push(x, sa * r, Math.cos(a) * hw)
      uv.push(s, j / NR)
    }
  }
  for (let i = 0; i < NA; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * (NR + 1) + j
      const b = a + NR + 1
      index.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(index)
  geo.computeVertexNormals()
  return geo
}

/** 鳍几何：从 2D 轮廓生成，UV.x 为离根距离、UV.y 为角度 */
function buildFinGeometry(points: [number, number][], root: [number, number]): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(p => new THREE.Vector2(p[0], p[1])))
  const geo = new THREE.ShapeGeometry(shape, 6)
  const p = geo.attributes.position
  const uv: number[] = []
  let maxD = 0.0001
  for (let i = 0; i < p.count; i++) {
    const dx = p.getX(i) - root[0], dy = p.getY(i) - root[1]
    maxD = Math.max(maxD, Math.hypot(dx, dy))
  }
  for (let i = 0; i < p.count; i++) {
    const dx = p.getX(i) - root[0], dy = p.getY(i) - root[1]
    const d = Math.hypot(dx, dy)
    const ang = Math.atan2(dy, dx) / (Math.PI * 2) + 0.5
    uv.push(clamp(d / maxD, 0, 1), ang)
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return geo
}

/** 尾部轮廓（以尾柄为原点，向后延伸） */
function tailPoints(kind: TailKind, len: number, scale: number): { pts: [number, number][]; root: [number, number] } {
  const L = len * scale
  const root: [number, number] = [0, 0]
  if (kind === 'veil') {
    // 蝶尾/纱尾：双叶飘逸
    const pts: [number, number][] = [
      [0, 0.03 * L], [-0.35 * L, 0.22 * L], [-0.82 * L, 0.42 * L], [-1.15 * L, 0.30 * L],
      [-0.9 * L, 0.10 * L], [-0.78 * L, 0.02 * L], [-1.02 * L, -0.16 * L], [-0.9 * L, -0.36 * L],
      [-0.5 * L, -0.26 * L], [-0.2 * L, -0.08 * L], [0, -0.03 * L],
    ]
    return { pts, root }
  }
  if (kind === 'fan') {
    const pts: [number, number][] = [
      [0, 0.05 * L], [-0.4 * L, 0.34 * L], [-0.72 * L, 0.30 * L], [-0.5 * L, 0.02 * L],
      [-0.72 * L, -0.30 * L], [-0.4 * L, -0.34 * L], [0, -0.05 * L],
    ]
    return { pts, root }
  }
  if (kind === 'fork') {
    const pts: [number, number][] = [
      [0, 0.03 * L], [-0.55 * L, 0.26 * L], [-0.75 * L, 0.22 * L], [-0.4 * L, 0.02 * L],
      [-0.75 * L, -0.22 * L], [-0.55 * L, -0.26 * L], [0, -0.03 * L],
    ]
    return { pts, root }
  }
  // triangle（神仙鱼）
  const pts: [number, number][] = [
    [0, 0.16 * L], [-0.85 * L, 0.06 * L], [-1.0 * L, 0], [-0.85 * L, -0.06 * L], [0, -0.16 * L],
  ]
  return { pts, root }
}

// ---------- 鱼对象 ----------

export interface FishRig {
  group: THREE.Group
  len: number
  tailBase: THREE.Group
  /** 身体材质（引擎按游速调节摆动幅度）与基准幅度 */
  bodyMat: THREE.Material
  bodyAmp: number
}

/** 生成一条鱼（身体 + 眼 + 背鳍/臀鳍/胸鳍/腹鳍/尾鳍）。len 为体长（世界单位） */
export function buildFish(species: FishSpecies, len: number, seed: number, uTime: { value: number }): FishRig {
  const sp = SPECIES3D[species] ?? SPECIES3D.goldfish
  const group = new THREE.Group()
  // 轮廓采样（已含瘦身系数），眼睛与各鳍都跟着体型走
  const sy = sp.sy ?? 1, sz = sp.sz ?? 1
  const topAt = (s: number) => sampleKeys(sp.top, s) * len * sy
  const botAt = (s: number) => sampleKeys(sp.bot, s) * len * sy
  const widAt = (s: number) => sampleKeys(sp.wid, s) * len * sz

  // 身体
  const bodyGeo = buildBodyGeometry(sp, len)
  const colorMap = bodyColorTexture(sp.colors, sp.pattern, seed, sp.vein)
  const bodyMat = new THREE.MeshPhysicalMaterial({
    map: colorMap, normalMap: scaleNormal(), normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.4, metalness: 0.0, clearcoat: 0.35, clearcoatRoughness: 0.45,
    sheen: 0.9, sheenColor: new THREE.Color(sp.colors.mid), envMapIntensity: 1.0,
    iridescence: 0.35, iridescenceIOR: 1.3,
  })
  const bodyAmp = 0.012 * len
  makeWaveMaterial(bodyMat, { amp: bodyAmp, freq: 9, k: 7 / len, axis: 'z', driveU: -1, ampBase: 0.12 }, 0, uTime)
  const body = new THREE.Mesh(bodyGeo, bodyMat)
  body.castShadow = true
  group.add(body)

  // 眼睛：虹膜 + 瞳孔 + 高光点（高光让鱼"活"起来）
  const eyeR = len * 0.043
  const eyeGeo = new THREE.SphereGeometry(eyeR, 14, 12)
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: sp.colors.iris, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 })
  const pupilGeo = new THREE.SphereGeometry(eyeR * 0.6, 12, 10)
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x050505 })
  const glintGeo = new THREE.SphereGeometry(eyeR * 0.24, 8, 6)
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const eyeX = len * 0.36
  const eyeY = topAt(0.86) * 0.55
  const eyeZ = widAt(0.86) * 0.82
  for (const sgn of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat)
    eye.position.set(eyeX, eyeY, sgn * eyeZ)
    const pupil = new THREE.Mesh(pupilGeo, pupilMat)
    pupil.position.set(len * 0.028, len * 0.004, sgn * len * 0.032)
    eye.add(pupil)
    const glint = new THREE.Mesh(glintGeo, glintMat)
    glint.position.set(len * 0.04, len * 0.028, sgn * len * 0.04)
    eye.add(glint)
    group.add(eye)
  }

  // 背鳍
  const dorsalTop = topAt(0.55)
  const dorsalH = sp.dorsal * len
  if (dorsalH > 0.01) {
    const bd = [
      [len * 0.16, dorsalTop - len * 0.02], [len * 0.02, dorsalTop + dorsalH * 0.85],
      [-len * 0.12, dorsalTop + dorsalH * 0.6], [-len * 0.3, dorsalTop - len * 0.01],
    ] as [number, number][]
    const finTex = finTexture(sp.colors.fin, sp.colors.finVein, seed)
    const m = makeWaveMaterial(
      new THREE.MeshPhysicalMaterial({ map: finTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.6, metalness: 0, opacity: 0.62, sheen: 0.8, sheenColor: new THREE.Color(sp.colors.fin) }),
      { amp: len * 0.014, freq: 7, k: 6 / len, axis: 'z', driveU: 1, ampBase: 0.08 }, 1.3, uTime,
    )
    const mesh = new THREE.Mesh(buildFinGeometry(bd, [len * 0.02, dorsalTop]), m)
    mesh.renderOrder = 3
    group.add(mesh)
  }

  // 臀鳍
  const analBot = -botAt(0.28)
  if (dorsalH > 0.01) {
    const pts = [
      [-len * 0.05, analBot], [-len * 0.22, analBot - dorsalH * 0.5], [-len * 0.34, analBot + len * 0.01],
    ] as [number, number][]
    const tex = finTexture(sp.colors.fin, sp.colors.finVein, seed + 1)
    const m = makeWaveMaterial(
      new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.6, opacity: 0.6 }),
      { amp: len * 0.011, freq: 7, k: 6 / len, axis: 'z', driveU: 1, ampBase: 0.1 }, 2.1, uTime,
    )
    const mesh = new THREE.Mesh(buildFinGeometry(pts, [-len * 0.15, analBot]), m)
    mesh.renderOrder = 3
    group.add(mesh)
  }

  // 胸鳍（左右，快速摆动）
  const pecTop = topAt(0.72)
  const pecW = widAt(0.72)
  for (const sgn of [1, -1]) {
    const pts = [
      [0, 0], [len * 0.06, -len * 0.05], [len * 0.11, -len * 0.02], [len * 0.1, len * 0.03],
    ] as [number, number][]
    const tex = finTexture(sp.colors.fin, sp.colors.finVein, seed + 2)
    const m = makeWaveMaterial(
      new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.6, opacity: 0.58 }),
      { amp: len * 0.016, freq: 2.2, k: 12 / len, axis: 'y', driveU: 1, ampBase: 0.2 }, 0.6 * sgn, uTime,
    )
    const mesh = new THREE.Mesh(buildFinGeometry(pts, [0, 0]), m)
    mesh.position.set(len * 0.22, pecTop * 0.2, sgn * pecW * 0.9)
    mesh.rotation.z = -0.2 * sgn
    mesh.renderOrder = 3
    group.add(mesh)
  }

  // 腹鳍（左右，垂在腹下、略向外张）
  const pelBot = -botAt(0.42)
  const pelW = widAt(0.42)
  for (const sgn of [1, -1]) {
    const pts = [
      [0, 0], [-len * 0.1, -len * 0.065], [-len * 0.145, -len * 0.02], [-len * 0.05, len * 0.006],
    ] as [number, number][]
    const tex = finTexture(sp.colors.fin, sp.colors.finVein, seed + 4)
    const m = makeWaveMaterial(
      new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.6, opacity: 0.55 }),
      { amp: len * 0.012, freq: 3, k: 8 / len, axis: 'y', driveU: 1, ampBase: 0.15 }, 0.9 * sgn, uTime,
    )
    const mesh = new THREE.Mesh(buildFinGeometry(pts, [0, 0]), m)
    mesh.position.set(len * 0.1, pelBot + len * 0.012, sgn * pelW * 0.55)
    mesh.rotation.x = sgn * 0.35
    mesh.renderOrder = 3
    group.add(mesh)
  }

  // 尾鳍
  const tailBuilt = tailPoints(sp.tail, len, sp.tailScale)
  const tailBase = new THREE.Group()
  tailBase.position.set(-len * 0.46, 0, 0)
  const tailTex = finTexture(sp.colors.fin, sp.colors.finVein, seed + 3)
  const tailMat = makeWaveMaterial(
    new THREE.MeshPhysicalMaterial({ map: tailTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.55, metalness: 0, opacity: 0.65, sheen: 0.9, sheenColor: new THREE.Color(sp.colors.fin) }),
    { amp: len * 0.035, freq: 6, k: 4 / len, axis: 'z', driveU: -1, ampBase: 0.15 }, 0, uTime,
  )
  const tailMesh = new THREE.Mesh(buildFinGeometry(tailBuilt.pts, tailBuilt.root), tailMat)
  tailMesh.renderOrder = 3
  tailBase.add(tailMesh)
  // 蝶尾：再叠一层带相位差，形成飘逸双尾
  if (sp.tail === 'veil') {
    const secondMat = makeWaveMaterial(
      new THREE.MeshPhysicalMaterial({ map: tailTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.55, metalness: 0, opacity: 0.65, sheen: 0.9, sheenColor: new THREE.Color(sp.colors.fin) }),
      { amp: len * 0.04, freq: 5.4, k: 4 / len, axis: 'z', driveU: -1, ampBase: 0.15 }, 1.1, uTime,
    )
    const second = new THREE.Mesh(buildFinGeometry(tailBuilt.pts, tailBuilt.root), secondMat)
    second.position.z = 0.004
    second.scale.set(1, 0.92, 1)
    second.renderOrder = 3
    tailBase.add(second)
  }
  group.add(tailBase)

  return { group, len, tailBase, bodyMat, bodyAmp }
}

/** 释放一条鱼的全部几何 / 材质 / 贴图 */
export function disposeFish(rig: FishRig): void {
  rig.group.traverse(o => {
    const m = o as THREE.Mesh
    if (m.geometry) m.geometry.dispose()
    const mat = (m as THREE.Mesh).material
    if (mat) {
      const arr = Array.isArray(mat) ? mat : [mat]
      for (const mm of arr) {
        const anym = mm as THREE.Material & { map?: THREE.Texture; normalMap?: THREE.Texture; alphaMap?: THREE.Texture }
        anym.map?.dispose(); anym.alphaMap?.dispose()
        // 鳞片法线是模块级共享贴图，不能在这里释放
        if (anym.normalMap && anym.normalMap !== scaleNormalTex) anym.normalMap.dispose()
        mm.dispose()
      }
    }
  })
  rig.group.clear()
}
