// 仿真鱼缸卡片：整个卡片就是一个立体 3D 鱼缸（透明画布，浮在首页壁纸上）
// 无标题条 / 无背景 / 无房间场景；操作按钮悬停才出现
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Cookie, GripVertical, Lock, Settings, Unlock, X } from 'lucide-react'
import { useT } from '../../i18n'
import { FishTankEngine, type FailReason } from './tankEngine'
import { normalizeWidgetData, type FishTankWidgetData } from './types'
import { drawThemePreview } from './fishPreview2d'
import { FishTankSettingsModal } from './FishTankSettingsModal'

interface CardProps {
  widget: FishTankWidgetData
  onUpdate: (patch: Partial<FishTankWidgetData>) => void
  onRemove: () => void
  onContextMenu?: (e: React.MouseEvent) => void
}

export function FishTankWidgetCard({ widget, onUpdate, onRemove, onContextMenu }: CardProps) {
  const t = useT()
  const hostRef = useRef<HTMLDivElement>(null)
  const fallbackRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<FishTankEngine | null>(null)
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate
  const [showSettings, setShowSettings] = useState(false)
  const [fail, setFail] = useState<FailReason | null>(null)
  const norm = useMemo(() => normalizeWidgetData(widget), [widget])

  // 引擎只创建一次，后续状态经 setter 同步
  useEffect(() => {
    if (!hostRef.current) return
    const eng = new FishTankEngine(hostRef.current, {
      theme: norm.tankStyle,
      fish: norm.fish,
      lastFed: norm.lastFed,
      view: { locked: norm.viewLocked, az: norm.viewAz, el: norm.viewEl },
      onFeed: () => onUpdateRef.current({ lastFed: Date.now() }),
      onViewChange: (az, el) => onUpdateRef.current({ viewAz: az, viewEl: el }),
      onFail: (r) => setFail(r),
    })
    engineRef.current = eng
    return () => { eng.destroy(); engineRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { engineRef.current?.setFish(norm.fish) }, [norm.fish])
  useEffect(() => { engineRef.current?.setTheme(norm.tankStyle) }, [norm.tankStyle])
  useEffect(() => { engineRef.current?.setLastFed(norm.lastFed) }, [norm.lastFed])
  useEffect(() => { engineRef.current?.setView(norm.viewAz, norm.viewEl, norm.viewLocked) }, [norm.viewLocked, norm.viewAz, norm.viewEl])

  // WebGL 不可用 / 超出上下文预算：画 2D 静态缩略图降级，不留空白
  useEffect(() => {
    if (fail && fallbackRef.current) drawThemePreview(fallbackRef.current, norm.tankStyle)
  }, [fail, norm.tankStyle])

  /** 固定 / 取消固定当前视角（固定后不再自动回正，并持久化） */
  const toggleLock = () => {
    const eng = engineRef.current
    if (!eng) return
    if (norm.viewLocked) {
      onUpdate({ viewLocked: false })
    } else {
      const v = eng.getView()
      onUpdate({ viewLocked: true, viewAz: v.az, viewEl: v.el })
    }
  }

  const iconBtn = 'w-6 h-6 rounded-full bg-white/70 backdrop-blur shadow-sm flex items-center justify-center text-gray-600 hover:bg-white transition-all'
  const hoverShow = 'opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity'

  return (
    <div className="relative group h-full min-h-0">
      <div data-widget-card onContextMenu={onContextMenu} className="relative h-full w-full select-none">
        {/* 鱼缸画布：透明、铺满；按住拖动旋转，单击投食 */}
        <div ref={hostRef} title={t('拖动鱼缸可旋转，点击水面可投食')}
          className="absolute inset-0 w-full h-full overflow-hidden cursor-grab active:cursor-grabbing touch-pan-y" />
        {fail && <canvas ref={fallbackRef} className="absolute inset-0 w-full h-full pointer-events-none" />}
        {/* 左上：拖拽排序抓手（不拦截事件，按住它拖即可排序） */}
        <span title={t('拖动排序')}
          className={`absolute top-1 left-1 z-20 w-6 h-6 rounded-full bg-white/70 backdrop-blur shadow-sm flex items-center justify-center text-gray-500 cursor-grab ${hoverShow}`}>
          <GripVertical className="w-3.5 h-3.5" />
        </span>
        {/* 右上：设置 / 喂食 / 固定视角 / 删除 */}
        <div className={`absolute top-1 right-1 z-20 flex items-center gap-1 ${hoverShow}`}>
          <button onClick={(e) => { e.stopPropagation(); setShowSettings(true) }} title={t('鱼缸设置')} className={iconBtn}>
            <Settings className="w-3.5 h-3.5" />
          </button>
          <button onClick={(e) => { e.stopPropagation(); engineRef.current?.feedRandom() }} title={t('喂食')} className={iconBtn}>
            <Cookie className="w-3.5 h-3.5" />
          </button>
          <button onClick={(e) => { e.stopPropagation(); toggleLock() }}
            title={norm.viewLocked ? t('取消固定视角') : t('固定视角')}
            className={`${iconBtn} ${norm.viewLocked ? 'bg-cyan-500 text-white hover:bg-cyan-600' : ''}`}>
            {norm.viewLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          </button>
          <button onClick={(e) => { e.stopPropagation(); onRemove() }} title={t('移除组件')}
            className="w-6 h-6 rounded-full bg-red-400 text-white flex items-center justify-center shadow-sm hover:bg-red-500 transition-all">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        {/* 右下：视角已固定的常驻标记（点一下取消固定） */}
        {norm.viewLocked && (
          <button onClick={(e) => { e.stopPropagation(); toggleLock() }} title={t('取消固定视角')}
            className="absolute bottom-1 right-1 z-20 w-5 h-5 rounded-full bg-cyan-500/90 text-white shadow-sm flex items-center justify-center hover:bg-cyan-600 transition-all">
            <Lock className="w-3 h-3" />
          </button>
        )}
        {norm.fish.length === 0 && !fail && (
          <button onClick={(e) => { e.stopPropagation(); setShowSettings(true) }}
            className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 rounded-full bg-white/70 backdrop-blur shadow-sm text-[11px] font-medium text-gray-600 hover:bg-white transition-all">
            {t('点击添加鱼')}
          </button>
        )}
      </div>
      {showSettings && (
        <FishTankSettingsModal widget={widget} onUpdate={onUpdate} onToggleLock={toggleLock}
          onFeed={() => engineRef.current?.feedRandom()} onClose={() => setShowSettings(false)} />
      )}
    </div>
  )
}
