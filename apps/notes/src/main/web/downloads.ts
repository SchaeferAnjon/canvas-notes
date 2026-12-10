/**
 * 右栏网页里的下载（2026-11-21 设置方向 A 第一批新加，task-f7rib）：以前 persist:web 不接下载，点了没反应。
 * 放哪看设置 › 网页和视频「下载放在」：下载文件夹、库里的「附件/下载」、每次问（我们自己弹存储面板，选好了重新下一次放进去；
 * 不用 Electron 自带的面板，测试模式下它会弹到用户屏幕上）。同名的不盖掉，加「 (1)」。下好了、没下成都告诉界面，底栏说一句。
 */
import { app, type BrowserWindow, dialog, ipcMain, type Session, shell } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { WebPrefs } from '../../shared/prefs'
import { E2E } from '../test-mode'
import type { Vault } from '../vault'

/** 下载文件夹：测试用 CN_DOWNLOADS_DIR；测试模式没给时放在测试实例自己的数据目录里，绝不往用户真的「下载」里放 */
const downloadsDir = () => process.env.CN_DOWNLOADS_DIR || (E2E ? join(app.getPath('userData'), 'downloads-test') : app.getPath('downloads'))

/** 网站给的文件名里不能有路径 */
const safeName = (n: string) => basename(n.replace(/[/\\]/g, '_')).replace(/^\.+/, '') || '下载的文件'

/** 同名的已经有了：「名字 (1).扩展名」 */
export function uniquePath(dir: string, name: string): string {
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  let p = join(dir, name)
  for (let i = 1; existsSync(p); i++) p = join(dir, `${stem} (${i})${ext}`)
  return p
}

/** 别处（Chrome 插件的 chrome.downloads）要用的：看每一个开始了的下载、替它下一个 */
export interface DownloadsHost {
  /** 每一个开始了的下载（放哪已经定好） */
  onStart(fn: (item: Electron.DownloadItem, path: string) => void): void
  /** 下一个网址。name：想要的文件名（只取最后一段，同名照样加「 (1)」，overwrite 时盖掉）；ask：这一个先问放哪 */
  start(url: string, opts?: { name?: string; ask?: boolean; overwrite?: boolean; headers?: Record<string, string> }): void
  /** 「下载放在」是下载文件夹或库里时那个文件夹（每次问时是下载文件夹） */
  folder(): string
  /** 先停下这个下载，等插件起好名字（chrome.downloads.onDeterminingFilename） */
  hold(item: Electron.DownloadItem): void
  /** 插件起好了：name 是相对下载文件夹的路径（可以带子文件夹），下完改成它；null 是照原名。接着下 */
  release(item: Electron.DownloadItem, name: { filename: string; overwrite: boolean } | null): void
  /** 下完（改好名）以后：最后放在哪 */
  onDone(fn: (item: Electron.DownloadItem, path: string, state: string) => void): void
}

export function setupDownloads(ses: Session, d: { window(): BrowserWindow | null; vault(): Vault | null; mode(): WebPrefs['downloads'] }): DownloadsHost {
  /** 「每次问」选好的地方：按网址认，重新下的那一次直接放进去 */
  const chosen = new Map<string, string>()
  /** start() 要的：按网址认 */
  const wanted = new Map<string, { name?: string; ask?: boolean; overwrite?: boolean }>()
  const starts: ((item: Electron.DownloadItem, path: string) => void)[] = []
  const dones: ((item: Electron.DownloadItem, path: string, state: string) => void)[] = []
  /** 插件起的名字：下完改成它 */
  const renames = new WeakMap<Electron.DownloadItem, { filename: string; overwrite: boolean }>()
  /** 等插件起名字的：下完也先等它起好再定最后的名字（Chrome 也是名字定了才收尾） */
  const held = new WeakMap<Electron.DownloadItem, { wait: Promise<void>; go(): void }>()
  const folder = () => {
    const v = d.vault()
    return d.mode() === 'vault' && v ? join(v.root, '附件', '下载') : downloadsDir()
  }
  /** 软件自己存进去的路径（「在访达中显示」只认这些） */
  const done = new Set<string>()
  const send = (ch: string, ...args: unknown[]) => d.window()?.webContents.send(ch, ...args)

  const track = (item: Electron.DownloadItem, path: string) => {
    for (const f of starts) f(item, path)
    item.once('done', (_e, state) => {
      void (async () => {
        let final = path
        await held.get(item)?.wait
        const want = renames.get(item)
        if (state === 'completed' && want) final = await moveTo(path, want).catch(() => path)
        if (state === 'completed') done.add(final)
        for (const f of dones) f(item, final, state)
        send('web:downloaded', { name: basename(final), path: state === 'completed' ? final : null, state })
      })()
    })
  }
  /** 下完改成插件起的名字：放在原来那个文件夹下（带子文件夹就建），同名的加「 (1)」，overwrite 时盖掉 */
  const moveTo = async (from: string, want: { filename: string; overwrite: boolean }) => {
    const parts = want.filename.split(/[/\\]+/).filter((x) => x && x !== '.' && x !== '..').map(safeName)
    if (!parts.length) return from
    const dir = join(dirname(from), ...parts.slice(0, -1))
    mkdirSync(dir, { recursive: true })
    const to = want.overwrite ? join(dir, parts[parts.length - 1]!) : uniquePath(dir, parts[parts.length - 1]!)
    if (to === from) return from
    await rename(from, to)
    return to
  }

  ses.on('will-download', (e, item, wc) => {
    const url = item.getURL()
    const pre = chosen.get(url)
    if (pre) {
      chosen.delete(url)
      item.setSavePath(pre)
      return track(item, pre)
    }
    const want = wanted.get(url)
    wanted.delete(url)
    const name = safeName(want?.name?.split(/[/\\]/).pop() || item.getFilename())
    const mode = want?.ask ? 'ask' : d.mode()
    if (mode === 'ask') {
      e.preventDefault()
      const w = d.window()
      const opts: Electron.SaveDialogOptions = { title: '下载位置', defaultPath: join(downloadsDir(), name), buttonLabel: '保存' }
      void (w ? dialog.showSaveDialog(w, opts) : dialog.showSaveDialog(opts)).then((r) => {
        if (r.canceled || !r.filePath) return
        chosen.set(url, r.filePath)
        if (wc && !wc.isDestroyed()) wc.downloadURL(url)
        else ses.downloadURL(url)
      })
      return
    }
    const dir = folder()
    mkdirSync(dir, { recursive: true })
    const path = want?.overwrite ? join(dir, name) : uniquePath(dir, name)
    item.setSavePath(path)
    track(item, path)
  })

  ipcMain.handle('web:reveal-download', (_e, path: unknown) => {
    if (typeof path !== 'string' || !done.has(path)) throw new Error('不是应用下载的文件')
    shell.showItemInFolder(path)
  })

  return {
    onStart: (fn) => void starts.push(fn),
    start(url, opts = {}) {
      wanted.set(url, opts)
      ses.downloadURL(url, opts.headers ? { headers: opts.headers } : undefined)
    },
    folder: () => (d.mode() === 'ask' ? downloadsDir() : folder()),
    hold(item) {
      let go = () => {}
      const wait = new Promise<void>((r) => (go = r))
      held.set(item, { wait, go })
      if (item.getState() === 'progressing') item.pause()
    },
    release(item, name) {
      if (name) renames.set(item, name)
      const h = held.get(item)
      if (!h) return
      h.go()
      if (item.getState() === 'progressing' && item.isPaused()) item.resume()
    },
    onDone: (fn) => void dones.push(fn),
  }
}
