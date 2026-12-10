/**
 * 插件的新标签页（manifest 的 chrome_url_overrides.newtab）：默认不顶掉我们的书签主页；插件面板里这个插件多一个开关「用它当新标签页」，
 * 打开了新网页标签才开它的那一页。开着的只认一个（打开一个会关掉别的）。记在 newtab.json。
 */
import { ipcMain, type Session } from 'electron'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'

export class Newtab {
  private on: string | null

  constructor(
    private file: string,
    private ses: Session,
    changed: () => void,
  ) {
    try {
      const v = JSON.parse(readFileSync(file, 'utf8')) as { on?: unknown }
      this.on = typeof v.on === 'string' ? v.on : null
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[ext-api] newtab.json 读不懂，当作没开', (e as Error).message)
      this.on = null
    }
    ipcMain.handle('web:ext-newtab', () => this.url())
    ipcMain.handle('web:extension-newtab', (_e, id: unknown, on: unknown) => {
      if (typeof id !== 'string' || typeof on !== 'boolean') throw new Error('参数不对')
      if (on && !this.pageOf(id)) throw new Error('这个插件没有新标签页')
      this.on = on ? id : this.on === id ? null : this.on
      mkdirSync(dirname(this.file), { recursive: true })
      atomicWriteSync(this.file, JSON.stringify({ on: this.on }))
      changed()
      return this.url()
    })
  }

  /** 插件自己的新标签页（相对插件文件夹）；没有就 null */
  pageOf(id: string): string | null {
    const p = (this.ses.extensions.getExtension(id)?.manifest as { chrome_url_overrides?: { newtab?: unknown } } | undefined)?.chrome_url_overrides?.newtab
    return typeof p === 'string' ? p.replace(/^\//, '') : null
  }

  isOn(id: string): boolean {
    return this.on === id
  }

  /** 新网页标签现在该开的插件页；没开、插件关了或移除了就 null（用书签主页） */
  url(): string | null {
    const page = this.on ? this.pageOf(this.on) : null
    return page ? `chrome-extension://${this.on}/${page}` : null
  }
}
