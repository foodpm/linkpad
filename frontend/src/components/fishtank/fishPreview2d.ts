// 设置面板用的 2D 缩略图（纯 canvas，不占 WebGL 上下文）：物种预览 + 造景预览
import { THEMES, hashStr, mulberry32, type FishSpecies, type TankStyle } from './types'

// ---------- 物种定义（预览绘制用） ----------

type TailType = 'fan' | 'fork' | 'veil' | 'triangle'

interface SpeciesDef {
  len: [number, number]      // 体长 px 区间
  ratio: number              // 长:高
  tail: TailType
  speed: [number, number]    // 巡游速度 px/s
  dorsal: number             // 背鳍高度系数（相对体高）
  pattern: 'patches' | 'vstripes' | 'hstripes' | 'neon' | 'plain'
  body: string[][]           // 颜色变体：[顶色, 底色] 渐变
  patch?: string[]           // 花纹色（patches/vstripes/hstripes/neon）
  tailColor?: string[][]     // 尾鳍渐变（随变体）
}

const SPECIES: Record<FishSpecies, SpeciesDef> = {
  koi: {
    len: [34, 44], ratio: 3.2, tail: 'fan', speed: [18, 30], dorsal: 0.22,
    pattern: 'patches',
    body: [['#fdfdf8', '#e9e9e0'], ['#f6c26b', '#f0983c']],
    patch: ['#e8482f', '#f2801f', '#33322f'],
    tailColor: [['#fdfdf8', '#efe6da'], ['#f6c26b', '#f0983c']],
  },
  goldfish: {
    len: [26, 36], ratio: 2.2, tail: 'fan', speed: [12, 22], dorsal: 0.3,
    pattern: 'plain',
    body: [['#ffb15e', '#ff7a1a'], ['#ff8d5c', '#f4581f']],
    tailColor: [['#ffc37e', '#ff9b3d'], ['#ffab7e', '#ff7a4d']],
  },
  guppy: {
    len: [14, 20], ratio: 2.8, tail: 'veil', speed: [25, 45], dorsal: 0.25,
    pattern: 'plain',
    body: [['#cfd8e6', '#93a8c4'], ['#b8cfe0', '#7fa3c9']],
    tailColor: [['#ff6fa5', '#8f5cff'], ['#ffb84d', '#ff5c8a'], ['#5cd6ff', '#4d7bff']],
  },
  angelfish: {
    len: [22, 30], ratio: 1.35, tail: 'triangle', speed: [10, 18], dorsal: 1.15,
    pattern: 'vstripes',
    body: [['#eef3f6', '#c2ced8'], ['#f2ece2', '#d4c8b8']],
    patch: ['#2a3238'],
    tailColor: [['#eef3f6', '#c2ced8'], ['#f2ece2', '#d4c8b8']],
  },
  zebrafish: {
    len: [12, 18], ratio: 3.8, tail: 'fork', speed: [35, 55], dorsal: 0.2,
    pattern: 'hstripes',
    body: [['#dfe9f2', '#b8c8d8'], ['#e8d8c0', '#d0b890']],
    patch: ['#3a6ea8'],
    tailColor: [['#dfe9f2', '#b8c8d8'], ['#e8d8c0', '#d0b890']],
  },
  betta: {
    len: [18, 24], ratio: 2.6, tail: 'veil', speed: [8, 15], dorsal: 0.5,
    pattern: 'plain',
    body: [['#c2334d', '#8c1f33'], ['#4d5cc8', '#2f3a8c'], ['#2f8c6b', '#1f6b52']],
    tailColor: [['#d94f66', '#a1243c'], ['#6b7ae0', '#4450b8'], ['#4db891', '#2f8c6b']],
  },
  clownfish: {
    len: [16, 22], ratio: 2.6, tail: 'fan', speed: [15, 28], dorsal: 0.28,
    pattern: 'vstripes',
    body: [['#ff8c33', '#f2661f'], ['#ff9d4d', '#f2761f']],
    patch: ['#ffffff', '#1a1a1a'],
    tailColor: [['#ff9d55', '#f27030'], ['#ffab66', '#f28040']],
  },
  neon: {
    len: [10, 14], ratio: 3.5, tail: 'fork', speed: [30, 50], dorsal: 0.18,
    pattern: 'neon',
    body: [['#d8e8f0', '#a8c4d4']],
    patch: ['#3ee6ff', '#ff3b52'],
    tailColor: [['#d8e8f0', '#c4d4de']],
  },
}

