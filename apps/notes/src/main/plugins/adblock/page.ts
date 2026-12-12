/**
 * 拦广告放进网页里跑的两段（主进程用 executeJavaScriptInIsolatedWorld 放进去：网页自己的脚本碰不到这两段的变量）：
 * - 隐藏页面上的元素：指着的元素描一圈红框，点一下就是它（↑ 换成外面那一层，Esc、「取消」不选），回一条选择器；
 * - 数这一页被隐藏的元素：拿注入过的隐藏样式里的选择器在页面里找，一样的元素只算一次。
 * 函数用 toString() 放进网页，里面不能用外面的变量。
 */

/** 网页里给选中的元素起一个选择器：有 id 用 id；有像样的 class 用标签加 class（同样的广告位一起藏）；都没有就往上一层层加 :nth-of-type，到只认出它一个为止 */
export function selectorOf(el: Element): string {
  const ok = (s: string) => /^[A-Za-z_][\w-]*$/.test(s) && !/\d{4,}/.test(s)
  const count = (sel: string) => {
    try {
      return document.querySelectorAll(sel).length
    } catch {
      return 0
    }
  }
  if (el.id && ok(el.id) && count('#' + CSS.escape(el.id)) === 1) return '#' + CSS.escape(el.id)
  const tag = el.tagName.toLowerCase()
  const cls = Array.from(el.classList).filter(ok).slice(0, 2)
  if (cls.length) {
    const sel = tag + cls.map((c) => '.' + CSS.escape(c)).join('')
    if (count(sel) <= 50) return sel
  }
  const parts: string[] = []
  let node: Element | null = el
  for (let depth = 0; node && depth < 8; depth++) {
    const t = node.tagName.toLowerCase()
    if (t === 'html' || t === 'body') break
    if (node.id && ok(node.id) && count('#' + CSS.escape(node.id)) === 1) {
      parts.unshift('#' + CSS.escape(node.id))
      break
    }
    let part = t
    const parent: Element | null = node.parentElement
    if (parent) {
      const same = Array.from(parent.children).filter((c) => c.tagName === node!.tagName)
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`
    }
    parts.unshift(part)
    if (count(parts.join(' > ')) === 1) break
    node = parent
  }
  return parts.join(' > ')
}

/** 框选：回选择器，没选（Esc、取消、又开了一次）回 null */
function picker(text: { title: string; cancel: string }, selectorOf: (el: Element) => string): Promise<string | null> {
  const w = window as unknown as { __cnAdPick?: (v: string | null) => void }
  w.__cnAdPick?.(null)
  return new Promise((resolve) => {
    // 框和顶上那一条放在一个 closed shadow root 里：网页自己的样式碰不到
    const host = document.createElement('div')
    host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647'
    const root = host.attachShadow({ mode: 'closed' })
    root.innerHTML = `<style>
      .box{position:fixed;border:2px solid #d93b30;background:rgba(217,59,48,.14);border-radius:3px;pointer-events:none;display:none;box-sizing:border-box}
      .bar{position:fixed;top:10px;left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 20px);white-space:nowrap;display:flex;align-items:center;gap:12px;padding:6px 6px 6px 12px;border-radius:8px;
        background:#2b1d21;color:#fff;font:500 13px/1.4 -apple-system,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25);pointer-events:auto}
      button{all:unset;padding:3px 10px;border-radius:6px;background:rgba(255,255,255,.14);font:inherit;cursor:default}
      button:hover{background:rgba(255,255,255,.24)}
    </style><div class="box"></div><div class="bar"><span></span><button type="button"></button></div>`
    const box = root.querySelector<HTMLElement>('.box')!
    root.querySelector('span')!.textContent = text.title
    const cancel = root.querySelector('button')!
    cancel.textContent = text.cancel
    document.documentElement.appendChild(host)
    let cur: Element | null = null
    const show = (el: Element | null) => {
      cur = el
      if (!el) return void (box.style.display = 'none')
      const r = el.getBoundingClientRect()
      Object.assign(box.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
    }
    const ours = (e: Event) => e.composedPath().includes(host)
    const move = (e: MouseEvent) => {
      if (ours(e)) return show(null)
      const el = document.elementFromPoint(e.clientX, e.clientY)
      show(el && el !== document.documentElement && el !== document.body ? el : null)
    }
    const stop = (e: Event) => {
      if (ours(e)) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const click = (e: MouseEvent) => {
      if (ours(e)) return
      stop(e)
      if (cur) done(selectorOf(cur))
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (stop(e), done(null))
      else if (e.key === 'ArrowUp' && cur?.parentElement && cur.parentElement !== document.body) (stop(e), show(cur.parentElement))
    }
    const scroll = () => show(cur)
    const evs: [string, EventListener][] = [
      ['mousemove', move as EventListener],
      ['click', click as EventListener],
      ['mousedown', stop],
      ['mouseup', stop],
      ['pointerdown', stop],
      ['pointerup', stop],
      ['keydown', key as EventListener],
      ['scroll', scroll],
    ]
    for (const [n, f] of evs) window.addEventListener(n, f, true)
    function done(v: string | null) {
      for (const [n, f] of evs) window.removeEventListener(n, f, true)
      host.remove()
      if (w.__cnAdPick === done) delete w.__cnAdPick
      resolve(v)
    }
    cancel.addEventListener('click', () => done(null))
    w.__cnAdPick = done
  })
}

export const pickerCode = (text: { title: string; cancel: string }) => `(${picker.toString()})(${JSON.stringify(text)}, ${selectorOf.toString()})`

/** 数页面上被这些隐藏样式藏起来的元素（一样的只算一次） */
function countHidden(styles: string[]): number {
  const seen = new Set<Element>()
  const add = (sel: string) => {
    try {
      document.querySelectorAll(sel).forEach((e) => seen.add(e))
      return true
    } catch {
      return false
    }
  }
  for (const css of styles) {
    for (const m of css.matchAll(/([^{}]+)\{[^}]*\}/g)) {
      const sel = m[1]!.trim()
      if (sel && !add(sel)) sel.split(/,\s*\n/).forEach(add)
    }
  }
  return seen.size
}

export const countHiddenCode = (styles: string[]) => `(${countHidden.toString()})(${JSON.stringify(styles)})`

/** 刚框好的那一条马上藏起来（不用等重新载入） */
export const hideCss = (selector: string) => `${selector} { display: none !important; }`
