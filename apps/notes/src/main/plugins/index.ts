/**
 * 内置插件的主进程入口：把插件表接到 ipc 上。main/index.ts 只调 setupPlugins。
 * 加一个内置插件：在 PLUGINS 里加一行（主进程这半），界面那半加到 renderer/plugins/index.ts。
 */
import { app, type BrowserWindow, ipcMain, type IpcMainInvokeEvent, session } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { askFast } from '../ai'
import { fastEngine } from '../agent'
import type { Vault } from '../vault'
import { isOurWebview, ourWebviews } from '../web'
import { webRequestChain } from '../web/web-request-chain'
import { E2E } from '../test-mode'
import type { PluginSpec } from '@cn/plugin-api/manifest'
import adblockManifest from '../../../plugins/adblock/manifest.json'
import { adblockMain } from '../../../plugins/adblock/main'
import { NO_ICON, PluginSpecs, setPluginSpecs } from './spec'
import { starOf } from '@cn/plugin-api'
import { trustedPlugin } from './spec/trusted'
import clipManifest from '../../../plugins/clip/manifest.json'
import { clipMain } from '../../../plugins/clip/main'
import courseNotesManifest from '../../../plugins/course-notes/manifest.json'
import { courseNotesMain } from '../../../plugins/course-notes/main'
import bookmarksManifest from '../../../plugins/bookmarks/manifest.json'
import { bookmarksMain } from '../../../plugins/bookmarks/main'
import { fakeCli, realCli } from './cli'
import { setToolGate } from './ai-tools'
import { type CallContext, type MainPlugin, PluginRegistry } from './host'
import translateManifest from '../../../plugins/translate/manifest.json'
import { translateMain } from '../../../plugins/translate/main'
import videoManifest from '../../../plugins/video/manifest.json'
import { videoMain } from '../../../plugins/video/main'
import wereadManifest from '../../../plugins/weread/manifest.json'
import { wereadMain } from '../../../plugins/weread/main'
import { type LatestWriter, latestWriter } from '@cn/atomic'

/**
 * 插件面板、设置 › 插件、网页栏那一排都按这个顺序：剪藏、视频、翻译、拦广告、微信读书、书签管家（task-0cdg7）。
 * 七个都照插件规范写（apps/notes/plugins/<编号>：manifest.json + 只引 @cn/plugin-api 的几半），经 spec/trusted.ts 接进来
 */
function builtinPlugins(specs: PluginSpecs, setSettings: (id: string, patch: Record<string, unknown>) => void): MainPlugin<never>[] {
  const deps = {
    watchdog: specs.watchdog,
    api: (id: string) => specs.trustedApi({ id, name: builtinSpecs.get(id)?.name ?? id }),
    session: () => session.fromPartition('persist:web'),
    isAppPage: isOurWebview,
    requests: webRequestChain,
    testMode: E2E,
    appVersion: app.getVersion(),
    setSettings,
  }
  const trusted = <S,>(manifest: unknown, entry: Parameters<typeof trustedPlugin<S>>[1]) => {
    const p = trustedPlugin(manifest, entry, deps)
    builtinSpecs.set(entry.id, p.spec)
    if (starOf(manifest)) NO_ICON.add(entry.id)
    return p
  }
  const adblock = trusted(adblockManifest, adblockMain)
  const clip = trusted(clipManifest, clipMain)
  const video = trusted(videoManifest, videoMain)
  const translate = trusted(translateManifest, translateMain)
  const weread = trusted(wereadManifest, wereadMain)
  const bookmarks = trusted(bookmarksManifest, bookmarksMain)
  const courseNotes = trusted(courseNotesManifest, courseNotesMain)
  return [clip, video, translate, adblock, weread, bookmarks, courseNotes].map((p) => p as unknown as MainPlugin<never>)
}

/** 照规范写的自带插件读好的清单（插件表那一行、能力、默认位置从它来） */
const builtinSpecs = new Map<string, PluginSpec>()

