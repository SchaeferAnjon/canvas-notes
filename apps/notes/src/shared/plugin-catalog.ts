/**
 * 插件目录（插件页「发现」那一页的货架，2026-12-12 用户选插件商店方向 A）：货架上的卡片、详情、装插件那一张都只读这一份。
 * 数据在同目录 plugin-catalog.json，跟着软件发版、不联网。自带插件的名字、版本、说明、要的能力读它自己的 manifest.json（apps/notes/plugins/<编号>），
 * 目录里只写货架要的（分类、一句话、介绍、出现在哪、更新记录、截图）；还没做的（「即将推出」）把清单直接写在目录里。
 * 以后放到网上：把 plugin-catalog.json 换成从网上取的同样一份（清单都写在条目里），卡片、详情、装插件那一张不用改。
 * 字是中文原句，画的时候 t() 翻（scripts/i18n.mjs 的数据表里登记了这份 json）。
 */
import { readManifest, type PluginSpec } from '@cn/plugin-api/manifest'
import catalog from './plugin-catalog.json'
import adblock from '../../plugins/adblock/manifest.json'
import bookmarks from '../../plugins/bookmarks/manifest.json'
import clip from '../../plugins/clip/manifest.json'
import courseNotes from '../../plugins/course-notes/manifest.json'
import translate from '../../plugins/translate/manifest.json'
import video from '../../plugins/video/manifest.json'
import weread from '../../plugins/weread/manifest.json'

/** 自带插件的清单（软件里带着代码，「安装」只是登记成装着） */
const BUILTIN: Record<string, unknown> = { adblock, bookmarks, clip, 'course-notes': courseNotes, translate, video, weread }

export interface CatalogItem {
  id: string
  /** builtin：软件自带、能装；soon：即将推出，不能装 */
  kind: 'builtin' | 'soon'
  /** 清单原样（装插件那一张、详情里「能动网页」那一组照它列网站） */
  manifest: Record<string, unknown>
  spec: PluginSpec
  category: string
  /** 更新于哪天（2026-12-12）；即将推出的没有 */
  updated: string | null
  summary: string
  /** 移除时说库里哪些东西不会删除 */
  keeps: string
  intro: string[]
  where: { icon: string; place: string; text: string }[]
  changelog: { version: string; date: string; text: string }[]
  shots: { file: string; caption: string }[]
  /** 不在软件里的（即将推出的）彩色图标，data: 网址；自带的用界面里它自己的 logo */
  icon: string | null
}

export interface ChromePick {
  /** Chrome 应用商店里的编号 */
  id: string
  name: string
  summary: string
  verdict: 'ok' | 'partial' | 'unlikely'
  icon: string
}

interface RawItem {
  id: string
  soon?: boolean
  manifest?: Record<string, unknown>
  category: string
  updated?: string
  summary: string
  keeps: string
  intro: string[]
  where: CatalogItem['where']
  changelog: CatalogItem['changelog']
  shots: CatalogItem['shots']
  icon?: string
}

function item(r: RawItem): CatalogItem {
  const manifest = (r.manifest ?? BUILTIN[r.id]) as Record<string, unknown> | undefined
  if (!manifest) throw new Error(`插件目录里的 ${r.id} 没有清单`)
  const read = readManifest(manifest, { builtin: true })
  if (!read.ok) throw new Error(`插件目录里的 ${r.id} 清单读不过：${read.errors.join('；')}`)
  return {
    id: r.id,
    kind: r.soon ? 'soon' : 'builtin',
    manifest,
    spec: read.spec,
    category: r.category,
    updated: r.updated ?? null,
    summary: r.summary,
    keeps: r.keeps,
    intro: r.intro,
    where: r.where,
    changelog: r.changelog,
    shots: r.shots,
    icon: r.icon ?? null,
  }
}

/** 分类（「全部」不在里面） */
export const CATEGORIES: readonly string[] = catalog.categories
/** 货架上的插件，目录里的先后就是「默认」排序 */
export const CATALOG: readonly CatalogItem[] = (catalog.plugins as RawItem[]).map(item)
/** 推荐的 Chrome 扩展程序 */
export const CHROME_PICKS: readonly ChromePick[] = catalog.chrome as ChromePick[]

export const catalogItem = (id: string): CatalogItem | undefined => CATALOG.find((x) => x.id === id)

/** Chrome 应用商店里这个扩展程序那一页 */
export const chromeStoreUrl = (id: string) => `https://chromewebstore.google.com/detail/${id}`
