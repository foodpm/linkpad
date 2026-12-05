// 鱼缸本体：玻璃缸体 / 水体 / 底座 / 接触阴影 / 底砂 / 造景 / 灯光 + 相机拟合
// 缸体固定在原点，相机绕它转（方位角 az / 俯仰角 el），所以这里只构建不旋转
import * as THREE from 'three'
import { hashStr, mulberry32, type DecorItem, type PlantCluster, type ThemeDef } from './types'
import { heightToNormal, makeCanvas } from './fishModel'

// ---------- 尺寸（世界单位） ----------

export const TANK = {
  W: 1.0,      // 外宽
  H: 0.86,     // 外高（玻璃顶到玻璃底）
  D: 0.56,     // 外深
  t: 0.022,    // 玻璃厚度
  air: 0.07,   // 水面到玻璃顶的空气层："水没满"是鱼缸最关键的识别特征
  baseH: 0.05, // 底座高
}

/** 缸内尺寸 */
export const TANK_IN = {
  w: TANK.W - TANK.t * 2,
  d: TANK.D - TANK.t * 2,
  waterTop: TANK.H / 2 - TANK.air,
  yFloor: -TANK.H / 2 + TANK.t,
}
export const WATER_H = TANK_IN.waterTop - TANK_IN.yFloor

/** 相机：窄 FOV（产品照观感）+ 默认斜视角 */
export const CAMERA = { fov: 30, az0: -0.62, el0: 0.4, margin: 1.08 }

/** 拟合用包围盒：缸体 + 底座，四周留一点余量 */
export const FIT_BOX = new THREE.Box3(
  new THREE.Vector3(-TANK.W / 2 - 0.04, -TANK.H / 2 - TANK.baseH - 0.05, -TANK.D / 2 - 0.04),
  new THREE.Vector3(TANK.W / 2 + 0.04, TANK.H / 2 + 0.01, TANK.D / 2 + 0.04),
)

/** 让整个包围盒刚好装进画布所需的相机距离（精确解，8 个角点） */
export function fitDistance(box: THREE.Box3, az: number, el: number, fovY: number, aspect: number, margin: number): number {
  const tY = Math.tan(fovY / 2), tX = tY * aspect
  const ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az)
  const dir = new THREE.Vector3(ce * sa, se, ce * ca) // 目标 → 相机
  const right = new THREE.Vector3(ca, 0, -sa)
  const up = new THREE.Vector3().crossVectors(dir, right)
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5)
  let d = 0
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const p = new THREE.Vector3(sx * half.x, sy * half.y, sz * half.z)
    // 角点沿视线的深度 = d - p·dir；要求 |p·up| ≤ 深度·tY 且 |p·right| ≤ 深度·tX
    const need = Math.max(Math.abs(p.dot(up)) / tY, Math.abs(p.dot(right)) / tX) + p.dot(dir)
    if (need > d) d = need
  }
  return d * margin
}

// ---------- 贴图 ----------

