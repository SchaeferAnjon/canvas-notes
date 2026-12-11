/**
 * 视频条上的记下这一刻（⌥S）和问 AI 记的笔记：记进这个网站配对的那篇（剪藏去处重新设计第 8 节第 1 行、第 9 节，2026-11-27 用户定：
 * 和网页上剪的、问的同一套，一个网站只对一篇）。配对的那篇开在中间：文档插光标处、白板挂在视频卡下面；没开着接在末尾（主进程写）。
 * 还没配对先问一次（web-notes/flow.ts 的 settleNote：中间开着文档时小菜单挂在「记下这一刻」下面，不然选择框），新建那篇名字是视频标题、
 * 属性带「视频: 网址」；插好、存好以后一次提交，底部提示能撤回。框一块问（⌥D）的问框在 ask-card.ts。
 */
import { type Dest, momentSlot, safeTitle, type Site, timeParam, videoOfBlock, watchUrl } from '../../shared/video'
import { titleOf } from '../../shared/layout'
import { centerEmptyNow, settleNote, targetNow } from '../web-notes/flow'
import { anchorOf, type PopAnchor } from '../pop-place'
import { hasOldLayout, isMindmap } from '@cn/format'
import { addMomentToBoard, addMomentToDocBoard } from './board'
import { prepareDest } from './dest'
import { centerNow, showSaved, videoHost, videoStateOf } from './store'

const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

// 以前每个视频在「记到哪」里另选的（开着的这篇 / 新建一篇 / 收件箱 / 只问不记，cn.videoDest）：升级后当成没配对，读到就删
try {
  localStorage.removeItem('cn.videoDest')
} catch {
  // 删不掉不碍事：再也没人读它
}

/**
 * 这个视频记进哪篇（记下这一刻、问 AI 记的笔记同一篇）：这个网站配对的那篇。开在中间的文档、白板记成 doc / board（插光标处、挂视频卡下面），
 * 没开着记成 inbox（主进程接在那篇末尾）；还没配对是 null（记的时候先问）
 */
export function destNow(v: { site: Site; id: string; p?: number; url?: string }): Dest | null {
  const d = targetNow(watchUrl(v))
  return d ? destOf(d) : null
}

/** 记进 d 这篇：开在中间的文档、白板插光标处、挂视频卡下面，没开着接在末尾 */
function destOf(d: string): Dest {
  const c = centerNow()?.center
  if (c && (c.kind === 'doc' || c.kind === 'board') && c.path === d) return { kind: c.kind, path: d, title: titleOf(d) }
  return { kind: 'inbox', path: d, title: titleOf(d) }
}

/** 视频条上「记下这一刻」那颗（还没配对时小菜单挂在它下面）；收起、看不见时没有 */
function momentAnchor(): PopAnchor | null {
  const b = [...document.querySelectorAll<HTMLElement>('[aria-label="记下这一刻"]')].find((e) => e.getClientRects().length)
  return b ? anchorOf(b) : null
}

/**
 * 还没配对：问一次（小菜单或选择框），选了就配成一对；新建那篇名字是视频标题、属性带「视频: 网址」。
 * 中间空着时新建的那篇在中间打开（记下这一刻插在它末尾）。返回要记进去的那篇；取消是 null
 */
export async function askDest(v: { title: string; site: Site; id: string; p?: number; url?: string }, at: PopAnchor | null): Promise<{ dest: Dest; made: boolean } | null> {
  const url = watchUrl(v)
  const open = centerEmptyNow()
  const n = await settleNote(url, at, safeTitle(v.title), { 视频: url }) // 不翻：写进文件的属性名
  if (!n) return null
  // 刚新建的那篇笔记表里可能还没有（配对按笔记表认）：直接照选的那篇记
  return { dest: n.created && open ? { kind: 'new', path: n.path, title: titleOf(n.path) } : destOf(n.path), made: n.created }
}

let busy = false

/**
 * 插进文档 / 白板：返回改了的那篇。
 * 文档：同一个视频的时刻按时间排在视频卡下面（momentSlot，task-b9xuk），和光标在哪无关；这篇里还没有这个视频时视频卡和这一刻插在光标处
 * （不拆开光标所在那一块，insertAtCursor）。同一秒重记换掉原来那条（截图同名，主进程覆盖），后面自己写的字不动。
 * 以前插在光标所在那一行后面：光标在 AI 回答里时把它劈成两半，光标停在卡片之间的块缝上时新的插到旧的前面
 */
