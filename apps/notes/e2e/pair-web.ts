/** 剪藏去处（2026-11-27 重新设计）的测试共用：先把一篇和一个网站配成一对，再测剪、问、记下这一刻 */
import type { Running } from './app'

/**
 * 这篇和网站 site（网址的 origin）配成一对：一个网站只对一篇，配对只记在笔记属性 read-along 里，写网站根；
 * 视频网站一个视频一篇（2026-11-27 晚用户定）：site 给这个视频的网址（带 /watch?v=），照写不加斜杠。
 * 用软件自己的读写接口改属性，再让界面重读一遍笔记表（同软件在库外改了文件时主进程发的那一句）
 */
export async function pairWith(run: Running, path: string, site: string) {
  await run.page.evaluate(
    async ([p, s]) => {
      const cn = (window as unknown as { cn: { readNote(p: string): Promise<{ text: string }>; writeNote(p: string, t: string, prev: string): Promise<{ ok: boolean }> } }).cn
      const n = await cn.readNote(p!)
      const v = /\/watch\?/.test(s!) ? s : `${s}/`
      const t = n.text.startsWith('---\n') ? n.text.replace('---\n', `---\nread-along: ${v}\n`) : `---\nread-along: ${v}\n---\n${n.text}`
      const r = await cn.writeNote(p!, t, n.text)
      if (!r.ok) throw new Error('没写上 ' + p)
    },
    [path, site] as const,
  )
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.send('files:changed'))
  await run.page.waitForTimeout(400)
}
