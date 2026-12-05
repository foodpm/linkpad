// 天气特效组件卡片：开关 + 定位天气 + 积攒控制
// 打开后按定位到的天气在全屏渲染特效（阳光 / 云 / 雾 / 雨 / 雷暴 / 雪 / 冰雹）
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CloudSun, Eraser, Loader2, MapPin, Pause, Play, X } from 'lucide-react'
import { useT } from '../../i18n'
import { weather as weatherApi, type WeatherData } from '../../api'
import { WeatherFxEngine } from './fxEngine'
import { WeatherFxLayer } from './WeatherFxLayer'
import { ACCUMULATES, FX_KIND_NAMES, effectFromWeather, normalizeFxWidget, type FxCity, type WeatherFxWidgetData } from './types'

interface CardProps {
  widget: WeatherFxWidgetData
  onUpdate: (patch: Partial<WeatherFxWidgetData>) => void
  /** 自动定位（浏览器定位 → IP 定位兜底），由 App 提供 */
  onRelocate: () => Promise<FxCity | null>
  onRemove: () => void
  onContextMenu?: (e: React.MouseEvent) => void
}

export function WeatherFxWidgetCard({ widget, onUpdate, onRelocate, onRemove, onContextMenu }: CardProps) {
  const t = useT()
  const { enabled, accumulate, city } = useMemo(() => normalizeFxWidget(widget), [widget])
  const [data, setData] = useState<WeatherData | null>(null)
  const [loading, setLoading] = useState(false)
  const [locating, setLocating] = useState(false)
  const [clearSignal, setClearSignal] = useState(0)
  const engineRef = useRef<WeatherFxEngine | null>(null)
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate

  // 没有城市就自动定位一次
  useEffect(() => {
    if (city || locating) return
    let alive = true
    setLocating(true)
    onRelocate()
      .then((loc) => { if (alive && loc) onUpdateRef.current({ city: loc }) })
      .finally(() => { if (alive) setLocating(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city])

  // 天气：30 分钟轮询，回到前台立即刷新
  useEffect(() => {
    if (!city) return
    let alive = true
    const load = () => {
      setLoading(true)
      weatherApi.get(city.lat, city.lon)
        .then((d) => { if (alive) setData(d) })
        .catch(() => {})
        .finally(() => { if (alive) setLoading(false) })
    }
    load()
    const timer = setInterval(load, 30 * 60 * 1000)
    const onVis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVis) }
  }, [city?.lat, city?.lon])

  const spec = useMemo(() => (data ? effectFromWeather(data.code, data.isDay) : null), [data?.code, data?.isDay])
  const canAccumulate = !!spec && ACCUMULATES[spec.kind]

  const relocate = async () => {
    setLocating(true)
    const loc = await onRelocate()
    setLocating(false)
    if (loc) onUpdate({ city: loc })
  }

  const btn = 'flex-1 flex items-center justify-center gap-1 h-7 rounded-xl text-[11px] font-medium transition-all'

  return (
    <div className="relative group h-full min-h-0">
      <button onClick={onRemove} title={t('移除组件')}
        className="absolute -top-1.5 -right-1.5 z-30 w-5 h-5 rounded-full bg-red-400 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500">
        <X className="w-3 h-3" />
      </button>
      <div data-widget-card onContextMenu={onContextMenu}
        className="h-full flex flex-col rounded-2xl overflow-hidden ring-1 ring-black/[0.04] shadow-sm hover:shadow-md transition-all select-none bg-white/85 backdrop-blur-xl">
        {/* 头部：标题 + 总开关 */}
        <div className="flex items-center gap-2 px-3 py-2 border-b border-black/[0.04] flex-shrink-0">
          <CloudSun className="w-4 h-4 text-emerald-500 flex-shrink-0" />
          <p className="text-[13px] font-semibold text-gray-700 flex-1 truncate">{t('天气特效')}</p>
          <button onClick={() => onUpdate({ enabled: !enabled })} role="switch" aria-checked={enabled} title={enabled ? t('关闭特效') : t('开启特效')}
            className={`relative w-9 h-5 rounded-full transition-colors flex-shrink-0 ${enabled ? 'bg-emerald-500' : 'bg-gray-200'}`}>
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${enabled ? 'left-4' : 'left-0.5'}`} />
          </button>
        </div>
        {/* 主体：定位 + 当前特效 + 积攒控制 */}
        <div className="flex-1 min-h-0 px-3 py-2 flex flex-col justify-between gap-2">
          <div className="min-h-0">
            <div className="flex items-center gap-1 text-[11px] text-gray-400">
              <MapPin className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{city ? city.name : t('正在获取位置…')}</span>
              {(locating || loading) && <Loader2 className="w-3 h-3 animate-spin flex-shrink-0" />}
              <button onClick={relocate} title={t('重新定位')}
                className="ml-auto text-gray-300 hover:text-emerald-500 transition-colors flex-shrink-0">
                <MapPin className="w-3 h-3" />
              </button>
            </div>
            {spec ? (
              <div className="mt-1.5">
                <p className="text-[15px] font-bold text-gray-800 truncate">{t(FX_KIND_NAMES[spec.kind])}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  {data?.temp}°C · {t('风力')} {Math.round(data?.wind ?? 0)} km/h
                </p>
              </div>
            ) : (
              <p className="mt-1.5 text-[12px] text-gray-400">{city ? t('获取天气中…') : t('需要定位权限')}</p>
            )}
          </div>
          {canAccumulate && (
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button onClick={() => onUpdate({ accumulate: !accumulate })}
                className={`${btn} ${accumulate ? 'bg-gray-100 text-gray-600 hover:bg-gray-200' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'}`}>
                {accumulate ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {accumulate ? t('停止积攒') : t('恢复积攒')}
              </button>
              <button onClick={() => setClearSignal(n => n + 1)}
                className={`${btn} bg-gray-100 text-gray-600 hover:bg-gray-200`}>
                <Eraser className="w-3 h-3" /> {t('一键清除')}
              </button>
            </div>
          )}
        </div>
      </div>
      {enabled && spec && (
        <WeatherFxLayer spec={spec} wind={data?.wind ?? 0} accumulate={accumulate}
          onToggleAccumulate={() => onUpdate({ accumulate: !accumulate })}
          clearSignal={clearSignal} engineRef={engineRef} />
      )}
    </div>
  )
}
