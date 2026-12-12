/**
 * 拦广告界面这边共用的：每个网页拦了几条（主进程按网页数好推过来）、规则的状态、设置、几样动作（暂停、框选隐藏、报告）。
 * 网页栏图标的角标、小窗、设置整页都从这里取，同一份。
 */
import { showToast } from '@cn/design/toast'
import { useEffect, useSyncExternalStore } from 'react'
import { addRule, type AdblockSettings, LISTS, type AdblockStatus, normalizeAdblock, type PageCount, siteOf, toggleSite } from '../../../shared/plugins/adblock'
import { t } from '../../../shared/i18n'
import { errText, pluginInfo, setPluginSettings, webHost } from '../host'
import type { WebPage } from '../types'

export const ID = 'adblock'

export const call = <T>(method: string, ...args: unknown[]) => window.cnPlugins.call<T>(ID, method, ...args)

/** 现在的设置（只读） */
export const settingsNow = (): AdblockSettings => normalizeAdblock(pluginInfo(ID)?.settings)

/** 开着的规则列表的名字（小窗底下、设置「常规」那一行）：多了写「+2」 */
export function listNames(): string {
  const s = settingsNow()
  const names: string[] = LISTS.filter((l) => s.lists[l.id]).map((l) => l.name)
  const more = names.length - 2 + s.subs.length
  return names.slice(0, 2).join(' · ') + (more > 0 ? ` +${more}` : '')
}

// ---------------------------------------------------------------- 每个网页拦了几条、规则的状态

let counts = new Map<number, { ads: number; tracking: number }>()
let status: AdblockStatus | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
let wired = false

function setCounts(list: PageCount[]) {
  const next = new Map(counts)
  for (const p of list) next.set(p.wcId, { ads: p.ads, tracking: p.tracking })
  counts = next
  emit()
}

function wire() {
  if (wired) return
  wired = true
  window.cnPlugins.on(ID, 'pages', (p) => setCounts(p as PageCount[]))
  window.cnPlugins.on(ID, 'status', (s) => ((status = s as AdblockStatus), emit()))
  // 插件关着时调不了：等开了主进程会推过来
  void call<AdblockStatus>('status').then((s) => ((status = s), emit()), () => undefined)
  void call<PageCount[]>('pages').then(setCounts, () => undefined)
}

function useStore<T>(get: () => T): T {
  useEffect(wire, [])
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    get,
  )
}

/** 这一页拦了几条（网络请求：广告、跟踪） */
export function useCount(wcId: number | undefined): { ads: number; tracking: number } | null {
  const all = useStore(() => counts)
  return wcId === undefined ? null : (all.get(wcId) ?? null)
}

export function useStatus(): AdblockStatus | null {
  return useStore(() => status)
}

/** 状态刷一下（设置里点了「立即更新」、改了列表以后主进程回的） */
export function setStatus(s: AdblockStatus) {
  status = s
  emit()
}

// ---------------------------------------------------------------- 动作

/**
 * 改了列表、订阅、自定义规则：存好就回（提示、撤销马上能用），主进程在后台对上（缺的列表去取，在单独的进程里重新合成，要一两秒）；
 * applied 是对上了的时候（撤销框选隐藏要等它再重新载入）
 */
export async function saveAndApply(patch: Partial<AdblockSettings>): Promise<{ applied: Promise<void> }> {
  await setPluginSettings(ID, patch as Record<string, unknown>)
  const applied = call<AdblockStatus>('apply').then(setStatus)
  applied.catch((e) => webHost()?.notice(errText(e)))
  return { applied }
}

/** 设置里说了重新载入才重新载入这一页 */
const reloadIf = (s: AdblockSettings) => s.reload && webHost()?.view()?.reload()

/** 在这个网站暂停 / 恢复：改例外网站，重新载入这一页（设置里关了自动重新载入就不），底下提示能撤销 */
export function togglePause(page: WebPage | null) {
  const site = siteOf(page?.url)
  if (!site) return
  const before = settingsNow()
  const r = toggleSite(before, site, Date.now())
  const undo = () =>
    void setPluginSettings(ID, { allow: before.allow, allowAt: before.allowAt }).then(
      () => reloadIf(settingsNow()),
      (e) => webHost()?.notice(errText(e)),
    )
  void setPluginSettings(ID, { allow: r.allow, allowAt: r.allowAt }).then(
    () => {
      reloadIf(settingsNow())
      showToast({
        key: 'adblock',
        tone: 'ok',
        testId: 'adblock-toast',
        text: r.paused ? t('已暂停拦截 · {site}', { site: r.hit }) : t('已恢复拦截 · {site}', { site: r.hit }),
        nonce: Date.now(),
        actions: [{ label: t('撤销'), icon: 'discard', run: undo }],
      })
    },
    (e) => webHost()?.notice(errText(e)),
  )
}

/** 隐藏页面上的元素：在网页上框选一块，存成这个网站的一条自定义规则（网站##选择器），底下提示能撤销 */
export async function pickElement(page: WebPage | null) {
  const h = webHost()
  if (!page || !siteOf(page.url)) return h?.notice(t('先打开一个网页'))
  h?.show()
  h?.view()?.focus()
  try {
    const got = await call<{ selector: string; site: string } | null>('pick', page.wcId, { title: t('隐藏页面上的元素'), cancel: t('取消') })
    if (!got) return
    const before = settingsNow().custom
    await saveAndApply({ custom: addRule(before, `${got.site}##${got.selector}`) })
    showToast({
      key: 'adblock',
      tone: 'ok',
      testId: 'adblock-toast',
      text: t('已隐藏元素'),
      nonce: Date.now(),
      actions: [{ label: t('撤销'), icon: 'discard', run: () => void saveAndApply({ custom: before }).then((r) => r.applied).then(() => webHost()?.view()?.reload(), (e) => h?.notice(errText(e))) }],
    })
  } catch (e) {
    h?.notice(errText(e))
  }
}

/** 报告这个网页的问题：网址拷进剪贴板，新标签页打开 EasyList 的报告页 */
export async function reportPage(page: WebPage | null) {
  const h = webHost()
  if (!page || !siteOf(page.url)) return h?.notice(t('先打开一个网页'))
  try {
    const r = await call<{ open: string | null }>('report', page.url)
    if (r.open) h?.open(r.open, true)
    showToast({ key: 'adblock', tone: 'ok', testId: 'adblock-toast', text: t('已拷贝网址'), nonce: Date.now() })
  } catch (e) {
    h?.notice(errText(e))
  }
}
