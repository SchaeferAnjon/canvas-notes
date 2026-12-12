/**
 * 「翻译」在网页栏里一直要盯着的几件事（TrWatch，插件框架的 background：网页栏顶上那一排展开时挂着，不画东西）：
 * 一开就发现没有能用的引擎时打开这颗的小窗说原因；按 ⌥A 开的是 PDF 时说翻不了；焦点在软件界面时 ⌥A 也开关当前网页。
 * 地址栏里原来那一对「ab ⌄」拿掉了（网页栏那条线，task-xk3cn）；原来小箭头开的菜单（翻成、显示、样式、剪藏带译文）并进了「翻译」的小窗（popup.tsx，task-m73jf），只留一份。
 */
import { useKeyHandler } from '../../keys'
import { useEffect } from 'react'
import type { TrPageState } from '../../../shared/plugins/translate'
import { usePageState, webHost } from '../host'
import type { WebPage } from '../types'
import { ID, settingsNow, toggleTranslate } from './shared'


const editable = (el: Element | null) => !!el && ((el as HTMLElement).isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

/** 每个网页上次看到的「请打开菜单」「这是 PDF」号：只对新的反应 */
const seenMenu = new Map<number, number>()
const seenPdf = new Map<number, number>()

/** 浏览器自己的 PDF 查看器上：网页翻译翻不了，说一句去哪翻 */
export const PDF_NOTE = '这是 PDF，网页翻译无法翻译。添加到库中用 PDF 阅读器打开，选中一段后点「翻译」'

/**
 * 网页栏开着时一直挂着（插件框架的 background，不画东西）：一开就发现没有能用的，直接打开小窗说原因；PDF 说翻不了；
 * 焦点在软件界面时双语翻译的键（默认 ⌥A）也开关当前网页。以前地址栏里那一对「ab ⌄」并进了网页栏彩色那一颗（task-xk3cn）
 */
export function TrWatch({ page, onPopup }: { page: WebPage | null; onPopup(id: string | null): void }) {
  const st = usePageState<TrPageState>(page?.wcId, ID)

  // 一开就发现没有能用的：直接打开小窗说原因；PDF（按 ⌥A 开的）：说翻不了，去库里的 PDF 阅读器框一块问
  useEffect(() => {
    if (!page || !st) return
    if (st.menuSeq > (seenMenu.get(page.wcId) ?? 0)) {
      seenMenu.set(page.wcId, st.menuSeq)
      onPopup(ID)
    }
    if (st.pdfSeq > (seenPdf.get(page.wcId) ?? 0)) {
      seenPdf.set(page.wcId, st.pdfSeq)
      webHost()?.notice(PDF_NOTE)
    }
  }, [page, st, onPopup])

  // 鼠标悬停翻译（设置 › 翻译 › 常规）：焦点在软件界面时单按一下那个键，交给网页（网页记着鼠标在哪一段上；鼠标不在网页上时它不管）。
  // 焦点在网页里时网页自己接（preload/plugins/translate.ts 的 hoverAt）
  useEffect(() => {
    const KEY: Record<string, string> = { shift: 'Shift', ctrl: 'Control', alt: 'Alt' }
    let held: string | null = null
    let dirty = false
    const down = (e: KeyboardEvent) => {
      const want = KEY[settingsNow().hover]
      if (want && e.key === want && !e.repeat) (held = want), (dirty = false)
      else if (held) dirty = true
    }
    const up = (e: KeyboardEvent) => {
      if (!held || e.key !== held) return
      held = null
      const h = webHost()
      const pg = h?.page()
      // 在文档里打字时也算：单按一下修饰键不打出字；鼠标不在网页上时网页那边不管
      if (dirty || !pg || !h?.visible()) return
      h.command(pg.wcId, ID, 'hover')
    }
    const click = () => (dirty = true)
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('mousedown', click, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('mousedown', click, true)
    }
  }, [])

  // 焦点在软件界面（不是网页、不在输入框里）时双语翻译的键（命令表，默认 ⌥A）也开关当前网页；网页里的由网页预加载自己接
  useKeyHandler('translate', () => {
    const h = webHost()
    if (!h?.visible() || editable(document.activeElement)) return false
    toggleTranslate(h.page())
    return true
  })
  return null
}
