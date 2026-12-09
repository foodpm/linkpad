// 全屏天气特效层
// 画布 pointer-events:none，铺在内容之上；积攒物堆在浏览器视口底部
// 首页不再放积攒/清除悬浮按钮，相关设置收敛到「添加组件」弹窗（通过 clearSignal 触发清除）
import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { WeatherFxEngine } from './fxEngine'
import type { FxSpec } from './types'

interface Props {
  spec: FxSpec
  wind: number
  accumulate: boolean
  /** 外部（设置项）触发清除时递增 */
  clearSignal: number
  engineRef: React.MutableRefObject<WeatherFxEngine | null>
}

export function WeatherFxLayer({ spec, wind, accumulate, clearSignal, engineRef }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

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

  return createPortal(
    <canvas ref={canvasRef} aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-30" />,
    document.body
  )
}
