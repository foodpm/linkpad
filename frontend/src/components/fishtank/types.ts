// 仿真鱼缸：共享类型 / 造景主题表 / 纯工具函数
// 不 import three —— 设置面板与 2D 缩略图可以直接用，不会把 three.js 拉进主 chunk

export type TankStyle = 'classic' | 'eco' | 'sea' | 'blackwater' | 'iwagumi'
export type FishSpecies = 'koi' | 'goldfish' | 'guppy' | 'angelfish' | 'zebrafish' | 'betta' | 'clownfish' | 'neon'

export interface FishConfig {
  id: string
  species: FishSpecies
  /** 0.85-1.15 体型缩放 */
  size?: number
}

export const MAX_FISH = 12
/** 饥饿度 0→1 需要 3 小时 */
export const HUNGER_S = 3 * 3600

export const TANK_STYLE_ORDER: TankStyle[] = ['classic', 'eco', 'sea', 'blackwater', 'iwagumi']
export const TANK_STYLE_NAMES: Record<TankStyle, string> = {
  classic: '经典玻璃缸',
  eco: '生态草缸',
  sea: '海水缸',
  blackwater: '黑水沉木',
  iwagumi: '侘寂石组',
}

export const SPECIES_LIST: FishSpecies[] = ['koi', 'goldfish', 'guppy', 'angelfish', 'zebrafish', 'betta', 'clownfish', 'neon']
export const SPECIES_NAMES: Record<FishSpecies, string> = {
  koi: '锦鲤',
  goldfish: '金鱼',
  guppy: '孔雀鱼',
  angelfish: '神仙鱼',
  zebrafish: '斑马鱼',
  betta: '斗鱼',
  clownfish: '小丑鱼',
  neon: '霓虹灯鱼',
}

// ---------- 工具 ----------

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

// ---------- 造景主题 ----------
// x / z 为缸内归一化坐标：实际位置 = x * 内宽、z * 内深（-0.5 ~ 0.5）

export type PlantKind = 'blade' | 'stem' | 'kelp' | 'carpet' | 'broad' | 'bonsai'

export interface PlantCluster {
  x: number
  z: number
  n: number
  /** 高度区间（世界单位） */
  h: [number, number]
  spread?: number
  /** 相对砂面的抬升（bonsai 挂在沉木上用） */
  y?: number
  /** 叶片宽度区间（broad 用） */
  w?: [number, number]
}

export type RockShape = 'round' | 'jagged'

export type DecorItem =
  | { kind: 'rock'; x: number; z: number; r: number; squash: number; color: string; shape?: RockShape; tilt?: number }
  | { kind: 'wood'; x: number; z: number; scale: number; branches: number; trunk?: boolean; color?: string }
  | { kind: 'coral'; x: number; z: number; scale: number; color: string }
  | { kind: 'pebbles'; n: number; spread: number; colors: string[]; size: [number, number] }
  | { kind: 'leaf'; n: number; colors: string[] }
  | { kind: 'moss'; x: number; z: number; r: number; color?: string }

export interface PlantGroup {
  kind: PlantKind
  colors: string[]
  clusters: PlantCluster[]
}

export interface ThemeDef {
  id: TankStyle
  water: { top: string; mid: string; bottom: string; tint: string; tintAlpha: number }
  surface: { color: string; opacity: number }
  /** ripple：砂面波纹（amp 幅度 / freq 频率），让白砂有被水流冲出的纹理 */
  sand: { top: string; bottom: string; height: number; ripple?: { amp: number; freq: number } }
  glass: { edge: string; edgeOpacity: number; faceOpacity: number }
  base: string
  lights: {
    key: string; keyI: number
    hemiSky: string; hemiGround: string; hemiI: number
    fill: string; fillI: number
    exposure: number
    rays: number; rayColor: string; rayOpacity: number
  }
  caustics: number
  plants: PlantGroup[]
  decor: DecorItem[]
  bubbles: { rate: number; size: number }
  /** 氧气泵（气石）位置 */
  pump: { x: number; z: number }
}