/** 沙底颗粒贴图 */
function sandTexture(top: string, bottom: string, seed: number): THREE.CanvasTexture {
  const w = 128, h = 128
  const [cv, ctx] = makeCanvas(w, h)
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, top)
  g.addColorStop(1, bottom)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  const rnd = mulberry32(seed)
  for (let i = 0; i < 900; i++) {
    ctx.globalAlpha = 0.25
    ctx.fillStyle = rnd() > 0.5 ? '#ffffff' : '#000000'
    ctx.beginPath()
    ctx.arc(rnd() * w, rnd() * h, 0.4 + rnd() * 0.9, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

/** 焦散光斑贴图（柔和斑块，可平铺动画） */
function causticsTexture(seed: number): THREE.CanvasTexture {
  const size = 256
  const [cv, ctx] = makeCanvas(size, size)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, size, size)
  const rnd = mulberry32(seed)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 42; i++) {
    const x = rnd() * size, y = rnd() * size, r = 10 + rnd() * 30
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, 'rgba(255,255,255,0.9)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(x, y, r * (1 + rnd() * 0.6), r, rnd() * 3, 0, Math.PI * 2)
    ctx.fill()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

/** 极简环境贴图（供玻璃/鱼体反射） */
export function envTexture(): THREE.CanvasTexture {
  const [cv, ctx] = makeCanvas(256, 128)
  const g = ctx.createLinearGradient(0, 0, 0, 128)
  g.addColorStop(0, '#eaf6ff')
  g.addColorStop(0.45, '#cfe6f5')
  g.addColorStop(0.55, '#7fb8d8')
  g.addColorStop(1, '#274b63')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 128)
  const tex = new THREE.CanvasTexture(cv)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 径向柔光贴图（光柱用） */
function rayTexture(): THREE.CanvasTexture {
  const [cv, ctx] = makeCanvas(64, 256)
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.7, 'rgba(255,255,255,0.15)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 256)
  // 两侧羽化
  const hg = ctx.createLinearGradient(0, 0, 64, 0)
  hg.addColorStop(0, 'rgba(0,0,0,1)')
  hg.addColorStop(0.5, 'rgba(0,0,0,0)')
  hg.addColorStop(1, 'rgba(0,0,0,1)')
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = hg
  ctx.fillRect(0, 0, 64, 256)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 水体内壁竖向渐变（上亮下暗） */
function waterGradientTexture(theme: ThemeDef): THREE.CanvasTexture {
  const [cv, ctx] = makeCanvas(8, 256)
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, theme.water.top)
  g.addColorStop(0.42, theme.water.mid)
  g.addColorStop(0.85, theme.water.bottom)
  g.addColorStop(1, theme.water.bottom)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 8, 256)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 水面涟漪法线贴图（可平铺的多频正弦高度场） */
function rippleNormalTexture(): THREE.CanvasTexture {
  const size = 128
  const [cv, ctx] = makeCanvas(size, size)
  const img = ctx.createImageData(size, size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2
      const h = Math.sin(u * 2 + v) * 0.5 + Math.sin(u * 3 - v * 2 + 1.3) * 0.3 + Math.sin(v * 4 + u + 2.1) * 0.2
      const o = (y * size + x) * 4
      const c = (h * 0.5 + 0.5) * 255
      img.data[o] = img.data[o + 1] = img.data[o + 2] = c
      img.data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return heightToNormal(cv, 1.2)
}

/** 前玻璃上的斜向眩光条纹（真实鱼缸摄影常见的反光） */
function glareTexture(): THREE.CanvasTexture {
  const [cv, ctx] = makeCanvas(256, 256)
  ctx.clearRect(0, 0, 256, 256)
  const band = (cx: number, w: number, alpha: number) => {
    ctx.save()
    ctx.translate(cx, 128)
    ctx.rotate(-0.45)
    const g = ctx.createLinearGradient(-w, 0, w, 0)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.5, `rgba(255,255,255,${alpha})`)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(-w, -260, w * 2, 520)
    ctx.restore()
  }
  band(96, 26, 0.5)
  band(152, 12, 0.32)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 接触阴影：径向渐变黑 → 透明 */
function contactShadowTexture(): THREE.CanvasTexture {
  const [cv, ctx] = makeCanvas(128, 128)
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64)
  g.addColorStop(0, 'rgba(0,0,0,0.85)')
  g.addColorStop(0.5, 'rgba(0,0,0,0.5)')
  g.addColorStop(0.8, 'rgba(0,0,0,0.16)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 悬浮微粒光点 */
function moteTexture(): THREE.CanvasTexture {
  const [cv, ctx] = makeCanvas(32, 32)
  const rg = ctx.createRadialGradient(16, 16, 0, 16, 16, 16)
  rg.addColorStop(0, 'rgba(255,255,255,0.85)')
  rg.addColorStop(0.5, 'rgba(220,240,255,0.28)')
  rg.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = rg
  ctx.fillRect(0, 0, 32, 32)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ---------- 造景构件 ----------

function makeRock(d: Extract<DecorItem, { kind: 'rock' }>, wIn: number, dIn: number, floorY: number): THREE.Mesh {
  const g = new THREE.IcosahedronGeometry(d.r, 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const nx = p.getX(i), ny = p.getY(i), nz = p.getZ(i)
    // 按单位方向取噪声（与半径无关），三档频率叠出"石头"的棱角感
    const ux = nx / d.r, uy = ny / d.r, uz = nz / d.r
    const n = Math.sin(ux * 3.1 + uy * 2.3) * 0.14 + Math.sin(uz * 4.2 + ux * 1.7) * 0.1 + Math.sin(uy * 5.3 + uz * 3.1) * 0.06
    const k = 1 + n
    p.setXYZ(i, nx * k, ny * k * d.squash, nz * k)
  }
  g.computeVertexNormals()
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: d.color, roughness: 0.95, metalness: 0 }))
  m.position.set(d.x * wIn, floorY + d.r * d.squash * 0.65, d.z * dIn)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

function makeWood(d: Extract<DecorItem, { kind: 'wood' }>, wIn: number, dIn: number, floorY: number): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: 0x5c4128, roughness: 0.9, metalness: 0 })
  const x0 = d.x * wIn, z0 = d.z * dIn, s = d.scale
  const main = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x0, floorY, z0),
    new THREE.Vector3(x0 + 0.12 * s, floorY + 0.16 * s, z0 + 0.02),
    new THREE.Vector3(x0 + 0.05 * s, floorY + 0.34 * s, z0),
    new THREE.Vector3(x0 + 0.16 * s, floorY + 0.5 * s, z0 - 0.02),
  ])
  const r = 0.018 * s
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(main, 20, r, 6, false), mat)
  trunk.castShadow = true
  g.add(trunk)
  for (let i = 0; i < d.branches; i++) {
    const u = 0.35 + (i / Math.max(1, d.branches)) * 0.4
    const p = main.getPoint(u)
    const ang = (i % 2 === 0 ? 1 : -1) * (0.7 + ((i * 0.37) % 0.6))
    const len = (0.12 + 0.05 * ((i * 7) % 3)) * s
    const end = new THREE.Vector3(p.x + Math.cos(ang) * len, p.y + len * 0.75, p.z + Math.sin(ang) * len * 0.4)
    const mid = p.clone().lerp(end, 0.5).add(new THREE.Vector3(0, len * 0.12, 0))
    const br = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([p, mid, end]), 10, r * 0.6, 5, false), mat)
    br.castShadow = true
    g.add(br)
  }
  return g
}

