// 天气特效组件：特效类型 / 天气码映射 / widget 数据（不依赖 React 与 canvas）

export type FxKind = 'sun' | 'stars' | 'cloud' | 'fog' | 'rain' | 'storm' | 'snow' | 'hail'

export interface FxSpec {
  kind: FxKind
  /** 强度 0~1（雨量 / 雪量 / 云量 / 光照强度） */
  intensity: number
  /** 额外叠加的云量 0~1（少云时阳光 + 薄云） */
  clouds?: number
}

/** 特效中文名（i18n key） */
export const FX_KIND_NAMES: Record<FxKind, string> = {
  sun: '晴 · 阳光',
  stars: '晴夜 · 星空',
  cloud: '阴 · 云层',
  fog: '雾',
  rain: '雨',
  storm: '雷暴',
  snow: '雪',
  hail: '冰雹',
}

/** 会在浏览器底部积攒的特效 */
export const ACCUMULATES: Record<FxKind, boolean> = {
  sun: false, stars: false, cloud: false, fog: false, rain: true, storm: true, snow: true, hail: true,
}

export interface FxCity {
  name: string
  lat: number
  lon: number
}

export interface WeatherFxWidgetData {
  id: string
  type: 'weatherfx'
  name?: string
  category_id?: string
  /** 固定 3（1 列宽 × 3 行） */
  height?: number
  inFrequent?: boolean
  /** 特效总开关 */
  enabled?: boolean
  /** 是否让雨/雪/冰雹在底部积攒 */
  accumulate?: boolean
  city?: FxCity
}

/** WMO weather_code（Open-Meteo）→ 特效 */
export function effectFromWeather(code: number, isDay: boolean): FxSpec {
  // 雷暴伴冰雹
  if (code === 96) return { kind: 'hail', intensity: 0.7 }
  if (code === 99) return { kind: 'hail', intensity: 1 }
  if (code >= 95) return { kind: 'storm', intensity: code === 95 ? 0.8 : 1 }
  // 雪
  if (code === 77) return { kind: 'snow', intensity: 0.5 }
  if (code === 71 || code === 85) return { kind: 'snow', intensity: 0.45 }
  if (code === 73) return { kind: 'snow', intensity: 0.7 }
  if (code === 75 || code === 86) return { kind: 'snow', intensity: 1 }
  // 雨（毛毛雨 / 小雨 / 中雨 / 大雨 / 冻雨）
  if (code >= 51 && code <= 57) return { kind: 'rain', intensity: 0.3 }
  if (code === 61 || code === 66 || code === 80) return { kind: 'rain', intensity: 0.45 }
  if (code === 63 || code === 81) return { kind: 'rain', intensity: 0.7 }
  if (code === 65 || code === 67 || code === 82) return { kind: 'rain', intensity: 1 }
  // 雾
  if (code === 45 || code === 48) return { kind: 'fog', intensity: code === 48 ? 1 : 0.7 }
  // 云
  if (code === 3) return { kind: 'cloud', intensity: 1 }
  if (code === 2) return isDay ? { kind: 'sun', intensity: 0.6, clouds: 0.5 } : { kind: 'stars', intensity: 0.6, clouds: 0.4 }
  // 晴
  if (code === 0 || code === 1) {
    return isDay ? { kind: 'sun', intensity: code === 0 ? 1 : 0.78 } : { kind: 'stars', intensity: 1 }
  }
  return isDay ? { kind: 'cloud', intensity: 0.4 } : { kind: 'stars', intensity: 0.6 }
}

/** 读取 widget 数据时统一走这里 */
export function normalizeFxWidget(raw: Partial<WeatherFxWidgetData> | null | undefined): {
  enabled: boolean
  accumulate: boolean
  city: FxCity | null
} {
  const c = raw?.city
  const city = c && Number.isFinite(c.lat) && Number.isFinite(c.lon)
    ? { name: String(c.name || '当前位置'), lat: c.lat, lon: c.lon }
    : null
  return {
    enabled: raw?.enabled !== false,
    accumulate: raw?.accumulate !== false,
    city,
  }
}
