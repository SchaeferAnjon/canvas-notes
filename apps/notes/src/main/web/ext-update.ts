/**
 * 商店插件自动更新，照 Chrome（chrome/browser/extensions/updater/extension_updater.cc）：
 * - 管哪些：manifest 的 update_url 是 Chrome 应用商店的（从用户 Chrome 导入的商店插件都写着它），或者没写 update_url、
 *   是在这里从商店装的。开发者模式加载的（没有 update_url、不是商店装的）、update_url 指向别处的不管。
 * - 怎么问：Chrome 的更新协议 update2/crx（response=updatecheck，每个插件一个 x=id%3D<id>%26v%3D<当前版本>%26uc，一次问一批），
 *   答 XML：<app appid=…><updatecheck status="ok" version=… codebase=… hash_sha256=…/>，没新版是 status="noupdate"。
 *   有新版才下载：下载、验签（要商店签名）、解包复用 chrome-store.ts 的 downloadCrx、unpackCrxTo。
 * - 什么时候：加载完过 1 分钟查一次，之后每 5 小时（Chrome 的默认值，上下浮动 20%）。没网、服务器不答就跳过，下次再查。
 * - 怎么换：新版先解到 web/extension-updates/<id>/，核对（id、版本和服务器说的一样、比现在的新）再换：旧文件夹挪进回收处
 *   （chrome-store.ts recycleOld），新的换上，记下新版本，开着的重新加载；加载不起来就换回旧版。一个插件失败不影响别的。
 * - 正在用的（插件自己的页面开着：弹窗、设置页、侧边栏、开成网页标签的）先不换，每分钟看一次，不用了再换；一直在用就等下次启动，
 *   启动时加载之前先换上（applyPending）。
 * - 新版要的权限比旧版多（shared/extension-apis.ts permissionIncrease，照 Chromium 的判法）：下好、验过签、放在暂存处，但不换，
 *   旧版照常用；插件面板那一行写「新版本需要更多权限」，「查看」列出多了哪几项，「接受」才换上，「取消」留旧版、这一版不再问，
 *   再出新版再问（approvals、accept、decline；答的记在 web/extension-update-answers.json）。
 *   Chrome 是先停用插件等用户同意；这里不停用，用户手上的插件不会因为一次更新突然不能用。
 * 测试：CN_EXT_UPDATE_URL 指到本机假更新服务器；测试模式里 CN_EXT_UPDATE_FIRST_MS、CN_EXT_UPDATE_EVERY_MS 改第一次和以后多久查一次。
 * 测试模式没给 CN_EXT_UPDATE_URL 时不查（e2e 不对外连）。
 */
import { ipcMain, type Session, webContents } from 'electron'
import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import type { ExtUpdateApproval } from '../../shared/web-api'
import { FROM_STORE, permissionIncrease, permissionWarningIn } from '../../shared/extension-apis'
import { uiLang } from '../../shared/i18n'
import { E2E } from '../test-mode'
import { localizedName, type Manifest } from './chrome-data'
import { downloadCrx, isNetworkError, isStoreUpdateUrl, recycleOld, unpackCrxTo, updateServer } from './chrome-store'
import { BundledInstall, type BundledHost } from './ext-bundled'

/** Extensions（extensions.ts）里一条插件记录：这里改 version、name */
export interface StoreRecord {
  id: string
  name: string
  version: string
  enabled: boolean
  from?: string
}

/** Extensions 交给这里的：记录（活的那份）、存、卸下、加载、加载后的 id */
export interface StoreHost {
  ses: Session
  /** <设置目录>/web/extensions */
  root: string
  records(): StoreRecord[]
  save(): void
  unload(id: string): void
  load(id: string): Promise<void>
  runtimeId(id: string): string | undefined
}

const HOUR = 3600_000
const testMs = (name: string, dflt: number) => (E2E && Number(process.env[name]) > 0 ? Number(process.env[name]) : dflt)

/** Chrome 的版本号：最多 4 段数字。a 比 b 新回正数 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

export interface UpdateInfo {
  id: string
  version: string
  codebase: string
  sha256?: string
}

/** 更新服务器答的 XML（gupdate 协议 2.0）→ 有新版的那些 */
export function parseUpdateXml(xml: string): UpdateInfo[] {
  const out: UpdateInfo[] = []
  const attrs = (s: string) => Object.fromEntries([...s.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1]!, unescapeXml(m[2]!)]))
  for (const app of xml.matchAll(/<app\b([^>]*)>([\s\S]*?)<\/app>/g)) {
    const id = attrs(app[1]!).appid
    const uc = /<updatecheck\b([^>]*?)\/?>/.exec(app[2]!)
    if (!id || !uc) continue
    const a = attrs(uc[1]!)
    if (a.status !== 'ok' || !a.version || !a.codebase) continue
    out.push({ id, version: a.version, codebase: a.codebase, ...(a.hash_sha256 ? { sha256: a.hash_sha256 } : {}) })
  }
  return out
}