function makeCoral(d: Extract<DecorItem, { kind: 'coral' }>, wIn: number, dIn: number, floorY: number): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: d.color, roughness: 0.7, metalness: 0 })
  const rnd = mulberry32(hashStr(`coral:${d.color}:${d.x}:${d.z}`))
  const x0 = d.x * wIn, z0 = d.z * dIn
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.38
    const l = (0.1 + rnd() * 0.06) * d.scale
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x0, floorY, z0),
      new THREE.Vector3(x0 + Math.cos(a) * l * 0.5, floorY + l * 0.5, z0 + Math.sin(a) * l * 0.2),
      new THREE.Vector3(x0 + Math.cos(a) * l, floorY + l, z0 + Math.sin(a) * l * 0.3),
    ])
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.012 * d.scale, 5, false), mat)
    m.castShadow = true
    g.add(m)
  }
  return g
}

function makePebbles(d: Extract<DecorItem, { kind: 'pebbles' }>, wIn: number, dIn: number, floorY: number, themeId: string): THREE.InstancedMesh {
  const rnd = mulberry32(hashStr(themeId + ':pebbles'))
  const mesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }),
    d.n,
  )
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
  const pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color()
  for (let i = 0; i < d.n; i++) {
    const r = d.size[0] + rnd() * (d.size[1] - d.size[0])
    pos.set((rnd() - 0.5) * wIn * d.spread, floorY + r * 0.4, (rnd() - 0.5) * dIn * d.spread)
    e.set(rnd() * 0.6, rnd() * Math.PI * 2, rnd() * 0.6)
    q.setFromEuler(e)
    scl.set(r, r * 0.55, r)
    mesh.setMatrixAt(i, m4.compose(pos, q, scl))
    mesh.setColorAt(i, col.set(d.colors[Math.floor(rnd() * d.colors.length)]))
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.receiveShadow = true
  return mesh
}

function makeLeaves(d: Extract<DecorItem, { kind: 'leaf' }>, wIn: number, dIn: number, floorY: number, themeId: string): THREE.InstancedMesh {
  const rnd = mulberry32(hashStr(themeId + ':leaf'))
  const geo = new THREE.CircleGeometry(1, 8)
  geo.rotateX(-Math.PI / 2)
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide }), d.n)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
  const pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color()
  for (let i = 0; i < d.n; i++) {
    const r = 0.016 + rnd() * 0.014
    pos.set((rnd() - 0.5) * wIn * 0.85, floorY + 0.004 + rnd() * 0.004, (rnd() - 0.5) * dIn * 0.85)
    e.set((rnd() - 0.5) * 0.3, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.3)
    q.setFromEuler(e)
    scl.set(r, 1, r * 0.55)
    mesh.setMatrixAt(i, m4.compose(pos, q, scl))
    mesh.setColorAt(i, col.set(d.colors[Math.floor(rnd() * d.colors.length)]))
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.receiveShadow = true
  return mesh
}

