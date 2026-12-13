/**
 * 这个网页剪的、问的记进哪篇（剪藏去处重新设计，2026-11-27 用户定）：一个网站只对一篇笔记。
 * 配对只记一处：笔记属性 read-along（read-along/store 的 notesOfUrl），写网站根（bookPrefix）；几篇都配了这个网站时中间开着的那篇优先，不然第一篇。
 * 没配对就是「还没定」：剪、问的时候先问一句（AskMenu 或 ClipPicker），选了就配成一对。
 *
 * 这台 Mac 记的只剩选择框停在哪个文件夹：
 * - cn.clipRecent：最近剪进去过的文件夹（最多 3 个，选择框左栏「最近」，第一次打开停在第一个，从没剪过停在收件箱）；
 * - cn.clipSiteDir：以前（2026-11-25 那一版）给网站选过文件夹的，升级后当成没配对，下次剪时选择框停在那个文件夹（决定第 11 件）。
 * 以前的 cn.webTarget（网站 → 一篇 / 收件箱 / 文件夹）第一次读时搬过来就删掉。
 */
import { useSyncExternalStore } from 'react'
import { bookPrefix, stripHash } from '../../shared/read-along'
import { normalizeClip } from '../../../plugins/clip/shared'
import { pluginInfo } from '../plugins/host'
import { videoOf, watchUrl } from '../../shared/video'
import { pairsNow, usePairs } from '../read-along/store'
import { pairedFor } from '../../shared/page-notes'

const OLD_KEY = 'cn.webTarget'
const RECENT_KEY = 'cn.clipRecent'
const SITE_DIR_KEY = 'cn.clipSiteDir'
const RECENT_MAX = 3

export const siteOf = (url: string) => {
  try {
    return new URL(url).origin
  } catch {
    return url
  }
}

let version = 0
const subs = new Set<() => void>()
const bump = () => {
  version++
  for (const s of [...subs]) s()
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown
    return v && typeof v === 'object' ? (v as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    // 记不住只是下次选择框停在收件箱
  }
}

/**
 * 以前的 cn.webTarget 搬一次（决定第 11 件「以前选了文件夹的网站：升级后当成没配对，下次剪时选择框停在那个文件夹，已有的卡片不动」）：
 * 「:dir:<文件夹>」记成这个网站的文件夹；选过一篇的记成那篇所在的文件夹（配对本来就写在那篇属性里，这里不再另记）；「:inbox」什么都不记。
 */
export function migrateOldTargets() {
  let old: Record<string, string>
  try {
    const raw = localStorage.getItem(OLD_KEY)
    if (raw === null) return
    old = JSON.parse(raw) as Record<string, string>
  } catch {
    old = {}
  }
  const dirs = readJson<Record<string, string>>(SITE_DIR_KEY, {})
  for (const [site, v] of Object.entries(old && typeof old === 'object' ? old : {})) {
    if (typeof v !== 'string' || v === ':inbox') continue
    if (v.startsWith(':dir:')) dirs[site] = v.slice(5)
    else if (/\.md$/i.test(v)) dirs[site] = v.includes('/') ? v.slice(0, v.lastIndexOf('/')) : ''
  }
  writeJson(SITE_DIR_KEY, dirs)
  try {
    localStorage.removeItem(OLD_KEY)
  } catch {
    // 删不掉下次再搬一遍，结果一样
  }
}

/** 最近剪进去过的文件夹（新的在前） */
export function recentClipDirs(): string[] {
  const v = readJson<unknown>(RECENT_KEY, [])
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : []
}

/** 剪进了这个文件夹里的一篇：排到「最近」最前；这个网站以前选的文件夹用过了，不再记 */
export function noteClipDir(url: string, dir: string) {
  writeJson(RECENT_KEY, [dir, ...recentClipDirs().filter((d) => d !== dir)].slice(0, RECENT_MAX))
  const dirs = readJson<Record<string, string>>(SITE_DIR_KEY, {})
  if (siteOf(url) in dirs) {
    delete dirs[siteOf(url)]
    writeJson(SITE_DIR_KEY, dirs)
  }
  bump()
}

/** 选择框第一次停在哪个文件夹：这个网站以前选过的 → 最近剪进去过的 → 收件箱（inbox） */
export function startDir(url: string, inbox: string, have: (dir: string) => boolean): string {
  const site = readJson<Record<string, string>>(SITE_DIR_KEY, {})[siteOf(url)]
  if (site !== undefined && have(site)) return site
  return recentClipDirs().find(have) ?? inbox
}

/**
 * 配对写什么（笔记属性 read-along 的值）：视频网站（YouTube、B 站）一个视频一篇，写这个视频的网址；别的网站整个网站一篇，写网站根
 * （2026-11-27 晚用户定：剪藏去处交付页第 6 件选 2）；剪藏设置里「新配对的范围」选了只这一页时写这一页的网址
 */
export function pairKey(url: string): string {
  const v = videoOf(url)
  if (v) return watchUrl(v)
  // 剪藏设置 › 配对「新配对的范围」选了只这一页（task-m73jf）：写这一页的网址
  return normalizeClip(pluginInfo('clip')?.settings).scope === 'page' ? stripHash(url) : bookPrefix(url)
}

/**
 * 这个网址算哪几篇配的：视频网站只认配了这个视频的（同一个视频换了写法、带时间也认；以前整个视频网站配的那篇不算，那个视频第一次剪时再问）；
 * 别的网站是配了这个网站（或这一页）的；不是 http(s) 的网页一篇都不算。
 * 找配对只有这一段（task-mwqm7 合成一段）：竖排标签上的小笔记图标列出这几篇，剪藏小窗、地址框配对小牌、⌥⌘P 用 pairedOf 从里面挑一篇
 */
export function pairedNotes(url: string, map: ReadonlyMap<string, string> = pairsNow()): string[] {
  if (!/^https?:\/\//i.test(url)) return []
  return pairedFor(url, map)
}

/**
 * 这个网页配对的那篇；没配对是 null。center：中间开着的那篇（几篇都配了时它优先）；have：库里还有这一篇
 */
export function pairedOf(url: string, center: string | null, have: (path: string) => boolean): string | null {
  const paired = pairedNotes(url).filter(have)
  if (!paired.length) return null
  return center && paired.includes(center) ? center : paired[0]!
}

/** 配对、最近的文件夹变了就重画（地址栏小牌、右栏「笔记」标签、小条上说剪进哪篇） */
export function useTargets(): number {
  usePairs()
  return useSyncExternalStore(
    (cb) => (subs.add(cb), () => void subs.delete(cb)),
    () => version,
  )
}