const unescapeXml = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_m, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]!)

const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) as Manifest

export class StoreUpdates {
  private timer: ReturnType<typeof setTimeout> | null = null
  private pendingTimer: ReturnType<typeof setInterval> | null = null

  constructor(
    private host: StoreHost,
    /** 和第一次启动自动装排同一条队（同一时间只做一件） */
    private run: <T>(job: () => Promise<T>) => Promise<T>,
  ) {}

  private get staging() {
    return join(this.host.root, '..', 'extension-updates')
  }

  private dir(id: string) {
    return join(this.host.root, id)
  }

  /** 用户对要更多权限的新版本答过的：id → 哪一版、接受还是取消 */
  private get answersFile() {
    return join(this.host.root, '..', 'extension-update-answers.json')
  }

  private answers(): Record<string, { version: string; answer: 'accepted' | 'declined' }> {
    try {
      return JSON.parse(readFileSync(this.answersFile, 'utf8'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}
      throw e
    }
  }

  private answer(id: string, version: string, answer: 'accepted' | 'declined') {
    const all = this.answers()
    all[id] = { version, answer }
    atomicWriteSync(this.answersFile, JSON.stringify(all, null, 2))
  }

  /** 暂存处那一版的 manifest；没有就 null */
  private staged(id: string): Manifest | null {
    try {
      return readJson(join(this.staging, id, 'manifest.json'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  }

  /** 新版要的权限比现在的多、用户还没接受：多出来的那几项（权限名、网址规则）；不用问是空数组 */
  private moreAsked(id: string, cur: Manifest, next: Manifest): string[] {
    const more = permissionIncrease(cur as never, next as never)
    if (!more.length) return []
    const a = this.answers()[id]
    return a?.answer === 'accepted' && a.version === next.version ? [] : more
  }

  /** 等用户确认的更新（插件面板那一行「新版本需要更多权限」） */
  approvals(): ExtUpdateApproval[] {
    const out: ExtUpdateApproval[] = []
    if (!existsSync(this.staging)) return out
    for (const id of readdirSync(this.staging)) {
      if (!/^[a-p]{32}$/.test(id)) continue
      const rec = this.host.records().find((r) => r.id === id)
      const next = this.staged(id)
      if (!rec || !next) continue
      let cur: Manifest
      try {
        cur = readJson(join(this.dir(id), 'manifest.json'))
      } catch {
        continue
      }
      if (compareVersions(String(next.version), String(cur.version)) <= 0) continue
      const more = this.moreAsked(id, cur, next)
      if (more.length) out.push({ id, name: rec.name, from: String(cur.version), to: String(next.version), added: [...new Set(more.map((p) => permissionWarningIn(p, uiLang())))] })
    }
    return out
  }

  /** 用户接受了：记下这一版，换上（正在用的等不用了再换） */
  accept(id: string): Promise<'done' | 'waiting' | 'approval'> {
    return this.run(async () => {
      const next = this.staged(id)
      if (!next) throw new Error('没有等确认的新版本')
      this.answer(id, String(next.version), 'accepted')
      const r = await this.apply(id)
      if (r === 'waiting') this.watchPending()
      return r
    })
  }

  /** 用户取消了：留旧版，这一版不再问（暂存的拿掉），再出新版再问 */
  decline(id: string): Promise<void> {
    return this.run(async () => {
      const next = this.staged(id)
      if (!next) return
      this.answer(id, String(next.version), 'declined')
      rmSync(join(this.staging, id), { recursive: true, force: true })
    })
  }

  /** 启动时、加载之前：上次下好、因为正在用没换上的新版先换上 */
  async applyPending(): Promise<void> {
    if (!existsSync(this.staging)) return
    for (const id of readdirSync(this.staging)) {
      if (!/^[a-p]{32}$/.test(id)) continue
      try {
        await this.apply(id)
      } catch (e) {
        console.warn(`[ext-update] 换上 ${id} 的新版失败`, e)
      }
    }
  }

  start(): void {
    // 测试模式没给假更新服务器：不查（不对外连）
    if (E2E && !process.env.CN_EXT_UPDATE_URL) return
    this.schedule(testMs('CN_EXT_UPDATE_FIRST_MS', 60_000))
  }

  private schedule(ms: number) {
    this.timer = setTimeout(() => {
      void this.run(() => this.check())
        .catch((e: unknown) => console.warn('[ext-update] 查更新出错', e))
        .finally(() => this.schedule(testMs('CN_EXT_UPDATE_EVERY_MS', 5 * HOUR * (0.8 + Math.random() * 0.4))))
    }, ms)
    this.timer.unref?.()
  }

  /** 要查的：商店的插件和它文件夹里的版本 */
  private candidates(): { id: string; version: string }[] {
    const out: { id: string; version: string }[] = []
    for (const r of this.host.records()) {
      if (!/^[a-p]{32}$/.test(r.id)) continue
      let m: Manifest
      try {
        m = readJson(join(this.dir(r.id), 'manifest.json'))
      } catch {
        // 文件夹不见了、manifest 坏了：插件面板里已经报了，这里不管
        continue
      }
      const store = isStoreUpdateUrl(m.update_url) || (m.update_url === undefined && r.from === FROM_STORE)
      if (store && typeof m.version === 'string') out.push({ id: r.id, version: m.version })
    }
    return out
  }

  /** 查一遍：问、下有新版的、换上。回这一遍的结果（日志、测试看） */
  async check(): Promise<{ asked: number; updated: string[]; waiting: string[]; approval: string[]; failed: string[]; offline: boolean }> {
    const res = { asked: 0, updated: [] as string[], waiting: [] as string[], approval: [] as string[], failed: [] as string[], offline: false }
    const list = this.candidates()
    res.asked = list.length
    if (!list.length) return res
    let found: UpdateInfo[] = []
    try {
      // 网址别太长：一次问 25 个
      for (let i = 0; i < list.length; i += 25) found.push(...(await this.ask(list.slice(i, i + 25))))
    } catch (e) {
      res.offline = true
      console.warn(`[ext-update] 查更新失败，下次再查：${String((e as Error).message ?? e)}`)
      return res
    }
    for (const u of found) {
      const cur = list.find((x) => x.id === u.id)
      if (!cur || compareVersions(u.version, cur.version) <= 0) continue
      // 用户取消过这一版：不再下、不再问
      const a = this.answers()[u.id]
      if (a?.answer === 'declined' && a.version === u.version) continue
      try {
        // 已经下好、在等用户确认的同一版：不再下
        if (this.staged(u.id)?.version !== u.version) await this.stage(u)
        const r = await this.apply(u.id)
        ;(r === 'waiting' ? res.waiting : r === 'approval' ? res.approval : res.updated).push(u.id)
      } catch (e) {
        res.failed.push(u.id)
        if (isNetworkError(e)) res.offline = true
        console.warn(`[ext-update] ${u.id} 更新到 ${u.version} 失败，旧版照用：${String((e as Error).message ?? e)}`)
      }
    }
    if (res.waiting.length) this.watchPending()
    // 开着的插件面板跟着变（ExtUpdateAsk.tsx）
    if (res.approval.length) for (const wc of webContents.getAllWebContents()) if (wc.getType() === 'window' && !wc.isDestroyed()) wc.send('web:ext-update-approvals')
    console.info(
      `[ext-update] 查了 ${res.asked} 个，有新版 ${found.length} 个，换上 ${res.updated.length} 个，等不用了再换 ${res.waiting.length} 个，要更多权限等确认 ${res.approval.length} 个，失败 ${res.failed.length} 个`,
    )
    return res
  }

  private async ask(list: { id: string; version: string }[]): Promise<UpdateInfo[]> {
    const xs = list.map((x) => `x=${encodeURIComponent(`id=${x.id}&v=${x.version}&uc`)}`).join('&')
    const url = `${updateServer()}?response=updatecheck&prodversion=${process.versions.chrome}&acceptformat=crx3&${xs}`
    const res = await this.host.ses.fetch(url, { signal: AbortSignal.timeout(30_000), bypassCustomProtocolHandlers: true })
    if (!res.ok) throw new Error(`更新服务器答 ${res.status}`)
    return parseUpdateXml(await res.text())
  }

  /** 下新版、验签、解到暂存处，核对 id、版本 */
  private async stage(u: UpdateInfo): Promise<void> {
    const url = new URL(u.codebase)
    if (url.protocol !== 'https:' && !(E2E && url.protocol === 'http:')) throw new Error(`下载地址不是 https：${u.codebase}`)
    const buf = await downloadCrx(this.host.ses, u.id, { url: u.codebase, ...(u.sha256 ? { sha256: u.sha256 } : {}) })
    const to = join(this.staging, u.id)
    const m = unpackCrxTo(buf, u.id, to)
    if (m.version !== u.version) {
      rmSync(to, { recursive: true, force: true })
      throw new Error(`下载到的是 ${String(m.version)} 版，更新服务器说的是 ${u.version} 版`)
    }
  }

  /** 插件自己的页面开着（弹窗、设置页、侧边栏、开成网页标签的）；后台页不算 */
  private inUse(runtimeId: string): boolean {
    const prefix = `chrome-extension://${runtimeId}/`
    return webContents.getAllWebContents().some((wc) => !wc.isDestroyed() && wc.getType() !== 'backgroundPage' && wc.getURL().startsWith(prefix))
  }

  /** 暂存处的新版换上去：'done' 换好了（或不用换了），'waiting' 正在用、等一会儿，'approval' 要更多权限、等用户接受 */
  private async apply(id: string): Promise<'done' | 'waiting' | 'approval'> {
    const staged = join(this.staging, id)
    if (!existsSync(staged)) return 'done'
    const rec = this.host.records().find((r) => r.id === id)
    const next = readJson(join(staged, 'manifest.json'))
    let cur: Manifest | null = null
    try {
      cur = readJson(join(this.dir(id), 'manifest.json'))
    } catch {
      // 旧的不在了：直接换上
    }
    // 插件已经移除了，或者已经是这一版、更新的（期间从商店页又装过）：暂存的不要了
    if (!rec || (cur && compareVersions(String(next.version), String(cur.version)) <= 0)) {
      rmSync(staged, { recursive: true, force: true })
      return 'done'
    }
    if (cur && this.moreAsked(id, cur, next).length) return 'approval'
    const runtimeId = this.host.runtimeId(id)
    if (runtimeId && this.inUse(runtimeId)) return 'waiting'
    const old = { version: rec.version, name: rec.name }
    if (runtimeId) this.host.unload(id)
    const recycled = cur ? recycleOld(this.dir(id)) : null
    try {
      renameSync(staged, this.dir(id))
    } catch (e) {
      if (recycled) renameSync(recycled, this.dir(id))
      if (runtimeId) await this.host.load(id)
      throw e
    }
    rec.version = String(next.version)
    rec.name = (await localizedName(this.dir(id), next)) || rec.name
    this.host.save()
    if (!rec.enabled) return 'done'
    await this.host.load(id)
    if (this.host.runtimeId(id) || !recycled) return 'done'
    // 新版加载不起来：换回旧版
    this.host.unload(id)
    renameSync(this.dir(id), `${staged}.failed-${process.pid}`)
    renameSync(recycled, this.dir(id))
    rmSync(`${staged}.failed-${process.pid}`, { recursive: true, force: true })
    Object.assign(rec, old)
    this.host.save()
    await this.host.load(id)
    throw new Error(`新版 ${String(next.version)} 加载不起来，已换回 ${old.version}`)
  }

  /** 有在用、没换上的：每分钟看一次 */
  private watchPending() {
    if (this.pendingTimer) return
    this.pendingTimer = setInterval(() => {
      void this.run(async () => {
        const left = existsSync(this.staging) ? readdirSync(this.staging).filter((id) => /^[a-p]{32}$/.test(id)) : []
        let waiting = 0
        for (const id of left) {
          try {
            if ((await this.apply(id)) === 'waiting') waiting++
            else console.info(`[ext-update] ${id} 不用了，已换上新版`)
          } catch (e) {
            console.warn(`[ext-update] 换上 ${id} 的新版失败，旧版照用`, e)
          }
        }
        if (!waiting && this.pendingTimer) (clearInterval(this.pendingTimer), (this.pendingTimer = null))
      })
    }, testMs('CN_EXT_UPDATE_PENDING_MS', 60_000))
    this.pendingTimer.unref?.()
  }
}

/**
 * extensions.ts loadAll 的挂钩：上次下好、没换上的新版先换上；回一个 start，全加载完叫它，开始自动更新和第一次启动自动装
 */
export async function storeJobs(host: StoreHost, ext: BundledHost): Promise<{ start(): void }> {
  let queue: Promise<unknown> = Promise.resolve()
  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const p = queue.then(job)
    queue = p.catch(() => {})
    return p
  }
  const updates = new StoreUpdates(host, run)
  await updates.applyPending()
  // 插件面板：等确认的更新（要更多权限的新版本）、接受、取消
  ipcMain.handle('web:ext-update-approvals', () => updates.approvals())
  ipcMain.handle('web:ext-update-accept', (_e, id: unknown) => {
    if (typeof id !== 'string' || !/^[a-p]{32}$/.test(id)) throw new Error('参数不对')
    return updates.accept(id)
  })
  ipcMain.handle('web:ext-update-decline', (_e, id: unknown) => {
    if (typeof id !== 'string' || !/^[a-p]{32}$/.test(id)) throw new Error('参数不对')
    return updates.decline(id)
  })
  const bundled = new BundledInstall(join(host.root, '..'), ext, run)
  return {
    start() {
      bundled.start()
      updates.start()
    },
  }
}
