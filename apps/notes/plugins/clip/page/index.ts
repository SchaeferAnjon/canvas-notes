/**
 * 剪藏插件在网页里的那一半（task-m73jf，隔离环境，网页脚本碰不到；2026-12-12 照插件规范改，只经 PageContext 用软件在网页里的本事，task-ubzwo）：
 * - 告诉界面网页上选着字没有（小窗里「选中的内容」能不能点）；
 * - 界面叫剪选着的那段（sel）：和 ⌘S、小条「剪藏」同一条路（ctx.selection.clip）；
 * - 界面叫框选截图（box）：下一次拖动不用按 ⌘ 就画框（ctx.box，同按住 ⌘ 框一块那一套），框好交给主进程转给界面；
 * - 高亮模式：网页上选好一段松手就剪进配对那篇，不弹选中小条，那段铺黄（CSS 自定义高亮，不改网页的 DOM）；
 * - ⌥⇧H（高亮模式开关）：网页有焦点时这里接，交给界面切换（同双语翻译的 ⌥A 在网页里接）。
 */
import { definePage, type PageContext } from '@cn/plugin-api/page'
import { ID } from '../shared'

let c: PageContext

/** 高亮模式开着（插件也开着） */
const hlOn = () => c.enabled() && c.settings()?.hl === true

/** 焦点在网页自己的输入框里：选字、键都留给网页 */
function typing(): boolean {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'SELECT')
}

const hasSel = () => {
  const s = window.getSelection()
  return !!s && !s.isCollapsed && s.rangeCount > 0 && s.toString().trim().length > 0
}

// ---------------------------------------------------------------- 高亮：剪过的那段铺黄

const HL = 'cn-clip-hl'
const ranges: Range[] = []
function paint(r: Range) {
  const reg = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
  const H = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight
  if (!reg || !H) return
  if (!document.getElementById('cn-clip-hl-style')) {
    const st = document.createElement('style')
    st.id = 'cn-clip-hl-style'
    st.textContent = `::highlight(${HL}) { background-color: rgba(255, 216, 77, 0.55); }`
    ;(document.head ?? document.documentElement).append(st)
  }
  ranges.push(r)
  reg.set(HL, new H(...ranges))
  c.report({ sel: false, hl: ranges.length })
}

export default definePage({
  id: ID,
  activate(ctx) {
    c = ctx
    // 整页剪藏照剪藏设置取正文（公式、代码块、整页）
    c.extract(() => {
      const s = c.settings<{ math?: unknown; code?: unknown; extract?: unknown }>() ?? {}
      return { math: s.math !== false, code: s.code !== false, whole: s.extract === 'page' }
    })
    // 高亮模式开着：选了就剪，选中工具条不弹（选区照样记着）
    c.selection.mute(hlOn)
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return

    let last = false
    document.addEventListener('selectionchange', () => {
      const now = hasSel() && !typing()
      if (now === last) return
      last = now
      c.report({ sel: now })
    })

    // 高亮模式：松手时选着一段，直接剪（不弹小条），那段铺黄
    window.addEventListener(
      'pointerup',
      (e) => {
        if (!hlOn() || e.button !== 0 || e.metaKey || typing()) return
        setTimeout(() => {
          if (!hasSel()) return
          const r = window.getSelection()!.getRangeAt(0).cloneRange()
          if (c.selection.clip()) paint(r)
        }, 20)
      },
      true,
    )

    c.onCommand((cmd) => {
      if (cmd === 'sel') {
        if (!hasSel()) return
        const r = window.getSelection()!.getRangeAt(0).cloneRange()
        if (c.selection.clip() && hlOn()) paint(r)
      } else if (cmd === 'box') c.box((rect) => void c.call('box', rect).catch(() => undefined))
    })

    // ⌥⇧H：高亮模式开 / 关（网页里的输入框里不接，那是打字）
    window.addEventListener(
      'keydown',
      (e) => {
        if (!(e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyH') || typing() || !c.enabled()) return
        e.preventDefault()
        e.stopImmediatePropagation()
        void c.call('key', 'hl').catch(() => undefined)
      },
      true,
    )
  },
})
