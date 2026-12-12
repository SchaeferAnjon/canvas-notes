/**
 * 第一次启动自动装的插件（2026-12-11 用户定「不问就装」：「不管谁安装这个软件 都会安装上这三个插件」；同日改成先不装 AdBlock）。
 * - 在后台从 Chrome 应用商店装，和商店页点「安装」同一条路（extensions.ts installFromStore：下载、验商店签名、解包、加载），
 *   装好默认开（BUNDLED 的 enabled）；网页栏那排新装的默认固定（renderer/web/ActionButtons.tsx）。
 * - 装上了的，界面左栏底部说一句「已安装「…」」，带「管理」（renderer/web/ext-auto-notice.ts）。
 * - 没网、装失败：不报错，各自记着（web/extensions-bundled.json），没网的这次开着软件时每 10 分钟再试，别的下次启动再装。
 * - 用户移除了：记成 removed，不再自动装（照 Chrome 对顺带装的插件的做法）；用户自己从商店页或导入再装上，就记回 installed。
 *   用户 Chrome 里已经有、已经导入过的不重复装（记成 installed，来源照旧是那个 Chrome 用户）。
 * - 装上的记成随软件装的（extensions.ts 的 bundled）：插件第一次起来收到的 onInstalled 是 chrome_update 不是 install，
 *   和从 Chrome 导入一样不开欢迎页、介绍页（lifecycle.ts，task-9ht1l）。
 * 测试：测试模式只在给了 CN_EXT_BUNDLED=<id,id>（换掉要装的名单）和 CN_CRX_URL（本机假商店）时装。
 */
import { atomicWriteSync } from '@cn/atomic'
import { ipcMain, webContents } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ExtensionInfo } from '../../shared/web-api'
import { E2E } from '../test-mode'
import { isNetworkError } from './chrome-store'

/** 要装哪几个、装好开不开：改这里 */
export const BUNDLED: readonly { id: string; name: string; enabled: boolean }[] = [
  { id: 'bpoadfkcbjbfhfodiogcnhhhpibjhbnh', name: '沉浸式翻译', enabled: true },
  { id: 'jpbjcnkcffbooppibceonlgknpkniiff', name: 'Global Speed', enabled: true },
  // AdBlock（gighmmpiobklfepjocnamgkkbiglidom）先不装：软件自带的拦广告做全以后可能就不需要了，用户要用自己在插件页装（2026-12-11）。
  // 要装的话加一行 { id: 'gighmmpiobklfepjocnamgkkbiglidom', name: 'AdBlock', enabled: … }；默认开之前先修好拦截规则匹配的卡顿（0.5.19）
]

/** Extensions 里用到的几样（公开的那几个方法） */
export interface BundledHost {
  list(): Promise<ExtensionInfo[]>
  installFromStore(id: string, opts?: { bundled?: boolean }): Promise<ExtensionInfo>
  setEnabled(id: string, enabled: boolean): Promise<ExtensionInfo[]>
}

type State = Record<string, { state: 'installed' | 'removed' | 'failed'; at: string; error?: string }>

/** 界面还没听上时先排着：界面一起来、收到 web:ext-auto-installed 时来取（web:ext-auto-installed-take） */
const pendingNames: string[] = []
// 界面起来时就来取（可能早于网页那一块建好），所以在载入这个文件时就接上
ipcMain.handle('web:ext-auto-installed-take', () => pendingNames.splice(0))

export class BundledInstall {
  private retry: ReturnType<typeof setTimeout> | null = null

  constructor(
    /** <设置目录>/web */
    private webDir: string,
    private ext: BundledHost,
    private run: <T>(job: () => Promise<T>) => Promise<T>,
  ) {}

  private get file() {
    return join(this.webDir, 'extensions-bundled.json')
  }

  private list() {
    const ids = E2E ? process.env.CN_EXT_BUNDLED?.split(',').filter((x) => /^[a-p]{32}$/.test(x)) : undefined
    return ids ? ids.map((id) => ({ id, name: id, enabled: true })) : BUNDLED
  }

  private read(): State {
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as State
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}
      throw e
    }
  }

  start(): void {
    // 测试模式：只在测试点了名单（CN_EXT_BUNDLED）、给了假商店（CN_CRX_URL）时装，不对外连
    if (E2E && !(process.env.CN_EXT_BUNDLED && process.env.CN_CRX_URL)) return
    const t = setTimeout(() => void this.run(() => this.install()).catch((e: unknown) => console.warn('[ext-bundled] 自动安装出错', e)), 3000)
    t.unref?.()
  }

  /** 装一遍还没装、没被移除的；回这一遍装上的名字 */
  async install(): Promise<string[]> {
    const state = this.read()
    const have = new Set((await this.ext.list()).map((x) => x.id))
    const now = new Date().toISOString()
    const names: string[] = []
    let offline = false
    for (const b of this.list()) {
      const was = state[b.id]?.state
      if (have.has(b.id)) {
        if (was !== 'installed') state[b.id] = { state: 'installed', at: now }
        continue
      }
      // 装过、后来没了：用户移除的，不装回来
      if (was === 'installed' || was === 'removed') {
        if (was === 'installed') state[b.id] = { state: 'removed', at: now }
        continue
      }
      try {
        const info = await this.ext.installFromStore(b.id, { bundled: true })
        if (!b.enabled) await this.ext.setEnabled(b.id, false)
        state[b.id] = { state: 'installed', at: now }
        names.push(info.name)
      } catch (e) {
        const error = String((e as Error).message ?? e)
        state[b.id] = { state: 'failed', at: now, error }
        if (isNetworkError(e)) offline = true
        console.warn(`[ext-bundled] ${b.name}（${b.id}）没装上，下次再装：${error}`)
      }
    }
    atomicWriteSync(this.file, JSON.stringify(state, null, 2))
    console.info(`[ext-bundled] 装上 ${names.length} 个：${names.join('、') || '无'}`)
    if (names.length) {
      pendingNames.push(...names)
      for (const wc of webContents.getAllWebContents()) if (wc.getType() === 'window' && !wc.isDestroyed() && !wc.getURL().startsWith('chrome-extension:')) wc.send('web:ext-auto-installed')
    }
    if (offline && !this.retry) {
      this.retry = setTimeout(() => {
        this.retry = null
        void this.run(() => this.install()).catch((e: unknown) => console.warn('[ext-bundled] 自动安装出错', e))
      }, 10 * 60_000)
      this.retry.unref?.()
    }
    return names
  }
}
