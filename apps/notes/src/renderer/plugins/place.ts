/**
 * 界面这边的「插件放在哪」（规则在 shared/plugin-place.ts）：每个插件的默认位置照插件表里清单给的（核心线 renderer/plugins/spec/store.tsx 的
 * usePluginRows，清单 canvas_notes.acts_on → defaultPlacement；还没照规范改的自带插件在 main/plugins/spec/index.ts 的 LEGACY_ACTS_ON），
 * 用户改过的存在 appearance.pluginBar。右键插件图标、网页栏和顶栏的拼图图钉、设置 › 插件「位置」一组、插件页每张卡片都走这里，改的是同一份。
 * 插件更新后默认值从清单重新读，改过的不被盖掉。
 */
import { canvasLines } from '@cn/plugin-api/manifest'
import { t as tNow } from '../../shared/i18n'
import type { PluginRow } from '../../shared/plugin-spec'
import { inTop, inWeb, pinPlace, placeOf, type PluginBar, type PluginPlace, resetPlaces, setPlace, type TopWhere } from '../../shared/plugin-place'
import { appSettings, publishSettings, usePrefs } from '../settings-store'
import { pluginRowsNow, usePluginRows } from './spec/store'

/** 清单给的默认位置（网页栏、顶栏各放不放）换成五种放法之一 */
export const placeFromSpec = (p: PluginRow['placement']): PluginPlace => (p.webBar && p.toolbar ? 'both' : p.webBar ? 'web' : p.toolbar ? 'top' : 'hidden')

/** 插件没改过时放在哪：插件表还没读回来、表里没有的当网页栏（从 Chrome 来的那种） */
export function pluginDefault(id: string): PluginPlace {
  const r = pluginRowsNow().find((x) => x.id === id)
  return r ? placeFromSpec(r.placement) : 'web'
}

export const pluginBarNow = (): PluginBar => appSettings().appearance.pluginBar
/** 用户改过的位置；也订上插件表（默认位置从那里来，读回来、插件更新以后跟着重画） */
export function usePluginBar(): PluginBar {
  usePluginRows()
  return usePrefs((s) => s.appearance.pluginBar)
}
export const placeNow = (id: string): PluginPlace => placeOf(pluginBarNow(), id, pluginDefault(id))
export const usePlace = (id: string): PluginPlace => placeOf(usePluginBar(), id, pluginDefault(id))

async function save(pluginBar: PluginBar) {
  // 先在界面这边换上（顶栏、网页栏马上跟着变），再存盘；存好的那份回来再换一次
  const cur = appSettings()
  publishSettings({ ...cur, appearance: { ...cur.appearance, pluginBar } })
  publishSettings(await window.cn.setSettings({ appearance: { pluginBar } }))
}

export const setPluginPlace = (id: string, to: PluginPlace) => save(setPlace(pluginBarNow(), id, to, pluginDefault(id)))
/** 拼图里点图钉：bar 是哪一处的拼图 */
export const pinPluginIn = (id: string, bar: 'web' | 'top', pin: boolean) => setPluginPlace(id, pinPlace(placeNow(id), bar, pin))
export const setTopWhere = (where: TopWhere) => save({ ...pluginBarNow(), where })
export const resetPluginPlaces = () => save(resetPlaces(pluginBarNow()))

export const placedInWeb = (id: string, bar: PluginBar) => inWeb(placeOf(bar, id, pluginDefault(id)))
export const placedInTop = (id: string, bar: PluginBar) => inTop(placeOf(bar, id, pluginDefault(id)))
export const placeHidden = (id: string, bar: PluginBar) => placeOf(bar, id, pluginDefault(id)) === 'hidden'

/**
 * 右键菜单里的五项（动词，照 Chrome 右键「固定」那种写法）；顶栏那一排选了窗口最右一列时，「顶栏」都说成「最右一列」：
 * 菜单里说的地方就是看到的地方
 */
export function placeMenuLabels(where: TopWhere): [PluginPlace, string][] {
  const rail = where === 'rail'
  return [
    ['web', tNow('放在网页栏')],
    ['top', rail ? tNow('放在最右一列') : tNow('放在顶栏')],
    ['both', tNow('两处都放')],
    ['puzzle', tNow('收进拼图')],
    ['hidden', tNow('隐藏')],
  ]
}

/** 设置、插件面板里的下拉（名词） */
export function placeNames(where: TopWhere): [PluginPlace, string][] {
  const rail = where === 'rail'
  return [
    ['web', tNow('网页栏')],
    ['top', rail ? tNow('最右一列') : tNow('顶栏')],
    ['both', rail ? tNow('网页栏和最右一列') : tNow('网页栏和顶栏')],
    ['puzzle', tNow('拼图')],
    ['hidden', tNow('隐藏')],
  ]
}

/**
 * 以前网页栏取消固定的自带插件记在本机 cn.unpinnedActions（和 Chrome 插件同一份，web/ActionButtons.tsx 拿出来交给这里）：
 * 搬成「收进拼图」，只搬一次，之后以设置里的为准
 */
export function migrateUnpinned(mine: readonly string[]): void {
  let bar = pluginBarNow()
  for (const id of mine) if (!(id in bar.place) && pluginDefault(id) === 'web') bar = setPlace(bar, id, 'puzzle', pluginDefault(id))
  if (bar !== pluginBarNow()) void save(bar)
}

/**
 * 插件能动什么（两组能力，设计页「8 个插件要哪组能力」那张表）：能动网页（作用在网页上、或有网页栏按钮）、能动画布笔记（清单里要了画布笔记的能力）。
 * 每组一句具体能做什么，插件页、设置 › 插件的能力小块悬停时出：自带的照下面这张表（查开发版代码定的），别人的插件照清单列它要的几项
 */
const CAP_TEXT: Record<string, { web?: string; notes?: string }> = {
  clip: { web: '读网页正文、选中的一段、截网页的图', notes: '新建剪藏那篇、往配对的笔记里写、插进正在打字的那篇；调 AI 写总结' },
  video: { web: '读视频网页、字幕、截画面，在画面上放字幕层', notes: '字幕全文写成一篇、记下这一刻写进笔记、框一块问调 AI' },
  translate: { web: '在网页里就地翻译', notes: '在笔记和 PDF 里翻译选中的一段（不写进文件），调 AI 或翻译服务' },
  adblock: { web: '在网络层拦所有网站的广告和跟踪请求、藏广告块' },
  weread: { web: '在微信读书网页里读划线', notes: '把划线写进库、合并已有的' },
  bookmarks: { web: '读这一页的网址和标题', notes: '选中的书签保存到库，每个书签一篇' },
  'course-notes': { web: '读课程网页目录、视频资料', notes: '每集新建一篇、调 AI 写' },
}

/** 插件两组能力各有没有、悬停时说什么（字是中文原句，画的时候翻） */
export function capsOf(r: Pick<PluginRow, 'id' | 'spec'>): { web: string | null; notes: string | null } {
  const text = CAP_TEXT[r.id]
  const web = r.spec.actsOn !== 'app' || r.spec.hasAction
  const lines = canvasLines(r.spec)
  return { web: web ? (text?.web ?? '') : null, notes: lines ? (text?.notes ?? lines.map((l) => l.label).join('、')) : null }
}