export function setupPlugins(d: { window(): BrowserWindow | null; vault(): Vault | null; lastSync(): number | null }) {
  const dir = join(app.getPath('userData'), 'plugins')
  const file = join(dir, 'state.json')
  const sendApp = (channel: string, ...args: unknown[]) => d.window()?.webContents.send(channel, ...args)
  const quits: (() => void)[] = []
  // 开关和设置在后台写（latestWriter：改了马上开始写，连改几次合成一次，主进程不等磁盘）；fileKeys 那几项各一个文件。
  // 退出时插件自己的收尾（存统计这类）做完，再同步写掉还没落盘的
  const stateFile = latestWriter(file, { mkdir: true })
  const textFiles = new Map<string, LatestWriter>()
  const textFile = (id: string, key: string) => join(dir, id, `${key}.txt`)
  app.on('will-quit', () => {
    quits.forEach((f) => f())
    stateFile.flushSync()
    for (const w of textFiles.values()) w.flushSync()
  })

  const registry = new PluginRegistry(
    {
      dir,
      vault: d.vault,
      ai: askFast,
      aiLabel: () => fastEngine().label,
      // 插件问命令行时的工作目录是插件自己的文件夹，没有库里的 CLAUDE.md 掺进来
      cli: process.env.CN_AI_FAKE === '1' ? fakeCli() : realCli(dir),
      sendApp,
      filesChanged: () => sendApp('files:changed'),
      appAlive: () => {
        const w = d.window()
        return !!w && !w.isDestroyed() && !w.webContents.isDestroyed() && !w.webContents.isCrashed()
      },
      onQuit: (fn) => quits.push(fn),
    },
    {
      read() {
        try {
          return JSON.parse(readFileSync(file, 'utf8'))
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}
          throw e
        }
      },
      write(s) {
        stateFile.write(JSON.stringify(s, null, 2))
      },
      readText(id, key) {
        try {
          return readFileSync(textFile(id, key), 'utf8')
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
          throw e
        }
      },
      writeText(id, key, text) {
        const k = `${id}/${key}`
        let w = textFiles.get(k)
        if (!w) textFiles.set(k, (w = latestWriter(textFile(id, key), { mkdir: true })))
        w.write(text)
        return w.idle()
      },
    },
  )
  const specs = new PluginSpecs({
    window: d.window,
    vault: d.vault,
    builtins: () => registry,
    builtinSpecs,
    tell: (path, text) => sendApp('note:changed', path, text),
    lastSync: d.lastSync,
    builtinChanged: () => changed(),
  })
  setPluginSpecs(specs)
  for (const p of builtinPlugins(specs, (id, patch) => (registry.setSettings(id, patch), changed()))) registry.add(p)
  // 插件给 AI 加的工具：插件关着时 AI 看不到（ai-tools.ts）
  setToolGate((id) => registry.enabled(id))

  /** 谁在调：只认主窗口和我们窗口里的网页 */
  function who(e: IpcMainInvokeEvent): CallContext {
    const win = d.window()
    if (win && e.sender.id === win.webContents.id) return { from: 'app', sender: e.sender }
    if (isOurWebview(e.sender)) return { from: 'page', sender: e.sender }
    throw new Error('不认识的调用方')
  }
  const appOnly = (e: IpcMainInvokeEvent) => {
    if (who(e).from !== 'app') throw new Error('网页里不能改插件')
  }
  /** 开关、设置变了：界面和每个网页都知道一下 */
  function changed() {
    sendApp('plugins:changed', registry.list())
    const state = registry.pageState()
    for (const wc of ourWebviews()) wc.send('plugins:page-state', state)
  }

  ipcMain.handle('plugins:list', (e) => (appOnly(e), registry.list()))
  ipcMain.handle('plugins:page-state', (e) => (who(e), registry.pageState()))
  ipcMain.handle('plugins:enable', async (e, id: unknown, on: unknown) => {
    appOnly(e)
    if (typeof id !== 'string' || typeof on !== 'boolean') throw new Error('参数不对')
    if (!registry.list().some((p) => p.id === id)) throw new Error('没有这个插件')
    // 和插件管理页同一条路（spec/index.ts 的 setEnabled）：插件表和清单那一份（出现位置、顶栏、右键菜单和选中工具栏上的项）一起更新
    await specs.setEnabled(id, on)
    return registry.list()
  })
  ipcMain.handle('plugins:settings', (e, id: unknown, patch: unknown) => {
    appOnly(e)
    if (typeof id !== 'string' || !patch || typeof patch !== 'object') throw new Error('参数不对')
    const list = registry.setSettings(id, patch as Record<string, unknown>)
    changed()
    return list
  })
  ipcMain.handle('plugins:call', (e, id: unknown, method: unknown, args: unknown) => {
    if (typeof id !== 'string' || typeof method !== 'string' || !Array.isArray(args)) throw new Error('参数不对')
    return registry.call(who(e), id, method, args)
  })

  // 照规范装的插件：接上 Chrome 插件那一套和界面，上次卡住的停用、信任过的起来
  specs.wire()
  void specs.start()
  return specs
}
