import { useLayoutEffect, useRef, useState } from 'react'

/**
 * 网页地址栏里的字（右栏网页、中间栏宽网页共用一套）：打的字和网页的网址怎么让。
 * - 没打字时跟着网页走（载入、跳转、换标签），打了字就不动它，像 Chrome；
 * - 点进去是完整网址、全选；跟着网页换了字以后也重新全选，接着打的字替换整个网址。
 *   换字有两条路：follow 当场改输入框，或者只改了状态、等 React 重画时改。后一条以前不重新全选：
 *   网页刚报完换网址、地址栏还没重画的那一下点进去，重画把字换掉、全选没了、光标在末尾，
 *   打的「10.0.0.5:5000」接在旧网址后面，打开的是 http://192.168.1.1/10.0.0.5:5000（task-7nt4e）；
 * - esc：打了字就还原成网页的网址并全选，没打字就离开地址栏；离开时没打字补回网页的网址。
 * page：网页现在的网址（已解码；没有网页时是 ''）。
 */
export function useAddressBar(page: string) {
  const ref = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(page)
  const [focused, setFocused] = useState(false)
  /** 点进来以后打过字 */
  const edited = useRef(false)
  const pageNow = useRef(page)
  pageNow.current = page

  // 字换了（不管哪条路）而人还没打字：重新全选。layout effect 在 React 写进输入框之后、下一个按键之前跑
  useLayoutEffect(() => {
    const el = ref.current
    if (el && document.activeElement === el && !edited.current) el.select()
  }, [text])

  return {
    ref,
    text,
    focused,
    edited,
    /**
     * 网页那边换了网址（或换了标签）：没在打字就换成 next。sameField 为 false（换了标签）时打的字也换掉。
     * 还没有网页时输入框里有字也算在打（刚开的新标签页、网页还没出来就打了）
     */
    follow(next: string, sameField = true) {
      const el = ref.current
      const isFocused = !!el && document.activeElement === el
      if (sameField && isFocused && (edited.current || (!pageNow.current && !!el.value))) return
      setText(next)
      if (isFocused) {
        el.value = next
        el.select()
      }
    },
    /** 回车打开了网址 url：地址栏写它，不再算打过字 */
    went(url: string) {
      edited.current = false
      setText(url)
    },
    input: {
      onChange(e: React.ChangeEvent<HTMLInputElement>) {
        edited.current = true
        setText(e.target.value)
      },
      onFocus(e: React.FocusEvent<HTMLInputElement>) {
        // 先当场换成完整网址再全选，React 重画时值不变，选区和接着打的字都不会被冲掉
        e.currentTarget.value = text
        e.currentTarget.select()
        setFocused(true)
      },
      onBlur() {
        if (!edited.current) setText(pageNow.current)
        edited.current = false
        setFocused(false)
      },
      onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.preventDefault()
        const el = e.currentTarget
        if (!edited.current) return el.blur()
        edited.current = false
        el.value = pageNow.current
        setText(pageNow.current)
        el.select()
      },
    },
  }
}
