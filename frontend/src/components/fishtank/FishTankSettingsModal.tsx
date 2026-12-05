// 鱼缸设置：换造景 / 换小鱼（物种 + 数量）/ 喂食与饥饿度
import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Check, Cookie, Fish, Lock, Minus, Plus, Unlock, X } from 'lucide-react'
import { useT } from '../../i18n'
import {
  MAX_FISH, SPECIES_LIST, SPECIES_NAMES, TANK_STYLE_NAMES, TANK_STYLE_ORDER,
  hungerFromLastFed, normalizeWidgetData, type FishSpecies, type FishTankWidgetData,
} from './types'
import { drawFishPreview, drawThemePreview } from './fishPreview2d'

interface Props {
  widget: FishTankWidgetData
  onUpdate: (patch: Partial<FishTankWidgetData>) => void
  /** 固定 / 取消固定当前视角 */
  onToggleLock: () => void
  onFeed: () => void
  onClose: () => void
}

export function FishTankSettingsModal({ widget, onUpdate, onToggleLock, onFeed, onClose }: Props) {
  const t = useT()
  const { tankStyle, fish, lastFed, viewLocked } = normalizeWidgetData(widget)
  const themeRefs = useRef<(HTMLCanvasElement | null)[]>([])
  const fishRefs = useRef<(HTMLCanvasElement | null)[]>([])
  const hunger = hungerFromLastFed(lastFed)
  const full = fish.length >= MAX_FISH

  // 造景缩略图：静态，画一次
  useEffect(() => {
    TANK_STYLE_ORDER.forEach((id, i) => {
      const cv = themeRefs.current[i]
      if (cv) drawThemePreview(cv, id)
    })
  }, [])

  // 物种预览：一个 rAF 驱动全部
  useEffect(() => {
    let raf = 0
    const start = performance.now()
    const loop = (ts: number) => {
      raf = requestAnimationFrame(loop)
      const time = (ts - start) / 1000
      for (let i = 0; i < SPECIES_LIST.length; i++) {
        const cv = fishRefs.current[i]
        if (cv) drawFishPreview(cv, SPECIES_LIST[i], time)
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const countOf = (sp: FishSpecies) => fish.filter(f => f.species === sp).length

  const addFish = (sp: FishSpecies) => {
    if (full) return
    onUpdate({
      fish: [...fish, {
        id: `fk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        species: sp,
        size: 0.85 + Math.random() * 0.3,
      }],
    })
  }

  const removeFish = (sp: FishSpecies) => {
    const idx = fish.map(f => f.species).lastIndexOf(sp)
    if (idx < 0) return
    onUpdate({ fish: fish.filter((_, i) => i !== idx) })
  }

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-3xl border border-white/60 shadow-xl p-6 w-full max-w-md mx-4 max-h-[85vh] overflow-y-auto [&::-webkit-scrollbar]:hidden">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-gray-800 flex items-center gap-2">
            <Fish className="w-5 h-5 text-cyan-500" /> {t('鱼缸设置')}
          </h3>
          <button onClick={onClose} title={t('关闭')}
            className="w-8 h-8 rounded-xl text-gray-400 hover:bg-black/5 flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 造景 */}
        <p className="text-xs font-semibold text-gray-500 mb-2">{t('造景')}</p>
        <div className="grid grid-cols-3 gap-2.5">
          {TANK_STYLE_ORDER.map((id, i) => {
            const active = id === tankStyle
            return (
              <button key={id} onClick={() => onUpdate({ tankStyle: id })}
                className={`relative flex flex-col items-center gap-1 p-1.5 rounded-2xl transition-all ${active
                  ? 'ring-2 ring-cyan-500 bg-cyan-50/50'
                  : 'ring-1 ring-black/[0.06] bg-white/60 hover:ring-cyan-300'}`}>
                <canvas ref={el => { themeRefs.current[i] = el }} className="w-full h-16 rounded-xl" />
                <span className="text-[11px] text-gray-600 truncate w-full text-center">{t(TANK_STYLE_NAMES[id])}</span>
                {active && (
                  <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-cyan-500 text-white flex items-center justify-center shadow-sm">
                    <Check className="w-3 h-3" />
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* 小鱼 */}
        <div className="flex items-center justify-between mt-5 mb-2">
          <p className="text-xs font-semibold text-gray-500">{t('小鱼')}</p>
          <span className="text-[11px] font-medium text-cyan-600 bg-cyan-50 px-2 py-0.5 rounded-full">{fish.length}/{MAX_FISH}</span>
        </div>
        <div className="space-y-1">
          {SPECIES_LIST.map((sp, i) => {
            const n = countOf(sp)
            return (
              <div key={sp} className="flex items-center gap-2 px-2 py-1 rounded-2xl bg-white/70 ring-1 ring-black/[0.04]">
                <canvas ref={el => { fishRefs.current[i] = el }} className="w-[72px] h-[44px] flex-shrink-0" />
                <span className="text-[12px] text-gray-700 flex-1 truncate">{t(SPECIES_NAMES[sp])}</span>
                <button onClick={() => removeFish(sp)} disabled={n === 0} title={t('减少')}
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${n === 0 ? 'text-gray-200 cursor-not-allowed' : 'text-gray-500 hover:bg-black/5'}`}>
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className={`w-5 text-center text-[12px] font-semibold ${n > 0 ? 'text-cyan-600' : 'text-gray-300'}`}>{n}</span>
                <button onClick={() => addFish(sp)} disabled={full} title={t('添加')}
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${full ? 'text-gray-200 cursor-not-allowed' : 'text-gray-500 hover:bg-black/5'}`}>
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )
          })}
        </div>
        {full && <p className="text-[11px] text-amber-500 mt-2 text-center">{t('鱼缸已满（最多 {n} 条）', { n: MAX_FISH })}</p>}

        {/* 喂食 */}
        <div className="mt-5 p-3 rounded-2xl bg-cyan-50/60 ring-1 ring-cyan-100 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-[11px] text-gray-500 mb-1">
              <span>{t('饿度')}</span>
              <span className={`font-medium ${hunger >= 0.7 ? 'text-amber-500' : 'text-cyan-600'}`}>
                {t(hunger >= 0.7 ? '很饿' : hunger >= 0.35 ? '有点饿' : '已喂饱')}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-white overflow-hidden">
              <div className={`h-full rounded-full transition-all ${hunger >= 0.7 ? 'bg-amber-400' : 'bg-cyan-400'}`}
                style={{ width: `${Math.round(hunger * 100)}%` }} />
            </div>
          </div>
          <button onClick={onFeed}
            className="flex items-center gap-1.5 px-3 h-8 rounded-xl bg-cyan-500 text-white text-[12px] font-medium hover:bg-cyan-600 transition-colors flex-shrink-0">
            <Cookie className="w-3.5 h-3.5" /> {t('喂食')}
          </button>
        </div>

        {/* 视角 */}
        <div className="mt-4 px-3 py-2.5 rounded-2xl bg-white/70 ring-1 ring-black/[0.04] flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-[12px] text-gray-700">{t('视角')}</p>
            <p className="text-[10px] text-gray-400 truncate">{viewLocked ? t('已固定当前视角') : t('松手后自动回正')}</p>
          </div>
          <button onClick={onToggleLock}
            className={`flex items-center gap-1.5 px-3 h-8 rounded-xl text-[12px] font-medium transition-colors flex-shrink-0 ${viewLocked
              ? 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              : 'bg-cyan-50 text-cyan-600 ring-1 ring-cyan-200 hover:bg-cyan-100'}`}>
            {viewLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {viewLocked ? t('取消固定') : t('固定当前视角')}
          </button>
        </div>

        <p className="text-[11px] text-gray-300 mt-4 text-center">{t('拖动鱼缸可旋转，点击水面可投食')}</p>
      </div>
    </div>,
    document.body
  )
}