/** 叶片几何：SEG 段渐窄的带状，uv.y 为离根高度（着色器摆动用） */
function bladeGeometry(h: number, w: number, seg: number): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  const index: number[] = []
  for (let i = 0; i <= seg; i++) {
    const s = i / seg
    const wid = w * (1 - s * 0.85)
    pos.push(-wid, h * s, 0, wid, h * s, 0)
    uv.push(0, s, 1, s)
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 2
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(index)
  geo.computeVertexNormals()
  return geo
}

function makeBlade(h: number, w: number, color: string, uTime: { value: number }, seg: number, sway: number, speed: number): THREE.Mesh {
  const geo = bladeGeometry(h, w, seg)
  const hi = new THREE.Color(color).offsetHSL(0, 0, 0.12)
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, side: THREE.DoubleSide, emissive: hi, emissiveIntensity: 0.05 })
  const phase = Math.random() * Math.PI * 2
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime
    shader.uniforms.uPhase = { value: phase }
    shader.uniforms.uSway = { value: new THREE.Vector2(sway, speed) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform float uPhase;\nuniform vec2 uSway;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { float s = uv.y; transformed.x += sin(uTime * uSway.y + uPhase + s * 2.2) * uSway.x * pow(s, 1.5); }`)
  }
  mat.customProgramCacheKey = () => 'blade'
  return new THREE.Mesh(geo, mat)
}

function buildPlants(theme: ThemeDef, uTime: { value: number }, group: THREE.Group, wIn: number, dIn: number, floorY: number): void {
  const { kind, colors, clusters } = theme.plants
  if (kind === 'carpet') {
    // 矮草坪：一个 InstancedMesh 铺满砂面
    const c: PlantCluster = clusters[0] ?? { x: 0, z: 0, n: 200, h: [0.03, 0.07], spread: 0.95 }
    const spread = c.spread ?? 0.95
    const rnd = mulberry32(hashStr(theme.id + ':carpet'))
    const mesh = new THREE.InstancedMesh(
      bladeGeometry(1, 0.5, 4),
      new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide }),
      c.n,
    )
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
    const pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color()
    for (let i = 0; i < c.n; i++) {
      const h = c.h[0] + rnd() * (c.h[1] - c.h[0])
      const w = 0.004 + rnd() * 0.004
      pos.set((rnd() - 0.5) * wIn * spread, floorY, (rnd() - 0.5) * dIn * spread)
      e.set((rnd() - 0.5) * 0.5, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.5)
      q.setFromEuler(e)
      scl.set(w / 0.5, h, 1)
      mesh.setMatrixAt(i, m4.compose(pos, q, scl))
      mesh.setColorAt(i, col.set(colors[Math.floor(rnd() * colors.length)]))
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.receiveShadow = true
    group.add(mesh)
    return
  }
  for (const c of clusters) {
    const rnd = mulberry32(hashStr(`${theme.id}:plant:${c.x}:${c.z}`))
    for (let i = 0; i < c.n; i++) {
      const h = c.h[0] + rnd() * (c.h[1] - c.h[0])
      const color = colors[Math.floor(rnd() * colors.length)]
      let w: number, seg: number, sway: number, speed: number
      if (kind === 'kelp') { w = 0.028 + rnd() * 0.016; seg = 10; sway = 0.03; speed = 0.8 }
      else if (kind === 'stem') { w = 0.007 + rnd() * 0.006; seg = 9; sway = 0.035; speed = 1.1 }
      else { w = 0.012 + rnd() * 0.012; seg = 7; sway = 0.045; speed = 1.2 }
      const mesh = makeBlade(h, w, color, uTime, seg, sway, speed)
      mesh.position.set(c.x * wIn + (rnd() - 0.5) * wIn * 0.08, floorY, c.z * dIn + (rnd() - 0.5) * dIn * 0.3)
      mesh.rotation.y = (rnd() - 0.5) * 1.2
      group.add(mesh)
    }
  }
}

// ---------- 缸体 ----------

export interface TankScene {
  group: THREE.Group
  /** 砂面高度：鱼游动下界 */
  sandTop: number
  update(t: number, az: number): void
  dispose(): void
}

export function buildTank(theme: ThemeDef, uTime: { value: number }): TankScene {
  const { W, H, D, t, baseH } = TANK
  const { w: wIn, d: dIn, waterTop, yFloor } = TANK_IN
  const sandH = theme.sand.height
  const sandTop = yFloor + sandH
  const group = new THREE.Group()

  // ---- 灯光 ----
  const hemi = new THREE.HemisphereLight(theme.lights.hemiSky, theme.lights.hemiGround, theme.lights.hemiI)
  const key = new THREE.DirectionalLight(theme.lights.key, theme.lights.keyI)
  key.position.set(-0.7, 1.6, 1.0)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  const sc = key.shadow.camera
  sc.left = -0.75; sc.right = 0.75; sc.top = 0.75; sc.bottom = -0.75; sc.near = 0.1; sc.far = 4
  key.shadow.bias = -0.0005
  const fill = new THREE.PointLight(theme.lights.fill, theme.lights.fillI, 3, 2)
  fill.position.set(0, H / 2 + 0.25, 0)
  group.add(hemi, key, fill)

  // ---- 玻璃缸体：5 块有厚度的板（大面 = 玻璃面，窄面 = 玻璃边） ----
  const glassFace = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, transparent: true, opacity: theme.glass.faceOpacity,
    roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02,
    envMapIntensity: 1.5, depthWrite: false, fog: false,
  })
  const glassEdge = new THREE.MeshBasicMaterial({
    color: theme.glass.edge, transparent: true, opacity: theme.glass.edgeOpacity,
    depthWrite: false, fog: false, toneMapped: false,
  })
  // BoxGeometry 的 group 顺序固定：0:+x 1:-x 2:+y 3:-y 4:+z 5:-z
  const pane = (w: number, h: number, d: number, faceIdx: number[]): THREE.Mesh => {
    const mats = [0, 1, 2, 3, 4, 5].map(i => (faceIdx.includes(i) ? glassFace : glassEdge))
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats)
    m.renderOrder = 6
    return m
  }
  const bottom = pane(W, t, D, [2, 3])
  bottom.position.set(0, -H / 2 + t / 2, 0)
  const front = pane(W, H - t, t, [4, 5])
  front.position.set(0, t / 2, D / 2 - t / 2)
  const back = pane(W, H - t, t, [4, 5])
  back.position.set(0, t / 2, -D / 2 + t / 2)
  const left = pane(t, H - t, D - 2 * t, [0, 1])
  left.position.set(-W / 2 + t / 2, t / 2, 0)
  const right = pane(t, H - t, D - 2 * t, [0, 1])
  right.position.set(W / 2 - t / 2, t / 2, 0)
  group.add(bottom, front, back, left, right)

  // 前玻璃眩光
  const glare = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 2 * t, H - t),
    new THREE.MeshBasicMaterial({ map: glareTexture(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }),
  )
  glare.position.set(0, t / 2, D / 2 + 0.001)
  glare.renderOrder = 6
  group.add(glare)

  // ---- 底座（缸自己的垫板，不是桌子） ----
  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(W + 0.02, 0.012, D + 0.02),
    new THREE.MeshStandardMaterial({ color: '#111315', roughness: 0.9, metalness: 0 }),
  )
  pad.position.set(0, -H / 2 - 0.006, 0)
  const tray = new THREE.Mesh(
    new THREE.BoxGeometry(W + 0.07, 0.038, D + 0.07),
    new THREE.MeshStandardMaterial({ color: theme.base, roughness: 0.55, metalness: 0.1 }),
  )
  tray.position.set(0, -H / 2 - 0.031, 0)
  group.add(pad, tray)

  // ---- 接触阴影：唯一的"落地感"，不做房间 ----
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 1.7, D * 2.2),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.7, depthWrite: false, fog: false, toneMapped: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(0, -H / 2 - baseH - 0.004, 0)
  shadow.renderOrder = -1
  group.add(shadow)

  // ---- 水体 ----
  // 1) 内壁水色（BackSide）：只给"远处的内壁"上色，不盖住游在前面的鱼
  const waterGeo = new THREE.BoxGeometry(wIn, WATER_H, dIn)
  const waterInner = new THREE.Mesh(
    waterGeo,
    new THREE.MeshBasicMaterial({ map: waterGradientTexture(theme), side: THREE.BackSide, transparent: true, opacity: 0.92, depthWrite: false, fog: false }),
  )
  waterInner.position.set(0, yFloor + WATER_H / 2, 0)
  waterInner.renderOrder = 2
  group.add(waterInner)

  // 2) 前向水雾（FrontSide + 菲涅尔）：掠射角更实更亮，一眼看出"侧面是水"
  const waterFront = new THREE.Mesh(
    waterGeo,
    new THREE.ShaderMaterial({
      uniforms: {
        uTint: { value: new THREE.Color(theme.water.tint) },
        uRim: { value: new THREE.Color(theme.water.top).lerp(new THREE.Color('#ffffff'), 0.35) },
        uBase: { value: theme.water.tintAlpha },
        uRimAmt: { value: 0.35 },
      },
      vertexShader: /* glsl */`
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uTint;
        uniform vec3 uRim;
        uniform float uBase;
        uniform float uRimAmt;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
          gl_FragColor = vec4(mix(uTint, uRim, f), clamp(uBase + f * uRimAmt, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    }),
  )
  waterFront.position.copy(waterInner.position)
  waterFront.renderOrder = 4
  group.add(waterFront)

  // 3) 水面
  const rippleTex = rippleNormalTexture()
  rippleTex.repeat.set(2, 2)
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(wIn, dIn),
    new THREE.MeshPhysicalMaterial({
      color: theme.surface.color, transparent: true, opacity: theme.surface.opacity,
      roughness: 0.08, metalness: 0, normalMap: rippleTex, normalScale: new THREE.Vector2(0.45, 0.45),
      envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false, fog: false,
    }),
  )
  surface.rotation.x = -Math.PI / 2
  surface.position.set(0, waterTop, 0)
  surface.renderOrder = 5
  group.add(surface)

  // 4) 水线（弯月面）：水面与玻璃的交线
  const lineMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: false })
  const line = (w: number, x: number, z: number, ry: number): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.012), lineMat)
    m.position.set(x, waterTop, z)
    m.rotation.y = ry
    m.renderOrder = 5
    return m
  }
  group.add(
    line(wIn, 0, dIn / 2 - 0.001, 0),
    line(wIn, 0, -dIn / 2 + 0.001, 0),
    line(dIn, -wIn / 2 + 0.001, 0, Math.PI / 2),
    line(dIn, wIn / 2 - 0.001, 0, Math.PI / 2),
  )

  // ---- 底砂（有厚度，透过前玻璃能看到砂层剖面） ----
  const sandTex = sandTexture(theme.sand.top, theme.sand.bottom, hashStr(theme.id + ':sand'))
  sandTex.repeat.set(4, 3)
  const sandGeo = new THREE.BoxGeometry(wIn - 0.004, sandH, dIn - 0.004, 14, 1, 10)
  const sandPos = sandGeo.attributes.position
  const bump = (x: number, z: number) => Math.sin(x * 9 + 1.3) * 0.006 + Math.sin(x * 23.7 + z * 17.3) * 0.002
  for (let i = 0; i < sandPos.count; i++) {
    if (sandPos.getY(i) > 0) sandPos.setY(i, sandPos.getY(i) + bump(sandPos.getX(i), sandPos.getZ(i)))
  }
  sandGeo.computeVertexNormals()
  const sand = new THREE.Mesh(sandGeo, new THREE.MeshStandardMaterial({ map: sandTex, roughness: 0.98, metalness: 0 }))
  sand.position.set(0, yFloor + sandH / 2, 0)
  sand.receiveShadow = true
  group.add(sand)

  // ---- 焦散 ----
  const causticTex = causticsTexture(hashStr(theme.id + ':caus'))
  causticTex.repeat.set(5, 3)
  const caustics = new THREE.Mesh(
    new THREE.PlaneGeometry(wIn, dIn),
    new THREE.MeshBasicMaterial({ map: causticTex, transparent: true, opacity: theme.caustics, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  )
  caustics.rotation.x = -Math.PI / 2
  caustics.position.set(0, sandTop + 0.012, 0)
  caustics.renderOrder = 1
  group.add(caustics)

  // ---- 造景 ----
  for (const d of theme.decor) {
    if (d.kind === 'rock') group.add(makeRock(d, wIn, dIn, sandTop))
    else if (d.kind === 'wood') group.add(makeWood(d, wIn, dIn, sandTop))
    else if (d.kind === 'coral') group.add(makeCoral(d, wIn, dIn, sandTop))
    else if (d.kind === 'pebbles') group.add(makePebbles(d, wIn, dIn, sandTop, theme.id))
    else if (d.kind === 'leaf') group.add(makeLeaves(d, wIn, dIn, sandTop, theme.id))
  }

  // ---- 水草 ----
  buildPlants(theme, uTime, group, wIn, dIn, sandTop)

  // ---- 光柱（每帧朝向相机） ----
  const rayTex = rayTexture()
  const rays: { mesh: THREE.Mesh; phase: number; baseX: number }[] = []
  for (let i = 0; i < theme.lights.rays; i++) {
    const u = theme.lights.rays > 1 ? i / (theme.lights.rays - 1) : 0.5
    const bx = wIn * (0.16 + 0.68 * u - 0.5)
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.12 + i * 0.03, WATER_H * 0.92),
      new THREE.MeshBasicMaterial({ map: rayTex, color: theme.lights.rayColor, transparent: true, opacity: theme.lights.rayOpacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    )
    mesh.position.set(bx, yFloor + WATER_H * 0.48, 0)
    mesh.rotation.z = -0.12 + i * 0.03
    mesh.renderOrder = 3
    group.add(mesh)
    rays.push({ mesh, phase: i * 1.7, baseX: bx })
  }

  // ---- 悬浮微粒（视差，增强水深） ----
  const moteN = 180
  const motePos = new Float32Array(moteN * 3)
  const rnd = mulberry32(hashStr(theme.id + ':motes'))
  for (let i = 0; i < moteN; i++) {
    motePos[i * 3] = (rnd() - 0.5) * wIn * 0.95
    motePos[i * 3 + 1] = yFloor + rnd() * WATER_H * 0.95
    motePos[i * 3 + 2] = (rnd() - 0.5) * dIn * 0.9
  }
  const moteGeo = new THREE.BufferGeometry()
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3))
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({
    map: moteTexture(), size: 0.012, transparent: true, opacity: 0.42,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
  }))
  motes.renderOrder = 3
  group.add(motes)

  return {
    group,
    sandTop,
    update(t: number, az: number): void {
      causticTex.offset.x = t * 0.02
      causticTex.offset.y = t * 0.013
      ;(caustics.material as THREE.MeshBasicMaterial).opacity = theme.caustics * (0.75 + 0.25 * Math.sin(t * 1.4))
      for (const r of rays) {
        r.mesh.position.x = r.baseX + Math.sin(t * 0.25 + r.phase) * 0.03
        ;(r.mesh.material as THREE.MeshBasicMaterial).opacity = theme.lights.rayOpacity * (0.7 + 0.3 * Math.sin(t * 0.4 + r.phase))
        r.mesh.rotation.y = az
      }
      rippleTex.offset.x = t * 0.021
      rippleTex.offset.y = t * 0.013
      surface.position.y = waterTop + Math.sin(t * 1.6) * 0.003
      motes.position.y = Math.sin(t * 0.18) * 0.012
      motes.position.x = Math.sin(t * 0.11 + 1.7) * 0.01
    },
    dispose(): void {
      group.traverse(o => {
        const inst = o as THREE.InstancedMesh
        if (inst.isInstancedMesh) inst.dispose()
        const light = o as THREE.DirectionalLight
        if (light.isLight && light.shadow) light.shadow.dispose()
        const m = o as THREE.Mesh
        if (m.geometry) m.geometry.dispose()
        const mat = (m as THREE.Mesh).material
        if (mat) {
          const arr = Array.isArray(mat) ? mat : [mat]
          for (const mm of arr) {
            const anym = mm as THREE.Material & { map?: THREE.Texture; normalMap?: THREE.Texture }
            anym.map?.dispose()
            anym.normalMap?.dispose()
            mm.dispose()
          }
        }
      })
      group.clear()
    },
  }
}