// ---------- 鱼的绘制（程序化，朝 +x，中心在原点） ----------

interface FishDrawOpts {
  species: FishSpecies
  variant: number
  len: number
  phase: number  // 摆尾相位
  amp: number    // 摆尾幅度 px
  pulse: number  // 吃食身体脉冲 0..1
  seed: number
}

/** 身体轮廓：s∈[0,1]，0=鼻尖 1=尾柄 */
function bodyProfile(s: number): number {
  return Math.pow(Math.sin(Math.PI * Math.pow(s, 0.75)), 0.8)
}

function renderFish(ctx: CanvasRenderingContext2D, o: FishDrawOpts): void {
  const def = SPECIES[o.species]
  const L = o.len
  const H = L / def.ratio
  const noseX = L * 0.5
  const tailX = -L * 0.5
  const segY = (s: number) => Math.sin(o.phase - 2.4 * s) * o.amp * s
  const topAt = (s: number) => segY(s) - bodyProfile(s) * H * 0.5

  if (o.pulse > 0) ctx.scale(1 + o.pulse * 0.1, 1 - o.pulse * 0.06)

  const bodyColors = def.body[o.variant % def.body.length]
  const tailColors = def.tailColor ? def.tailColor[o.variant % def.tailColor.length] : bodyColors

  // --- 尾鳍（画在身体后面） ---
  const tailSwing = Math.sin(o.phase - 2.4 * 1.15) * o.amp * 0.9
  ctx.save()
  ctx.translate(tailX, segY(1))
  ctx.rotate(tailSwing / Math.max(4, L * 0.5))
  const tg = ctx.createLinearGradient(0, 0, -L * 0.6, 0)
  tg.addColorStop(0, tailColors[0])
  tg.addColorStop(1, tailColors[1] || tailColors[0])
  ctx.fillStyle = tg
  if (def.tail === 'fan') {
    const tl = L * 0.42, sp = H * 0.55
    ctx.globalAlpha = 0.9
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(-tl * 0.5, -sp, -tl, -sp * 0.9)
    ctx.quadraticCurveTo(-tl * 0.72, 0, -tl, sp * 0.9)
    ctx.quadraticCurveTo(-tl * 0.5, sp, 0, 0)
    ctx.fill()
  } else if (def.tail === 'veil') {
    const tl = L * (o.species === 'betta' ? 0.95 : 0.55), sp = H * 0.8
    const wv = Math.sin(o.phase * 0.7) * 1.5
    ctx.globalAlpha = 0.72
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(-tl * 0.45, -sp * 0.9 + wv, -tl, -sp * 0.55)
    ctx.quadraticCurveTo(-tl * 0.6, 0, -tl, sp * 0.55)
    ctx.quadraticCurveTo(-tl * 0.45, sp * 0.9 - wv, 0, 0)
    ctx.fill()
  } else if (def.tail === 'fork') {
    const tl = L * 0.34, sp = H * 0.5
    ctx.globalAlpha = 0.9
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(-tl * 0.6, -sp * 0.7, -tl, -sp)
    ctx.quadraticCurveTo(-tl * 0.35, 0, -tl, sp)
    ctx.quadraticCurveTo(-tl * 0.6, sp * 0.7, 0, 0)
    ctx.fill()
  } else { // triangle（神仙鱼）
    const tl = L * 0.4
    ctx.globalAlpha = 0.85
    ctx.beginPath()
    ctx.moveTo(0, -H * 0.15)
    ctx.lineTo(-tl, 0)
    ctx.lineTo(0, H * 0.15)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  ctx.globalAlpha = 1

  // --- 背鳍 / 臀鳍（神仙鱼加臀鳍） ---
  const dh = H * def.dorsal
  if (dh > 0.5) {
    ctx.globalAlpha = 0.7
    ctx.fillStyle = tailColors[0]
    ctx.beginPath()
    ctx.moveTo(noseX - L * 0.22, topAt(0.16) + 1)
    ctx.quadraticCurveTo(noseX - L * 0.02, topAt(0.3) - dh, noseX - L * 0.4, topAt(0.55) - dh * 0.55)
    ctx.lineTo(noseX - L * 0.5, topAt(0.62))
    ctx.closePath()
    ctx.fill()
    if (def.dorsal > 0.8) {
      ctx.beginPath()
      ctx.moveTo(noseX - L * 0.2, segY(0.2) + H * 0.5 * bodyProfile(0.2) - 1)
      ctx.quadraticCurveTo(noseX - L * 0.05, segY(0.32) + H * 0.5 * bodyProfile(0.32) + dh * 0.9, noseX - L * 0.42, segY(0.6) + H * 0.5 * bodyProfile(0.6) + dh * 0.45)
      ctx.closePath()
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  // --- 身体路径 ---
  const M = 12
  const top: number[][] = [], bot: number[][] = []
  for (let i = 0; i <= M; i++) {
    const s = i / M
    const x = noseX + (tailX - noseX) * s
    const w = bodyProfile(s) * H * 0.5
    const y = segY(s)
    top.push([x, y - w])
    bot.push([x, y + w])
  }
  const bodyPath = () => {
    ctx.beginPath()
    ctx.moveTo(top[0][0], top[0][1])
    for (let i = 1; i <= M; i++) ctx.lineTo(top[i][0], top[i][1])
    for (let i = M; i >= 0; i--) ctx.lineTo(bot[i][0], bot[i][1])
    ctx.closePath()
  }

  bodyPath()
  const bg = ctx.createLinearGradient(0, -H * 0.5, 0, H * 0.5)
  bg.addColorStop(0, bodyColors[0])
  bg.addColorStop(1, bodyColors[1] || bodyColors[0])
  ctx.fillStyle = bg
  ctx.fill()

  // --- 花纹（clip 到身体内） ---
  ctx.save()
  bodyPath()
  ctx.clip()
  const rnd = mulberry32(o.seed)
  if (def.pattern === 'patches' && def.patch) {
    const n = 2 + Math.floor(rnd() * 2)
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = def.patch[i % def.patch.length]
      ctx.globalAlpha = 0.92
      const px = tailX + rnd() * L * 0.78
      const py = (rnd() - 0.5) * H * 0.7
      const pr = H * (0.25 + rnd() * 0.3)
      ctx.beginPath()
      ctx.ellipse(px, py, pr * (1.1 + rnd()), pr, rnd() * 1.2, 0, Math.PI * 2)
      ctx.fill()
    }
  } else if (def.pattern === 'vstripes' && def.patch) {
    const isClown = o.species === 'clownfish'
    for (let i = 0; i < 3; i++) {
      const cx = noseX - L * (0.14 + i * 0.3)
      const bw = isClown ? H * 0.16 : H * 0.11
      ctx.fillStyle = def.patch[0]
      ctx.globalAlpha = isClown ? 0.95 : 0.8
      ctx.fillRect(cx - bw / 2, -H, bw, H * 2)
      if (isClown && def.patch[1]) {
        ctx.strokeStyle = def.patch[1]
        ctx.globalAlpha = 0.55
        ctx.lineWidth = 1
        ctx.strokeRect(cx - bw / 2, -H, bw, H * 2)
      }
    }
  } else if (def.pattern === 'hstripes' && def.patch) {
    ctx.fillStyle = def.patch[0]
    ctx.globalAlpha = 0.85
    for (let i = 0; i < 4; i++) {
      const yy = -H * 0.36 + i * H * 0.24
      ctx.fillRect(tailX, yy - H * 0.045, L, H * 0.09)
    }
  } else if (def.pattern === 'neon' && def.patch) {
    ctx.fillStyle = def.patch[0]
    ctx.globalAlpha = 0.95
    ctx.fillRect(tailX + L * 0.05, -H * 0.16, L * 0.72, H * 0.2)
    ctx.fillStyle = def.patch[1]
    ctx.globalAlpha = 0.9
    ctx.fillRect(noseX - L * 0.42, 0, L * 0.4, H * 0.34)
  }
  ctx.restore()
  ctx.globalAlpha = 1

  // --- 描边 ---
  bodyPath()
  ctx.strokeStyle = 'rgba(0,0,0,0.16)'
  ctx.lineWidth = 0.75
  ctx.stroke()

  // --- 眼睛 ---
  const er = Math.max(1.1, H * 0.1)
  const ex = noseX - L * 0.14, ey = segY(0.1) - H * 0.06
  ctx.fillStyle = '#1a1a1a'
  ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.beginPath(); ctx.arc(ex - er * 0.3, ey - er * 0.3, er * 0.35, 0, Math.PI * 2); ctx.fill()

  // --- 胸鳍（快速摆动） ---
  ctx.globalAlpha = 0.6
  ctx.fillStyle = tailColors[0]
  ctx.save()
  ctx.translate(noseX - L * 0.22, segY(0.22) + H * 0.08)
  ctx.rotate(0.5 + Math.sin(o.phase * 1.7) * 0.35)
  ctx.beginPath()
  ctx.ellipse(-H * 0.16, H * 0.1, H * 0.22, H * 0.1, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.globalAlpha = 1
}

/** 物种预览图（设置面板用），time 秒驱动摆尾动画 */
export function drawFishPreview(canvas: HTMLCanvasElement, species: FishSpecies, time: number): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const cw = canvas.clientWidth || 72
  const ch = canvas.clientHeight || 48
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr)
    canvas.height = Math.round(ch * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cw, ch)
  const def = SPECIES[species]
  // 保证高身鱼（神仙鱼）连同背鳍不超出
  const len = Math.min(cw * 0.55, (ch * 0.82) * def.ratio / (1.5 + def.dorsal))
  ctx.save()
  ctx.translate(cw / 2, ch / 2)
  renderFish(ctx, {
    species, variant: 0, len,
    phase: time * 5, amp: 2.2, pulse: 0,
    seed: hashStr(species),
  })
  ctx.restore()
}

// ---------- 造景预览 ----------

function hexA(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** 造景缩略图：只读主题表里的颜色，画一个静态小缸 */
export function drawThemePreview(canvas: HTMLCanvasElement, themeId: TankStyle): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const th = THEMES[themeId]
  const cw = canvas.clientWidth || 96
  const ch = canvas.clientHeight || 64
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr)
    canvas.height = Math.round(ch * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cw, ch)

  const pad = 3
  const x0 = pad, y0 = pad, w = cw - pad * 2, h = ch - pad * 2
  const r = 7
  const rnd = mulberry32(hashStr(themeId + ':thumb'))

  ctx.save()
  roundRectPath(ctx, x0, y0, w, h, r)
  ctx.clip()

  // 水色
  const g = ctx.createLinearGradient(0, y0, 0, y0 + h)
  g.addColorStop(0, th.water.top)
  g.addColorStop(0.45, th.water.mid)
  g.addColorStop(1, th.water.bottom)
  ctx.fillStyle = g
  ctx.fillRect(x0, y0, w, h)

  // 光柱
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < th.lights.rays; i++) {
    const u = th.lights.rays > 1 ? i / (th.lights.rays - 1) : 0.5
    const rx = x0 + w * (0.2 + 0.6 * u)
    const rg = ctx.createLinearGradient(0, y0, 0, y0 + h * 0.85)
    rg.addColorStop(0, hexA(th.lights.rayColor, 0.32))
    rg.addColorStop(1, hexA(th.lights.rayColor, 0))
    ctx.fillStyle = rg
    ctx.beginPath()
    ctx.moveTo(rx - w * 0.05, y0)
    ctx.lineTo(rx + w * 0.05, y0)
    ctx.lineTo(rx + w * 0.12, y0 + h * 0.85)
    ctx.lineTo(rx, y0 + h * 0.85)
    ctx.closePath()
    ctx.fill()
  }
  ctx.globalCompositeOperation = 'source-over'

  // 底砂
  const sandH = h * 0.2
  const sy = y0 + h - sandH
  const sg = ctx.createLinearGradient(0, sy, 0, y0 + h)
  sg.addColorStop(0, th.sand.top)
  sg.addColorStop(1, th.sand.bottom)
  ctx.fillStyle = sg
  ctx.beginPath()
  ctx.moveTo(x0, sy + 2)
  ctx.quadraticCurveTo(x0 + w * 0.3, sy - 2, x0 + w * 0.6, sy + 1)
  ctx.quadraticCurveTo(x0 + w * 0.85, sy + 3, x0 + w, sy)
  ctx.lineTo(x0 + w, y0 + h)
  ctx.lineTo(x0, y0 + h)
  ctx.closePath()
  ctx.fill()

  // 造景剪影
  const baseY = sy + 1
  for (const d of th.decor) {
    if (d.kind === 'rock') {
      const cx = x0 + w * (0.5 + d.x * 0.8)
      const rr = Math.max(4, d.r * w * 1.1)
      ctx.fillStyle = d.color
      if (d.shape === 'jagged') {
        // 嶙峋石：折线轮廓
        const hh = rr * d.squash * 1.1
        ctx.beginPath()
        ctx.moveTo(cx - rr * 0.7, baseY)
        ctx.lineTo(cx - rr * 0.45, baseY - hh * 0.55)
        ctx.lineTo(cx - rr * 0.1, baseY - hh)
        ctx.lineTo(cx + rr * 0.3, baseY - hh * 0.75)
        ctx.lineTo(cx + rr * 0.62, baseY - hh * 0.3)
        ctx.lineTo(cx + rr * 0.7, baseY)
        ctx.closePath()
        ctx.fill()
      } else {
        ctx.beginPath()
        ctx.ellipse(cx, baseY, rr, rr * d.squash, 0, Math.PI, 0)
        ctx.closePath()
        ctx.fill()
      }
    } else if (d.kind === 'wood') {
      const cx = x0 + w * (0.5 + d.x * 0.8)
      ctx.strokeStyle = d.color ?? '#5c4128'
      ctx.lineCap = 'round'
      ctx.lineWidth = Math.max(2, w * (d.trunk ? 0.09 : 0.035) * d.scale)
      ctx.beginPath()
      ctx.moveTo(cx - w * 0.06 * d.scale, baseY)
      ctx.quadraticCurveTo(cx + w * 0.08 * d.scale, baseY - h * 0.2 * d.scale, cx + w * 0.02 * d.scale, baseY - h * 0.38 * d.scale)
      ctx.stroke()
      for (let i = 0; i < d.branches; i++) {
        ctx.lineWidth = Math.max(1.2, w * 0.02 * d.scale)
        const by = baseY - h * (0.12 + 0.08 * i) * d.scale
        const dir = i % 2 === 0 ? 1 : -1
        ctx.beginPath()
        ctx.moveTo(cx + w * 0.02 * d.scale, by)
        ctx.quadraticCurveTo(cx + dir * w * 0.08 * d.scale, by - h * 0.05 * d.scale, cx + dir * w * 0.14 * d.scale, by - h * 0.12 * d.scale)
        ctx.stroke()
      }
    } else if (d.kind === 'coral') {
      const cx = x0 + w * (0.5 + d.x * 0.8)
      ctx.strokeStyle = d.color
      ctx.lineCap = 'round'
      ctx.lineWidth = Math.max(1.5, w * 0.022 * d.scale)
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i - 2) * 0.38
        const l = h * 0.24 * d.scale
        ctx.beginPath()
        ctx.moveTo(cx, baseY)
        ctx.quadraticCurveTo(cx + Math.cos(a) * l * 0.5, baseY + Math.sin(a) * l * 0.5, cx + Math.cos(a) * l, baseY + Math.sin(a) * l)
        ctx.stroke()
      }
    } else if (d.kind === 'moss') {
      const cx = x0 + w * (0.5 + d.x * 0.8)
      const rr = Math.max(3, d.r * w * 1.1)
      ctx.fillStyle = d.color ?? '#3f7a35'
      ctx.beginPath()
      ctx.ellipse(cx, baseY, rr, rr * 0.85, 0, Math.PI, 0)
      ctx.closePath()
      ctx.fill()
    } else if (d.kind === 'pebbles') {
      for (let i = 0; i < Math.min(10, d.n); i++) {
        ctx.fillStyle = d.colors[i % d.colors.length]
        ctx.beginPath()
        ctx.ellipse(x0 + w * (0.08 + rnd() * 0.84), baseY + 1 + rnd() * sandH * 0.4, 2.2, 1.4, 0, 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (d.kind === 'leaf') {
      for (let i = 0; i < Math.min(8, d.n); i++) {
        ctx.fillStyle = d.colors[i % d.colors.length]
        ctx.beginPath()
        ctx.ellipse(x0 + w * (0.08 + rnd() * 0.84), baseY + 1 + rnd() * sandH * 0.4, 3, 1.6, rnd() * 3, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  // 水草
  for (const pg of th.plants) {
    if (pg.kind === 'carpet') {
      ctx.lineCap = 'round'
      for (let i = 0; i < 46; i++) {
        const px = x0 + w * (0.04 + rnd() * 0.92)
        const ph = 3 + rnd() * 4
        ctx.strokeStyle = pg.colors[i % pg.colors.length]
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(px, sy + 2)
        ctx.lineTo(px + (rnd() - 0.5) * 2, sy + 2 - ph)
        ctx.stroke()
      }
    } else if (pg.kind === 'broad') {
      // 宽叶：一丛向外散开的椭圆大叶
      for (const c of pg.clusters) {
        const cx = x0 + w * (0.5 + c.x * 0.8)
        for (let i = 0; i < c.n; i++) {
          const a = (i / c.n) * Math.PI * 2 + rnd() * 0.5
          const l = h * (c.h[0] + rnd() * (c.h[1] - c.h[0])) * 0.85
          ctx.fillStyle = pg.colors[Math.floor(rnd() * pg.colors.length)]
          ctx.beginPath()
          ctx.ellipse(cx + Math.cos(a) * l * 0.3, baseY - l * 0.5, Math.max(2, l * 0.15), l * 0.5, Math.cos(a) * 0.5, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    } else if (pg.kind === 'bonsai') {
      // 盆景树：短树干 + 枝梢一团细叶
      for (const c of pg.clusters) {
        const cx = x0 + w * (0.5 + c.x * 0.8)
        const by = baseY - (c.y ?? 0) * h * 0.95
        const th = h * c.h[0] * 0.85
        ctx.strokeStyle = '#5a3d26'
        ctx.lineCap = 'round'
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.moveTo(cx, by)
        ctx.lineTo(cx + 1, by - th * 0.55)
        ctx.stroke()
        for (let i = 0; i < 26; i++) {
          ctx.fillStyle = pg.colors[Math.floor(rnd() * pg.colors.length)]
          ctx.beginPath()
          ctx.ellipse(cx + (rnd() - 0.5) * w * 0.2, by - th * 0.55 - rnd() * th * 0.5, 2.6, 1.5, rnd() * 3, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    } else {
      ctx.lineCap = 'round'
      for (const c of pg.clusters) {
        const cx = x0 + w * (0.5 + c.x * 0.8)
        for (let i = 0; i < c.n; i++) {
          const ph = h * (c.h[0] + rnd() * (c.h[1] - c.h[0])) * 0.85
          const lean = (rnd() - 0.5) * w * 0.08
          ctx.strokeStyle = pg.colors[Math.floor(rnd() * pg.colors.length)]
          ctx.lineWidth = pg.kind === 'kelp' ? 2.4 : 1.4
          ctx.beginPath()
          ctx.moveTo(cx + (rnd() - 0.5) * w * 0.06, sy + 2)
          ctx.quadraticCurveTo(cx + lean * 0.4, sy + 2 - ph * 0.6, cx + lean, sy + 2 - ph)
          ctx.stroke()
        }
      }
    }
  }

  // 氧气泵：气石 + 一串上升的气泡
  {
    const px = x0 + w * (0.5 + th.pump.x * 0.8)
    ctx.fillStyle = '#4a5056'
    ctx.fillRect(px - 2, baseY - 4, 4, 4)
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    for (let i = 0; i < 9; i++) {
      const by = baseY - 6 - (i / 9) * (baseY - y0 - 10)
      ctx.beginPath()
      ctx.arc(px + Math.sin(i * 1.7) * 1.6, by, 1 + (i % 3) * 0.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 玻璃斜向高光
  const hg = ctx.createLinearGradient(x0, y0, x0 + w * 0.6, y0 + h)
  hg.addColorStop(0.35, 'rgba(255,255,255,0)')
  hg.addColorStop(0.45, 'rgba(255,255,255,0.2)')
  hg.addColorStop(0.55, 'rgba(255,255,255,0)')
  ctx.fillStyle = hg
  ctx.fillRect(x0, y0, w, h)
  ctx.restore()

  // 玻璃边框
  ctx.strokeStyle = hexA(th.glass.edge, 0.9)
  ctx.lineWidth = 1.5
  roundRectPath(ctx, x0, y0, w, h, r)
  ctx.stroke()
}
