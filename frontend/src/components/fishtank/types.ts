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

export type PlantKind = 'blade' | 'stem' | 'kelp' | 'carpet'

export interface PlantCluster {
  x: number
  z: number
  n: number
  /** 叶片高度区间（世界单位） */
  h: [number, number]
  spread?: number
}

export type DecorItem =
  | { kind: 'rock'; x: number; z: number; r: number; squash: number; color: string }
  | { kind: 'wood'; x: number; z: number; scale: number; branches: number }
  | { kind: 'coral'; x: number; z: number; scale: number; color: string }
  | { kind: 'pebbles'; n: number; spread: number; colors: string[]; size: [number, number] }
  | { kind: 'leaf'; n: number; colors: string[] }

export interface ThemeDef {
  id: TankStyle
  water: { top: string; mid: string; bottom: string; tint: string; tintAlpha: number }
  surface: { color: string; opacity: number }
  sand: { top: string; bottom: string; height: number }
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
  plants: { kind: PlantKind; colors: string[]; clusters: PlantCluster[] }
  decor: DecorItem[]
  bubbles: { rate: number; size: number }
}

export const THEMES: Record<TankStyle, ThemeDef> = {
  classic: {
    id: 'classic',
    water: { top: '#a9d6ea', mid: '#5a9fc2', bottom: '#1d4f6b', tint: '#7fc4de', tintAlpha: 0.10 },
    surface: { color: '#dff4ff', opacity: 0.32 },
    sand: { top: '#eadcba', bottom: '#b39c72', height: 0.09 },
    glass: { edge: '#d6f2ea', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#1b1e22',
    lights: {
      key: '#fff6e6', keyI: 1.5, hemiSky: '#dff2ff', hemiGround: '#24404f', hemiI: 0.9,
      fill: '#9fd6ff', fillI: 0.6, exposure: 1.10, rays: 3, rayColor: '#fff8e6', rayOpacity: 0.14,
    },
    caustics: 0.26,
    plants: {
      kind: 'blade',
      colors: ['#3a8f47', '#4fa45e', '#2a7a3f'],
      clusters: [
        { x: -0.3, z: -0.2, n: 5, h: [0.28, 0.6] },
        { x: -0.18, z: 0.12, n: 4, h: [0.2, 0.45] },
      ],
    },
    decor: [
      { kind: 'rock', x: 0.34, z: -0.1, r: 0.055, squash: 0.7, color: '#8e979c' },
      { kind: 'rock', x: 0.23, z: 0.16, r: 0.032, squash: 0.7, color: '#8e979c' },
      { kind: 'wood', x: -0.05, z: 0, scale: 0.5, branches: 0 },
      { kind: 'pebbles', n: 26, spread: 0.9, colors: ['#b8b2a4', '#8f8a80', '#d8d2c4'], size: [0.008, 0.018] },
    ],
    bubbles: { rate: 1.2, size: 1 },
  },
  eco: {
    id: 'eco',
    water: { top: '#b5d2b8', mid: '#5a8f73', bottom: '#1b4636', tint: '#8fc0a0', tintAlpha: 0.12 },
    surface: { color: '#e2f6e6', opacity: 0.3 },
    sand: { top: '#5e4b38', bottom: '#2e241a', height: 0.11 },
    glass: { edge: '#d8f0e2', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#171a17',
    lights: {
      key: '#fff2d0', keyI: 1.6, hemiSky: '#e6f7e6', hemiGround: '#1f3a2c', hemiI: 0.9,
      fill: '#b8e6c0', fillI: 0.6, exposure: 1.08, rays: 3, rayColor: '#fff3cf', rayOpacity: 0.16,
    },
    caustics: 0.2,
    plants: {
      kind: 'stem',
      colors: ['#2a7a3f', '#3f9351', '#63b463', '#a5523a', '#c96f4a'],
      clusters: [
        { x: -0.36, z: -0.25, n: 6, h: [0.35, 0.7] },
        { x: -0.22, z: 0.2, n: 5, h: [0.25, 0.55] },
        { x: 0.38, z: -0.2, n: 6, h: [0.3, 0.65] },
        { x: 0.3, z: 0.25, n: 4, h: [0.2, 0.4] },
      ],
    },
    decor: [
      { kind: 'wood', x: 0.08, z: 0, scale: 0.75, branches: 3 },
      { kind: 'rock', x: -0.34, z: 0.1, r: 0.05, squash: 0.8, color: '#5c636b' },
      { kind: 'rock', x: 0.4, z: 0.15, r: 0.045, squash: 0.8, color: '#5c636b' },
    ],
    bubbles: { rate: 1.5, size: 1 },
  },
  sea: {
    id: 'sea',
    water: { top: '#7fc0de', mid: '#22709c', bottom: '#063049', tint: '#4fa8d8', tintAlpha: 0.16 },
    surface: { color: '#d6f2ff', opacity: 0.34 },
    sand: { top: '#efe8d8', bottom: '#c8bca2', height: 0.08 },
    glass: { edge: '#cdeef2', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#101820',
    lights: {
      key: '#e8fbff', keyI: 1.7, hemiSky: '#d6f2ff', hemiGround: '#0a2a3c', hemiI: 0.9,
      fill: '#8fd8ff', fillI: 0.7, exposure: 1.12, rays: 4, rayColor: '#d6f6ff', rayOpacity: 0.2,
    },
    caustics: 0.32,
    plants: {
      kind: 'kelp',
      colors: ['#6b4f80', '#4f8070', '#80606c', '#3f8f7a'],
      clusters: [
        { x: -0.34, z: -0.2, n: 3, h: [0.35, 0.6] },
        { x: -0.26, z: 0.15, n: 2, h: [0.25, 0.45] },
      ],
    },
    decor: [
      { kind: 'coral', x: 0.3, z: -0.1, scale: 0.9, color: '#e87a9a' },
      { kind: 'coral', x: 0.4, z: 0.15, scale: 0.65, color: '#9a6fd0' },
      { kind: 'coral', x: 0.12, z: 0.2, scale: 0.5, color: '#f0a04a' },
      { kind: 'rock', x: -0.3, z: 0, r: 0.05, squash: 0.7, color: '#c2baa8' },
      { kind: 'pebbles', n: 18, spread: 0.9, colors: ['#ffffff', '#e8e2d2', '#d0c8b4'], size: [0.006, 0.014] },
    ],
    bubbles: { rate: 2.0, size: 1.1 },
  },
  blackwater: {
    id: 'blackwater',
    water: { top: '#c79a5e', mid: '#7a4f26', bottom: '#2a1808', tint: '#a8703a', tintAlpha: 0.2 },
    surface: { color: '#f2d8a8', opacity: 0.26 },
    sand: { top: '#4a3a2a', bottom: '#221810', height: 0.07 },
    glass: { edge: '#e6e2c8', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#1a1410',
    lights: {
      key: '#ffd9a0', keyI: 1.1, hemiSky: '#f2d8a8', hemiGround: '#2a1808', hemiI: 0.8,
      fill: '#ffb060', fillI: 0.4, exposure: 1.0, rays: 2, rayColor: '#ffe2b0', rayOpacity: 0.1,
    },
    caustics: 0.1,
    plants: {
      kind: 'blade',
      colors: ['#4a6b2f', '#6b7a35', '#8a5a2a'],
      clusters: [
        { x: -0.38, z: -0.15, n: 4, h: [0.2, 0.4] },
        { x: 0.36, z: 0.1, n: 3, h: [0.15, 0.3] },
      ],
    },
    decor: [
      { kind: 'wood', x: -0.05, z: 0, scale: 0.95, branches: 4 },
      { kind: 'leaf', n: 14, colors: ['#8a5a2a', '#6b4420', '#a8703a'] },
      { kind: 'rock', x: 0.3, z: -0.15, r: 0.045, squash: 0.75, color: '#4a4038' },
    ],
    bubbles: { rate: 0.5, size: 0.9 },
  },
  iwagumi: {
    id: 'iwagumi',
    water: { top: '#c2e6f2', mid: '#7fb8cf', bottom: '#3a7a96', tint: '#a8d8ea', tintAlpha: 0.08 },
    surface: { color: '#eaf8ff', opacity: 0.3 },
    sand: { top: '#f2efe6', bottom: '#cfc9b8', height: 0.08 },
    glass: { edge: '#dff5ef', edgeOpacity: 0.55, faceOpacity: 0.06 },
    base: '#1c1f22',
    lights: {
      key: '#ffffff', keyI: 1.7, hemiSky: '#eaf8ff', hemiGround: '#3a5a66', hemiI: 0.95,
      fill: '#c8f0ff', fillI: 0.6, exposure: 1.15, rays: 3, rayColor: '#ffffff', rayOpacity: 0.12,
    },
    caustics: 0.28,
    plants: {
      kind: 'carpet',
      colors: ['#5aa84a', '#3f8f3f', '#7cc06a'],
      clusters: [{ x: 0, z: 0, n: 240, h: [0.03, 0.07], spread: 0.95 }],
    },
    decor: [
      { kind: 'rock', x: 0.12, z: -0.05, r: 0.11, squash: 1.15, color: '#6b7278' },
      { kind: 'rock', x: -0.16, z: 0.05, r: 0.075, squash: 0.9, color: '#6b7278' },
      { kind: 'rock', x: -0.3, z: -0.1, r: 0.05, squash: 0.7, color: '#6b7278' },
      { kind: 'pebbles', n: 12, spread: 0.9, colors: ['#8a9096', '#6b7278', '#a8aeb4'], size: [0.008, 0.016] },
    ],
    bubbles: { rate: 0.8, size: 1 },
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
}

/** 读取 widget 数据时统一走这里：非法字段兜底，兼容旧数据 */
export function normalizeWidgetData(raw: Partial<FishTankWidgetData> | null | undefined): {
  tankStyle: TankStyle
  fish: FishConfig[]
  lastFed: number
} {
  const tankStyle = TANK_STYLE_ORDER.includes(raw?.tankStyle as TankStyle) ? (raw!.tankStyle as TankStyle) : 'classic'
  const fish = (Array.isArray(raw?.fish) ? raw!.fish : [])
    .filter((f): f is FishConfig => !!f && typeof f.id === 'string' && SPECIES_LIST.includes(f.species))
    .slice(0, MAX_FISH)
    .map(f => ({ id: f.id, species: f.species, size: clamp(Number(f.size) || 1, 0.85, 1.15) }))
  return { tankStyle, fish, lastFed: Number(raw?.lastFed) || 0 }
}

/** 由 lastFed 推算当前饥饿度（0~1），供 UI 显示 */
export function hungerFromLastFed(lastFed: number): number {
  if (!lastFed) return 1
  return clamp((Date.now() - lastFed) / 1000 / HUNGER_S, 0, 1)
}