export const THEMES: Record<TankStyle, ThemeDef> = {
  // 参考：立方缸 · 浅砂 · 灰石 + 沉木盆景 + 橙色细叶树 + 绿茎草 + 莫丝球
  classic: {
    id: 'classic',
    water: { top: '#cfeaf0', mid: '#8fc4d4', bottom: '#3f7f96', tint: '#a8d8e4', tintAlpha: 0.08 },
    surface: { color: '#eaf8ff', opacity: 0.3 },
    sand: { top: '#f0e6cc', bottom: '#c9b88e', height: 0.09, ripple: { amp: 0.004, freq: 14 } },
    glass: { edge: '#d6f2ea', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#1b1e22',
    lights: {
      key: '#fff6e6', keyI: 1.6, hemiSky: '#dff2ff', hemiGround: '#24404f', hemiI: 0.9,
      fill: '#9fd6ff', fillI: 0.6, exposure: 1.12, rays: 3, rayColor: '#fff8e6', rayOpacity: 0.16,
    },
    caustics: 0.16,
    plants: [
      {
        kind: 'bonsai',
        colors: ['#f0a868', '#e88a4a', '#f6c089'],
        clusters: [{ x: 0.17, z: -0.05, n: 1, h: [0.2, 0.22], y: 0.3 }],
      },
      {
        kind: 'stem',
        colors: ['#3f9351', '#63b463', '#2a7a3f', '#7cc06a'],
        clusters: [
          { x: -0.32, z: -0.1, n: 7, h: [0.25, 0.55] },
          { x: -0.2, z: 0.16, n: 5, h: [0.18, 0.4] },
        ],
      },
    ],
    decor: [
      { kind: 'rock', x: 0.14, z: -0.05, r: 0.13, squash: 1.05, color: '#6f777d' },
      { kind: 'rock', x: 0.34, z: 0.2, r: 0.05, squash: 0.8, color: '#6f777d' },
      { kind: 'wood', x: 0.06, z: -0.05, scale: 0.85, branches: 3, color: '#6b4a2e' },
      { kind: 'moss', x: -0.04, z: 0.3, r: 0.05 },
      { kind: 'moss', x: 0.3, z: 0.33, r: 0.034 },
      { kind: 'pebbles', n: 14, spread: 0.9, colors: ['#b8b2a4', '#8f8a80', '#d8d2c4'], size: [0.008, 0.018] },
    ],
    bubbles: { rate: 0.6, size: 1 },
    pump: { x: -0.4, z: -0.38 },
  },
  // 参考：岩壁 + 沉木 + 莫丝 + 草坪 + 茎草，亮蓝水体与强光柱
  eco: {
    id: 'eco',
    water: { top: '#9fd8f0', mid: '#3f95c8', bottom: '#0f4a72', tint: '#5fb4e0', tintAlpha: 0.12 },
    surface: { color: '#dff4ff', opacity: 0.32 },
    sand: { top: '#f2e6c2', bottom: '#c9b082', height: 0.09, ripple: { amp: 0.003, freq: 12 } },
    glass: { edge: '#d8f0e2', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#171a17',
    lights: {
      key: '#fff4d8', keyI: 1.7, hemiSky: '#e6f7ff', hemiGround: '#1f3a4c', hemiI: 0.95,
      fill: '#a8dcf0', fillI: 0.7, exposure: 1.12, rays: 4, rayColor: '#fff6d8', rayOpacity: 0.22,
    },
    caustics: 0.18,
    plants: [
      {
        kind: 'stem',
        colors: ['#2a7a3f', '#3f9351', '#63b463', '#a5523a', '#c96f4a'],
        clusters: [
          { x: -0.4, z: 0.26, n: 6, h: [0.2, 0.45] },
          { x: 0.38, z: -0.16, n: 7, h: [0.3, 0.65] },
          { x: 0.3, z: 0.22, n: 5, h: [0.18, 0.4] },
        ],
      },
      {
        kind: 'carpet',
        colors: ['#5aa84a', '#3f8f3f', '#7cc06a'],
        clusters: [{ x: 0, z: 0, n: 210, h: [0.025, 0.06], spread: 0.95 }],
      },
      {
        kind: 'broad',
        colors: ['#2f8a45', '#3fa055', '#57b468'],
        clusters: [{ x: 0.42, z: 0.04, n: 5, h: [0.14, 0.24], w: [0.03, 0.045] }],
      },
    ],
    decor: [
      { kind: 'rock', x: -0.3, z: -0.1, r: 0.2, squash: 1.5, color: '#5a6268', shape: 'jagged', tilt: 0.15 },
      { kind: 'rock', x: -0.1, z: 0.1, r: 0.11, squash: 1.1, color: '#646c72', shape: 'jagged' },
      { kind: 'wood', x: 0.1, z: 0, scale: 0.9, branches: 4 },
      { kind: 'moss', x: 0.05, z: 0.28, r: 0.06 },
      { kind: 'moss', x: 0.25, z: 0.3, r: 0.04 },
      { kind: 'moss', x: -0.05, z: -0.26, r: 0.05 },
      { kind: 'pebbles', n: 16, spread: 0.9, colors: ['#8a9096', '#6b7278', '#a8aeb4'], size: [0.008, 0.018] },
    ],
    bubbles: { rate: 0.8, size: 1 },
    pump: { x: 0.4, z: -0.4 },
  },
  sea: {
    id: 'sea',
    water: { top: '#7fc0de', mid: '#22709c', bottom: '#063049', tint: '#4fa8d8', tintAlpha: 0.16 },
    surface: { color: '#d6f2ff', opacity: 0.34 },
    sand: { top: '#efe8d8', bottom: '#c8bca2', height: 0.08, ripple: { amp: 0.003, freq: 10 } },
    glass: { edge: '#cdeef2', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#101820',
    lights: {
      key: '#e8fbff', keyI: 1.7, hemiSky: '#d6f2ff', hemiGround: '#0a2a3c', hemiI: 0.9,
      fill: '#8fd8ff', fillI: 0.7, exposure: 1.12, rays: 4, rayColor: '#d6f6ff', rayOpacity: 0.2,
    },
    caustics: 0.22,
    plants: [
      {
        kind: 'kelp',
        colors: ['#6b4f80', '#4f8070', '#80606c', '#3f8f7a'],
        clusters: [
          { x: -0.34, z: -0.2, n: 3, h: [0.35, 0.6] },
          { x: -0.26, z: 0.15, n: 2, h: [0.25, 0.45] },
        ],
      },
    ],
    decor: [
      { kind: 'coral', x: 0.3, z: -0.1, scale: 0.9, color: '#e87a9a' },
      { kind: 'coral', x: 0.4, z: 0.15, scale: 0.65, color: '#9a6fd0' },
      { kind: 'coral', x: 0.12, z: 0.2, scale: 0.5, color: '#f0a04a' },
      { kind: 'rock', x: -0.3, z: 0, r: 0.05, squash: 0.7, color: '#c2baa8' },
      { kind: 'pebbles', n: 18, spread: 0.9, colors: ['#ffffff', '#e8e2d2', '#d0c8b4'], size: [0.006, 0.014] },
    ],
    bubbles: { rate: 1.0, size: 1.1 },
    pump: { x: -0.4, z: -0.38 },
  },
  // 参考：深蓝水体 · 巨型红褐沉木 · 宽叶水草 · 红砂
  blackwater: {
    id: 'blackwater',
    water: { top: '#3f6f9a', mid: '#143a5e', bottom: '#050d1a', tint: '#1c4a70', tintAlpha: 0.18 },
    surface: { color: '#bcdcf0', opacity: 0.28 },
    sand: { top: '#b5765a', bottom: '#6e3f2c', height: 0.08, ripple: { amp: 0.003, freq: 10 } },
    glass: { edge: '#dce8ee', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#14100c',
    lights: {
      key: '#ffe8c8', keyI: 1.3, hemiSky: '#8fb8d8', hemiGround: '#0a1520', hemiI: 0.7,
      fill: '#6fa8d8', fillI: 0.5, exposure: 1.05, rays: 3, rayColor: '#cfe8ff', rayOpacity: 0.16,
    },
    caustics: 0.16,
    plants: [
      {
        kind: 'broad',
        colors: ['#2f8a45', '#3fa055', '#57b468'],
        clusters: [
          { x: -0.36, z: -0.1, n: 7, h: [0.2, 0.38], w: [0.035, 0.055] },
          { x: -0.3, z: 0.2, n: 5, h: [0.14, 0.26], w: [0.03, 0.045] },
          { x: -0.42, z: 0.05, n: 4, h: [0.1, 0.2], w: [0.025, 0.04] },
        ],
      },
      {
        kind: 'blade',
        colors: ['#4a6b2f', '#6b7a35', '#8a5a2a'],
        clusters: [{ x: 0.36, z: 0.1, n: 5, h: [0.1, 0.2] }],
      },
    ],
    decor: [
      { kind: 'wood', x: -0.05, z: -0.05, scale: 1.15, branches: 5, trunk: true, color: '#8a4a2c' },
      { kind: 'rock', x: 0.3, z: 0.2, r: 0.06, squash: 0.8, color: '#4a4038' },
      { kind: 'leaf', n: 12, colors: ['#8a5a2a', '#6b4420', '#a8703a'] },
    ],
    bubbles: { rate: 0.4, size: 0.9 },
    pump: { x: 0.38, z: -0.38 },
  },
  // 参考：黑背景 · 嶙峋青龙石 · 白色波纹砂 · 左侧气泡柱
  iwagumi: {
    id: 'iwagumi',
    water: { top: '#2a4a5e', mid: '#0e2430', bottom: '#020608', tint: '#12303c', tintAlpha: 0.2 },
    surface: { color: '#a8c8d8', opacity: 0.26 },
    sand: { top: '#f4f2ea', bottom: '#cfcabb', height: 0.09, ripple: { amp: 0.008, freq: 22 } },
    glass: { edge: '#dff5ef', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#1c1f22',
    lights: {
      key: '#ffffff', keyI: 1.6, hemiSky: '#9fc4d8', hemiGround: '#0a1418', hemiI: 0.6,
      fill: '#7fb8d8', fillI: 0.5, exposure: 1.1, rays: 2, rayColor: '#dff2ff', rayOpacity: 0.14,
    },
    caustics: 0.14,
    plants: [
      {
        kind: 'blade',
        colors: ['#4a8f3a', '#5aa84a', '#3f7a35'],
        clusters: [{ x: 0.14, z: 0.22, n: 8, h: [0.06, 0.12] }],
      },
    ],
    decor: [
      { kind: 'rock', x: 0.02, z: -0.05, r: 0.19, squash: 1.6, color: '#3a4046', shape: 'jagged', tilt: 0.2 },
      { kind: 'rock', x: -0.2, z: 0.1, r: 0.09, squash: 1.2, color: '#454c52', shape: 'jagged', tilt: -0.2 },
      { kind: 'rock', x: 0.24, z: 0.12, r: 0.07, squash: 1.0, color: '#454c52', shape: 'jagged' },
      { kind: 'pebbles', n: 12, spread: 0.9, colors: ['#3a4046', '#454c52', '#2c3238'], size: [0.008, 0.016] },
    ],
    bubbles: { rate: 0.4, size: 1 },
    pump: { x: -0.38, z: -0.3 },
  },
}

// ---------- widget 数据 ----------

export interface FishTankWidgetData {
  id: string
  type: 'fishtank'
  name?: string
  category_id?: string
  /** 固定 3（1 列宽 × 3 行），不可调整 */
  height?: number
  inFrequent?: boolean
  tankStyle?: TankStyle
  fish?: FishConfig[]
  /** 上次喂食时间戳，驱动饥饿度 */
  lastFed?: number
  /** 视角锁定：true 时不再自动回正，保持 viewAz / viewEl */
  viewLocked?: boolean
  viewAz?: number
  viewEl?: number
}

export interface NormalizedTankData {
  tankStyle: TankStyle
  fish: FishConfig[]
  lastFed: number
  viewLocked: boolean
  viewAz: number
  viewEl: number
}

/** 读取 widget 数据时统一走这里：非法字段兜底，兼容旧数据 */
export function normalizeWidgetData(raw: Partial<FishTankWidgetData> | null | undefined): NormalizedTankData {
  const tankStyle = TANK_STYLE_ORDER.includes(raw?.tankStyle as TankStyle) ? (raw!.tankStyle as TankStyle) : 'classic'
  const fish = (Array.isArray(raw?.fish) ? raw!.fish : [])
    .filter((f): f is FishConfig => !!f && typeof f.id === 'string' && SPECIES_LIST.includes(f.species))
    .slice(0, MAX_FISH)
    .map(f => ({ id: f.id, species: f.species, size: clamp(Number(f.size) || 1, 0.85, 1.15) }))
  const az = Number(raw?.viewAz), el = Number(raw?.viewEl)
  return {
    tankStyle,
    fish,
    lastFed: Number(raw?.lastFed) || 0,
    viewLocked: !!raw?.viewLocked && Number.isFinite(az) && Number.isFinite(el),
    viewAz: Number.isFinite(az) ? az : 0,
    viewEl: Number.isFinite(el) ? el : 0,
  }
}

/** 由 lastFed 推算当前饥饿度（0~1），供 UI 显示 */
export function hungerFromLastFed(lastFed: number): number {
  if (!lastFed) return 1
  return clamp((Date.now() - lastFed) / 1000 / HUNGER_S, 0, 1)
}
