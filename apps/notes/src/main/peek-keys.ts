/**
 * ⌘ 悬停预览（renderer/peek/peek.tsx）要知道 ⌘ 什么时候按下、松开（task-qeodu）。焦点在嵌的页面里时按键只进那一页，软件窗口的 keydown 收不到，
 * 停在链接上按 ⌘ 就什么都不弹（用户：「把鼠标放上去然后点 command，什么都不会出现」）。嵌的页面有两种，各报各的，界面那边同一套接法：
 * - 库里的 HTML、AI 回答里画的图、笔记里嵌的可视化（cn-file:// 的沙箱 iframe，main/attachments.ts 的 htmlRes 一处出）：页面末尾加 KEYS 这一小段，
 *   postMessage({ cnKey }) 报给外面；Esc 也走它（以前 html-nav.ts 只给悬停浮窗里的 HTML 报 Esc）；
 * - 右栏网页（<webview>，另一个 webContents）：主进程在按键送进网页之前看得到（before-input-event），转给界面（peek:key）。
 * 报的是：down / up（⌘ 或 ⌃ 按下、松开）、key（按着 ⌘ / ⌃ 时按了别的键，⌘S 这种快捷键）、esc（只 iframe 报；网页里的 Esc 走 web/index.ts 原来那条）
 */
import type { WebContents } from 'electron'

export type PeekKey = 'down' | 'up' | 'key' | 'esc'

/** iframe 里那一页末尾加的：⌘ / ⌃ 按下松开、按着时按的别的键、Esc 报给外面 */
export const KEYS = Buffer.from(
  "<script>(()=>{const s=w=>parent.postMessage({cnKey:w},'*');const m=k=>k==='Meta'||k==='Control';" +
    "addEventListener('keydown',e=>{if(e.repeat)return;if(m(e.key))s('down');else if(e.key==='Escape')s('esc');else if((e.metaKey||e.ctrlKey)&&e.key!=='Shift'&&e.key!=='Alt')s('key')},true);" +
    "addEventListener('keyup',e=>{if(m(e.key))s('up')},true)})()</script>",
)

/** 右栏网页（webview）里按的 ⌘：转给软件窗口 */
export function forwardPeekKeys(wc: WebContents, to: () => WebContents | null | undefined) {
  wc.on('before-input-event', (_e, input) => {
    if (input.isAutoRepeat) return
    const mod = input.key === 'Meta' || input.key === 'Control'
    const what: PeekKey | null = mod ? (input.type === 'keyUp' ? 'up' : 'down') : input.type === 'keyDown' && (input.meta || input.control) && input.key !== 'Shift' && input.key !== 'Alt' ? 'key' : null
    const host = what ? to() : null
    if (host && !host.isDestroyed()) host.send('peek:key', what)
  })
}
