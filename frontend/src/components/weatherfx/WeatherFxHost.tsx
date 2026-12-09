// 天气特效宿主：读取 weatherfx 记录 → 自动定位 → 拉天气 → 渲染全屏特效层
// 不渲染任何卡片；开关在「添加组件」弹窗里，这里只负责"开了就铺特效"
import { useEffect, useMemo, useRef, useState } from 'react'
import { weather as weatherApi, type WeatherData } from '../../api'
import { WeatherFxEngine } from './fxEngine'
import { WeatherFxLayer } from './WeatherFxLayer'
import { effectFromWeather, normalizeFxWidget, type FxCity, type WeatherFxWidgetData } from './types'

interface Props {
  widget: WeatherFxWidgetData
  onUpdate: (patch: Partial<WeatherFxWidgetData>) => void
  /** 自动定位（浏览器定位 → IP 定位兜底），由 App 提供 */
  onRelocate: () => Promise<FxCity | null>
  /** 外部（「添加组件」设置项）触发一键清除时递增 */
  clearSignal: number
}

export function WeatherFxHost({ widget, onUpdate, onRelocate, clearSignal }: Props) {
  const { enabled, accumulate, city } = useMemo(() => normalizeFxWidget(widget), [widget])
  const [data, setData] = useState<WeatherData | null>(null)
  const [locating, setLocating] = useState(false)
  const engineRef = useRef<WeatherFxEngine | null>(null)
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate

  // 开启但还没有城市：自动定位一次
  useEffect(() => {
    if (!enabled || city || locating) return
    let alive = true
    setLocating(true)
    onRelocate()
      .then((loc) => { if (alive && loc) onUpdateRef.current({ city: loc }) })
      .finally(() => { if (alive) setLocating(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, city])

  // 天气：30 分钟轮询，回到前台立即刷新
  useEffect(() => {
    if (!enabled || !city) return
    let alive = true
    const load = () => {
      weatherApi.get(city.lat, city.lon)
        .then((d) => { if (alive) setData(d) })
        .catch(() => {})
    }
    load()
    const timer = setInterval(load, 30 * 60 * 1000)
    const onVis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVis) }
  }, [enabled, city?.lat, city?.lon])

  const spec = useMemo(() => (data ? effectFromWeather(data.code, data.isDay) : null), [data?.code, data?.isDay])

  if (!enabled || !spec) return null
  return (
    <WeatherFxLayer spec={spec} wind={data?.wind ?? 0} accumulate={accumulate}
      clearSignal={clearSignal} engineRef={engineRef} />
  )
}
