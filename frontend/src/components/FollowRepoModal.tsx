import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Star } from 'lucide-react'
import { follows, categories as homeCats } from '../api'
import ModalTitle from './ModalTitle'
import { showToast } from './Toast'
import { useT } from '../i18n'

// 关注/同步仓库弹窗：选择首页分类同步链接，可勾选排除与首页重复的链接。
// resync=true 时为「同步设置」模式（已关注），支持重新同步与取消关注。
export default function FollowRepoModal({ repoId, resync = false, followTargetCategoryId = '', onClose, onFollowed, onUnfollowed }: {
  repoId: string
  resync?: boolean
  followTargetCategoryId?: string
  onClose: () => void
  onFollowed?: () => void
  onUnfollowed?: () => void
}) {
  const t = useT()
  const [homeCategories, setHomeCategories] = useState<any[]>([])
  const [followCatId, setFollowCatId] = useState(resync ? (followTargetCategoryId || '') : '')
  const [duplicateLinks, setDuplicateLinks] = useState<any[]>([])
  const [skipLinkIds, setSkipLinkIds] = useState<Set<string>>(new Set())
  const [following, setFollowing] = useState(false)
  const [confirmUnfollow, setConfirmUnfollow] = useState(false)

  useEffect(() => {
    homeCats.list().then(setHomeCategories).catch(() => {})
    let cancelled = false
    // 扫描首页与本仓库重复的链接
    follows.repo.duplicates(repoId)
      .then((r: any) => {
        if (cancelled) return
        const dups = r?.duplicates || []
        setDuplicateLinks(dups)
        setSkipLinkIds(new Set(dups.map((d: any) => d.link_id)))
      })
      .catch(() => { if (!cancelled) { setDuplicateLinks([]); setSkipLinkIds(new Set()) } })
    return () => { cancelled = true }
  }, [repoId])

  const followWithCategory = async () => {
    setFollowing(true)
    try {
      await follows.repo.follow(repoId, followCatId || undefined, skipLinkIds.size > 0 ? Array.from(skipLinkIds) : undefined)
      showToast(resync ? t('已重新同步，首页链接已按仓库当前状态刷新') : t('关注成功，链接已同步到首页'))
      onFollowed?.()
    } catch { showToast(t('操作失败，请重试'), 'error') }
    finally { setFollowing(false) }
  }

  const unfollow = async () => {
    setFollowing(true)
    try {
      await follows.repo.unfollow(repoId)
      setConfirmUnfollow(false)
      onUnfollowed?.()
    } catch { showToast(t('取消失败，请重试'), 'error') }
    finally { setFollowing(false) }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-3xl border border-white/60 shadow-xl p-6 w-full max-w-sm mx-4">
        <ModalTitle icon={Star} title={resync ? t('同步设置') : t('关注仓库')} />
        <p className="text-sm text-gray-500 mb-4">{resync ? t('重新同步会清掉首页中来自该仓库的旧链接，按仓库当前的分类与顺序重新复制一份。') : t('关注后，仓库链接更新会同步更新到您选择的首页菜单。')}</p>
        <p className="text-sm font-medium text-gray-700 mb-2">{t('选择首页分类同步链接：')}</p>
        <select value={followCatId} onChange={e => setFollowCatId(e.target.value)} className="w-full h-12 px-4 mb-4 bg-white/60 border border-gray-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-400/50 text-gray-800 text-sm">
          <option value="">{t('不同步')}</option>
          {homeCategories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {followCatId && duplicateLinks.length > 0 && (
          <div className="mb-4">
            <p className="text-xs text-gray-500 mb-2 leading-relaxed">
              {t('检测到 {n} 个链接与您首页的链接重复，勾选后将不同步到首页：', { n: duplicateLinks.length })}
            </p>
            <div className="max-h-40 overflow-y-auto rounded-2xl border border-white/80 bg-white/50 divide-y divide-white/60">
              {duplicateLinks.map(d => (
                <label key={d.link_id} className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-white/50 transition-colors">
                  <input
                    type="checkbox"
                    checked={skipLinkIds.has(d.link_id)}
                    onChange={e => {
                      const next = new Set(skipLinkIds)
                      if (e.target.checked) next.add(d.link_id)
                      else next.delete(d.link_id)
                      setSkipLinkIds(next)
                    }}
                    className="w-4 h-4 accent-blue-500 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-gray-800 truncate">{d.name}</span>
                    <span className="block text-xs text-gray-400 truncate">{d.url}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="flex gap-2">
          {resync ? (
            <>
              <button onClick={() => setConfirmUnfollow(true)} disabled={following} className="flex-1 h-11 rounded-2xl border border-red-200 text-red-500 hover:bg-red-50 disabled:opacity-60">{t('取消关注')}</button>
              <button onClick={followWithCategory} disabled={following || !followCatId} className="flex-1 h-11 rounded-2xl bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-60">{following ? t('正在同步...') : t('重新同步')}</button>
            </>
          ) : (
            <>
              <button onClick={onClose} className="flex-1 h-11 rounded-2xl bg-gray-100 text-gray-600 hover:bg-gray-200">{t('取消')}</button>
              <button onClick={followWithCategory} disabled={following} className="flex-1 h-11 rounded-2xl bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-60">{following ? t('正在关注...') : t('确认关注')}</button>
            </>
          )}
        </div>
      </div>
      {confirmUnfollow && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" onClick={() => setConfirmUnfollow(false)} />
          <div className="relative bg-white rounded-3xl border border-white/60 shadow-xl p-6 w-full max-w-sm mx-4">
            <p className="text-sm text-gray-700 mb-6 leading-relaxed">{t('取消关注后，首页的该仓库链接将同步删除')}</p>
            <div className="flex gap-2">
              <button onClick={() => setConfirmUnfollow(false)} disabled={following} className="flex-1 h-11 rounded-2xl bg-gray-100 text-gray-600 hover:bg-gray-200 disabled:opacity-60">{t('取消')}</button>
              <button onClick={unfollow} disabled={following} className="flex-1 h-11 rounded-2xl bg-red-500 text-white hover:bg-red-600 disabled:opacity-60">{following ? t('处理中...') : t('确定')}</button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  )
}
