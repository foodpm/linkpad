// 全屏天气特效层 + 底部悬浮控制（停止积攒 / 一键清除）
// 画布 pointer-events:none，铺在内容之上；积攒物堆在浏览器视口底部
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Eraser, Pause, Play } from 'lucide-react'
import { useT } from '../../i18n'
import { WeatherFxEngine } from './fxEngine'
import { ACCUMULATES, type FxSpec } from './types'

interface Props {
  spec: FxSpec
  wind: number
  accumulate: boolean
  onToggleAccumulate: () => void
  /** 外部（卡片）触发清除时递增 */
  clearSignal: number
  engineRef: React.MutableRefObject<WeatherFxEngine | null>
}

export function WeatherFxLayer({ spec, wind, accumulate, onToggleAccumulate, clearSignal, engineRef }: Props) {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [amount, setAmount] = useState(0)
  const canAccumulate = ACCUMULATES[spec.kind]

  // 引擎只创建一次
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    let eng: WeatherFxEngine | null = null
    try { eng = new WeatherFxEngine(cv) } catch { return }
    engineRef.current = eng
    const onResize = () => eng?.handleResize()
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      eng?.destroy()
      engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { engineRef.current?.setWeather({ spec, wind, accumulate }) }, [spec, wind, accumulate, engineRef])
  useEffect(() => { if (clearSignal > 0) engineRef.current?.clear() }, [clearSignal, engineRef])

  // 积攒量轮询：决定「一键清除」是否可用
  useEffect(() => {
    if (!canAccumulate) { setAmount(0); return }
    const timer = setInterval(() => setAmount(engineRef.current?.getAccumulation() ?? 0), 300)
    return () => clearInterval(timer)
  }, [canAccumulate, engineRef])

  return createPortal(
    <>
      <canvas ref={canvasRef} aria-hidden="true"
        className="fixed inset-0 w-full h-full pointer-events-none z-30" />
      {canAccumulate && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-white/75 backdrop-blur-xl border border-white/60 shadow-lg">
          <button onClick={onToggleAccumulate}
            className="flex items-center gap-1 px-2.5 h-7 rounded-full text-[12px] font-medium text-gray-600 hover:bg-black/5 transition-all">
            {accumulate ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {accumulate ? t('停止积攒') : t('恢复积攒')}
          </button>
          <button onClick={() => engineRef.current?.clear()} disabled={amount <= 0.01}
            className={`flex items-center gap-1 px-2.5 h-7 rounded-full text-[12px] font-medium transition-all ${amount > 0.01
              ? 'bg-emerald-500 text-white hover:bg-emerald-600'
              : 'text-gray-300 cursor-not-allowed'}`}>
            <Eraser className="w-3.5 h-3.5" /> {t('一键清除')}
          </button>
        </div>
      )}
    </>,
    document.body
  )
}
