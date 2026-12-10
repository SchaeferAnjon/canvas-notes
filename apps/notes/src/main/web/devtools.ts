/**
 * 网页的开发者工具（右键「检查」，照 Chrome）：插件的 devtools_page（AdBlock 的面板这类）跟着开发者工具一起加载，
 * chrome.devtools.panels / inspectedWindow 是 Electron 自带的。开发者工具开成单独一个窗口（网页栏太窄，放不下）。
 * 测试模式里开发者工具放进一个从不显示的窗口（setDevToolsWebContents），不上屏、不抢焦点。
 */
import { BrowserWindow, type WebContents } from 'electron'
import { E2E } from '../test-mode'

/** partition：网页所在的登录分区（开发者工具窗口用同一个，插件的开发者工具页才认得这个网页） */
export function inspect(wc: WebContents, x: number, y: number, partition: string) {
  if (wc.isDestroyed()) return
  if (!wc.devToolsWebContents) {
    if (E2E) {
      // 宽一点：插件的面板标签都排得下，不收进「»」（测试里要数得到）
      const host = new BrowserWindow({ show: false, width: 1600, height: 900, webPreferences: { partition } })
      wc.setDevToolsWebContents(host.webContents)
      wc.once('devtools-closed', () => !host.isDestroyed() && host.destroy())
      wc.once('destroyed', () => !host.isDestroyed() && host.destroy())
      wc.openDevTools({ mode: 'detach', activate: false })
    } else wc.openDevTools({ mode: 'detach' })
  }
  wc.inspectElement(x, y)
}
