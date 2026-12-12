/**
 * runtime.onInstalled / onStartup：Electron 加载插件时两个都不发（插件常在 onInstalled 里写默认设置，不发就一直是空的）。
 * 插件后台每次起来问一次（preload/ext-api.ts），这里照 Chrome 的规矩答：
 * - 这个版本还没发过：onInstalled（第一次是 install，换了版本是 update，带上旧版本）；
 * - 发过了、这次开软件还没起过：onStartup；
 * - 这次开软件已经起过（后台闲久了被停掉又起来）：什么都不发，Chrome 也不发。
 * 发过 onInstalled 的版本记在 lifecycle.json。
 * 从 Chrome 导入的插件（插件面板「从 Chrome 导入」拷来的，不算从应用商店装的）第一次起来发 chrome_update，不发 install：
 * 用户在 Chrome 里已经装过、看过欢迎页，install 会让十几个插件各开一个欢迎网页（task-hvl0d，导入 20 个开了 9 个，每个约 200 MB）；
 * 插件在 onInstalled 里做的初始化（建右键菜单、写默认设置）照样做。chrome_update 是 Chrome 自己升级时发的，意思就是「插件早装好了，浏览器换了」。
 * 第一次启动随软件从商店自动装的（ext-bundled.ts）也一样：用户没点过安装，插件就像浏览器自带的，不该开介绍页（沉浸式翻译 install 时开英文介绍页，
 * 别的 reason 只做初始化；Global Speed 不管哪种 reason 都只写默认设置，task-9ht1l）。用户自己在商店页点安装的照旧发 install。
 * 光发 chrome_update 不够：油猴、PrintFriendly 这类看自己存的东西（版本号、介绍页看过没有）决定开不开页，导入时插件在 Chrome 里的存储一起拷过来（chrome-data.ts 的 copyExtensionStorage，task-16jb3）。
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import type { Register } from './index'

export type LifecycleEvent = { event: 'onInstalled'; details: { reason: 'install' | 'update' | 'chrome_update'; previousVersion?: string } } | { event: 'onStartup' }

export class Lifecycle {
  private seen: Record<string, string>
  private started = new Set<string>()

  constructor(
    private file: string,
    private versionOf: (id: string) => string | null,
    /** 这个插件不是用户自己点安装的（从 Chrome 导入、第一次启动随软件自动装） */
    private notUserInstalled: (id: string) => boolean = () => false,
  ) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
      this.seen = raw && typeof raw === 'object' ? Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === 'string')) : {}
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[ext-api] lifecycle.json 读不懂，当作都没装过', (e as Error).message)
      this.seen = {}
    }
  }

  register(handle: Register) {
    handle('lifecycle', ({ extId }) => this.next(extId))
  }

  /** 插件后台这次起来该收哪个事件 */
  next(id: string): LifecycleEvent | null {
    const version = this.versionOf(id)
    if (!version) return null
    const prev = this.seen[id]
    if (prev !== version) {
      this.seen[id] = version
      this.started.add(id)
      this.save()
      return { event: 'onInstalled', details: prev ? { reason: 'update', previousVersion: prev } : this.notUserInstalled(id) ? { reason: 'chrome_update' } : { reason: 'install' } }
    }
    if (this.started.has(id)) return null
    this.started.add(id)
    return { event: 'onStartup' }
  }

  forget(id: string) {
    delete this.seen[id]
    this.started.delete(id)
    this.save()
  }

  private save() {
    mkdirSync(dirname(this.file), { recursive: true })
    atomicWriteSync(this.file, JSON.stringify(this.seen, null, 2))
  }
}
