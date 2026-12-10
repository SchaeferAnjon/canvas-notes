/**
 * 地址栏的插件关键词（chrome.omnibox，照 Chrome）：打「关键词 + 空格」进这个插件的关键词模式，地址块左边出插件名，
 * 接着打的字交给插件，它给的建议列在地址栏下面（↑↓ 选，回车交给插件），Esc 退出。主进程那半在 main/web/ext-api/omnibox.ts。
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Keyword = { extId: string; keyword: string; name: string }
type Suggestion = { content: string; description: string }

let keywords: Keyword[] = []
const loadKeywords = () => void window.cnWeb.omniboxKeywords().then((k) => (keywords = k))

export function useOmnibox(address: string, focused: boolean) {
  const [list, setList] = useState<{ def: string; items: Suggestion[] }>({ def: '', items: [] })
  const [sel, setSel] = useState(-1)
  const started = useRef<string | null>(null)
  useEffect(loadKeywords, [focused])
  const m = focused ? /^(\S+) ([\s\S]*)$/.exec(address) : null
  const kw = m ? keywords.find((k) => k.keyword === m[1]) : undefined
  const text = kw ? m![2]! : ''

  useEffect(() => {
    if (!kw) {
      if (started.current) void window.cnWeb.omnibox('cancel', started.current)
      started.current = null
      setList({ def: '', items: [] })
      return
    }
    if (started.current !== kw.extId) {
      started.current = kw.extId
      void window.cnWeb.omnibox('start', kw.extId)
    }
    let alive = true
    void window.cnWeb.omnibox('input', kw.extId, text).then((r) => {
      if (alive && r) ((setList({ def: r.default, items: r.suggestions }), setSel(-1)))
    })
    return () => {
      alive = false
    }
  }, [kw?.extId, text])

  return {
    kw: kw ?? null,
    /** 回车：在关键词模式里就交给插件，回 true（不当网址打开） */
    enter(): boolean {
      if (!kw) return false
      const pick = sel >= 0 ? list.items[sel]?.content : undefined
      void window.cnWeb.omnibox('enter', kw.extId, pick ?? text)
      started.current = null
      return true
    },
    /** ↑↓ 选建议；回 true 表示用掉了这个键 */
    key(e: React.KeyboardEvent): boolean {
      if (!kw || !list.items.length) return false
      if (e.key === 'ArrowDown') setSel((s) => Math.min(list.items.length - 1, s + 1))
      else if (e.key === 'ArrowUp') setSel((s) => Math.max(-1, s - 1))
      else return false
      e.preventDefault()
      return true
    },
    /** 地址块在会横着滚、上下裁掉的标签条里：弹层挂到 body 上，贴着地址块下沿 */
    Dropdown: ({ anchor }: { anchor: HTMLElement | null | undefined }) => {
      if (!kw || !anchor) return null
      const r = anchor.getBoundingClientRect()
      return createPortal(
        <div className="omni" role="listbox" aria-label={kw.name} style={{ left: Math.max(8, Math.min(r.left, innerWidth - 300)), top: r.bottom + 4 }}>
          <div className={'omni-row' + (sel === -1 ? ' on' : '')} role="option" aria-selected={sel === -1}>
            <b className="omni-ext">{kw.name}</b>
            <span className="truncate">{list.def ? list.def.replace('%s', text) : text}</span>
          </div>
          {list.items.map((x, i) => (
            <div key={i} className={'omni-row' + (sel === i ? ' on' : '')} role="option" aria-selected={sel === i}>
              <span className="truncate">{x.description || x.content}</span>
            </div>
          ))}
        </div>,
        document.body,
      )
    },
  }
}
