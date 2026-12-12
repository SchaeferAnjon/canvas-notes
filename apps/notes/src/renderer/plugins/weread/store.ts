/**
 * 微信读书界面这半共用的：登录和同步状态（主进程推 'status' 就刷新）、右栏这个网页在读的书（推 'book' 就重问）、
 * 认网页是不是微信读书（网站地址用主进程给的入口，测试时是本机的假网站）、在右栏打开微信读书。
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { WEREAD, type WereadPageBook, type WereadStatus } from '../../../shared/plugins/weread'
import { app } from '../../ctx/actions'
import { entryTarget, errText, pluginInfo } from '../host'
import type { WebPage } from '../types'

export const ID = 'weread'

export const call = <T,>(method: string, arg?: unknown) => window.cnPlugins.call<T>(ID, method, arg)

/** 微信读书网站的地址（https://weread.qq.com；测试时主进程按 CN_WEREAD_ORIGIN 换成假网站，从入口的网址拿） */
const origin = () => new URL(pluginInfo(ID)?.entry?.url ?? WEREAD.entry!.url).origin

/** 这个网页在不在微信读书网站上；reader 是阅读页（/web/reader/…） */
export function siteOf(url: string | undefined): { site: boolean; reader: boolean } {
  if (!url) return { site: false, reader: false }
  try {
    const u = new URL(url)
    const site = u.origin === origin()
    return { site, reader: site && /^\/web\/reader\/[\w-]+/.test(u.pathname) }
  } catch {
    return { site: false, reader: false }
  }
}

/** 右栏打开微信读书的书架（没登录时微信读书自己显示扫码页）：已经开着就切过去 */
export function openWeread() {
  const t = entryTarget(pluginInfo(ID)?.entry ?? WEREAD.entry!)
  app().openInWeb(t.url, t.reuse)
}

// ---------------------------------------------------------------- 登录和同步状态

let status: WereadStatus | null = null
let asked = false
const subs = new Set<() => void>()
const setStatus = (s: WereadStatus) => {
  status = s
  subs.forEach((f) => f())
}
function listen() {
  if (asked || !window.cnPlugins) return
  asked = true
  window.cnPlugins.on(ID, 'status', (s) => setStatus(s as WereadStatus))
  void call<WereadStatus>('status').then(setStatus, () => (asked = false))
}

/** 登录和同步状态（小窗右上、底下，设置 › 账户） */
export function useWereadStatus(): WereadStatus | null {
  useEffect(listen, [])
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => status,
  )
}

/** 重新问一次登录（打开小窗、设置页时：右栏刚登录过的话马上变） */
export const refreshStatus = () => call<WereadStatus>('status').then(setStatus)

/** 立即同步：有笔记的书里上次同步以后动过的一本本写进「阅读」 */
export const syncAll = () => call<WereadStatus>('syncAll').then(setStatus)

// ---------------------------------------------------------------- 这个网页在读的书

/** 右栏这个网页在读的书（不是阅读页、还没认出来是 null）；主进程说换了书、同步完了就重问 */
export function usePageBook(page: WebPage | null): [WereadPageBook | null, (b: WereadPageBook | null) => void] {
  const reader = siteOf(page?.url).reader
  const [book, setBook] = useState<WereadPageBook | null>(null)
  useEffect(() => {
    if (!page || !reader) return setBook(null)
    let live = true
    const ask = () => void call<WereadPageBook | null>('book', { wcId: page.wcId }).then((b) => live && setBook(b), () => undefined)
    ask()
    const off = window.cnPlugins.on(ID, 'book', ask)
    return () => {
      live = false
      off()
    }
  }, [page?.wcId, page?.url, reader])
  return [book, setBook]
}

/** 同步这本书：回这本书的新样子 */
export const syncBook = (wcId: number) => call<WereadPageBook | null>('syncBook', { wcId })

export { errText }