export function place(dest: Dest, key: string, t: number, block: string, card: string): string {
  const c = centerNow()
  const doc = c?.doc()
  if (!doc || doc.path !== dest.path) throw new Error(`《${dest.title}》没开着，记不进去`)
  if (doc.readOnly) throw new Error(`《${dest.title}》是只读的`)
  if (dest.kind === 'board') {
    // 以前写法的白板（导图、撤回了转写法的）进「时刻」列；2026-11-21 起的白板就是这篇文档：时刻紧跟在视频卡后面
    if (isMindmap(doc.text) || hasOldLayout(doc.text)) doc.setText(addMomentToBoard(doc.text, key, block, card).text)
    else doc.setText(addMomentToDocBoard(doc.text, key, block, card))
    return doc.path
  }
  const slot = momentSlot(doc.text, key, t)
  if (slot && 'same' in slot) doc.replaceBlock(slot.same.from, slot.same.to, block)
  // 焦点留在视频上（空格照样暂停 / 播放，2026-11-17 用户定）：不把焦点交回文档；光标是用户的，不挪
  else if (slot) doc.insertAtCursor(block, { focus: false, keepCursor: true, at: () => slot.at })
  // 这个视频第一次进这篇：先插一行视频卡
  else doc.insertAtCursor(`${card}\n\n${block}`, { focus: false, keepCursor: true })
  return doc.path
}

export async function saveMoment(wcId: number) {
  const st = videoStateOf(wcId)
  const c = centerNow()
  const h = videoHost()
  if (!st || !c || !h || busy) return
  busy = true
  const now = destNow(st)
  const asked = now ? null : await askDest(st, momentAnchor()).catch((e: unknown) => (c.notice(errText(e)), null))
  const want = now ?? asked?.dest
  // 问过了：焦点交回视频（空格照样暂停 / 播放）
  if (!now) h.focus(wcId)
  if (!want) return void (busy = false)
  h.cmd(wcId, 'flash')
  try {
    // 截帧和开好那篇文档一起做（截的是按下那一刻）；新建、改名都不换文件夹，图片的相对链接不变
    const [r, { dest, created, from }] = await Promise.all([window.cnVideo.moment({ wcId, dest: want.kind === 'new' ? { ...want, kind: 'doc' } : want }), prepareDest(want, st)])
    let hash = r.commit ?? null
    if (dest.kind !== 'inbox') {
      const path = place(dest, r.key, r.t, r.moment, r.card)
      await c.doc()?.save()
      hash = await window.cnVideo.commit([path, ...(from ? [from] : []), ...r.files], `视频：记下 ${r.time}《${st.title.slice(0, 40)}》→ ${dest.title}`, { wcId, t: r.t, note: dest.title, path, text: lineText(r.moment), image: r.files[0] })
    }
    c.refresh()
    showSaved({ text: created || asked?.made ? `已新建《${dest.title}》 · ${r.time}` : `已记录到《${dest.title}》 · ${r.time} · 含此帧和前后 4 行`, hash, mark: { wcId, t: r.t } })
  } catch (e) {
    c.notice(errText(e))
  } finally {
    busy = false
  }
}

/** 时刻块里当前那一句（「N 个时刻」弹层里显示）：译文优先 */
function lineText(md: string): string {
  const m = /^> \*\*\d+:\d{2}(?::\d{2})? (.*)\*\*$/m.exec(md)
  if (!m) return ''
  const [o, t] = m[1]!.split(' / ')
  return (t || o || '').slice(0, 120)
}

/**
 * 点了一个视频链接（文档里的时间、时刻块、视频卡）：右栏打开并跳到那一秒；不带时间的从上次看到的地方接着看。
 * key：链接所在那块的块头写的视频（<站>:<号>），别的网站的视频只能靠它认（videoOfBlock）
 */
export async function openVideo(url: string, resume = false, key?: string) {
  const ref = videoOfBlock(url, key)
  const h = videoHost()
  if (!ref || !h) return false
  let t = timeParam(url)
  if (t === null && resume) {
    const pos = await window.cnVideo.lastPos(ref.key)
    if (pos > 3) t = pos
  }
  h.openAt(url, t, false, ref)
  return true
}
