/**
 * 焦点要换地方、新地方晚一帧以上才好的时候，这中间打的字先接着，好了以后按顺序补进去（task-652ph）。
 *
 * 用户按一个键、点一下打开一个小框（「/」AI 写一段、⌘O 打开框、标签列表、新建菜单、网页框一块问……），或者关掉看大图把焦点还回去：
 * 小框挂上、量好位置、焦点放进去，要等下一帧（编辑器的 requestMeasure、弹层藏着量位置、等光标放回原处），机器忙时等好几帧。
 * 键盘却一直往「现在拿着焦点的那处」送：这中间打的字落进正文，拼音输入法在正文里起了组字、组到一半焦点被小框拿走，留下半截拼音；
 * 关掉看大图时第一个字落到光标放回去之前的地方，「xyz」变成「yz…x」。
 *
 * 做法（照「新建笔记」那一处 new-note-hold.ts 的接字框）：按键、点击的那一下 holdKeys()，同一次事件里把焦点放进一个看不见的接字框。
 * 打的字（含输入法组好的字）、回车、退格、方向键、Esc 都进它，记成一串；新地方好了 handKeys(新地方)：焦点给它，记下的按原顺序补进去
 * （字照打字那样插进去，键照按键那样发给它，每一下之后让界面先画完，后一下看到的是前一下的结果）。
 * 组字到一半时不交：组字在接字框里起，选完字（compositionend）再交，组完的字落在新地方，哪儿都不留半截拼音。
 * 新地方是带 autoFocus 的框、自己抢走了焦点也一样：接字框一失焦，记下的补进拿到焦点的那处。
 * 一直没人来接（小框没打开）：1.5 秒后还给原来那处，字不丢。
 */
import { useLayoutEffect, type RefObject } from 'react'
import { flushSync } from 'react-dom'

/** 记下的一下：打的字，或者一个键 */
type Op = { text: string } | { key: string; code: string; shift: boolean; alt: boolean }

/** 接字框接着的键（别的键：⌘、⌃ 组合照常走全局快捷键；字母数字是字，由 input 记） */
const KEYS = new Set(['Enter', 'Escape', 'Tab', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])

/** 一直没人来接，多久还给原来那处 */
const GIVE_UP_MS = 1500

interface Hold {
  box: HTMLTextAreaElement
  ops: Op[]
  /** 接之前焦点在哪（没人来接时还回去） */
  was: HTMLElement | null
  /** 接字框里正在组字 */
  composing: boolean
  /** 新地方好了：把焦点放过去的那一下（组字没完时先记着，组完再交） */
  to: (() => void) | null
  /** 正在交：这时接字框失焦是自己放的 */
  handing: boolean
  timer: number
}

let hold: Hold | null = null

/** 哪个框里正在组字：这时不接（换框会打断组字） */
let composingAnywhere = false
if (typeof document !== 'undefined') {
  document.addEventListener('compositionstart', () => (composingAnywhere = true), true)
  document.addEventListener('compositionend', () => (composingAnywhere = false), true)
}

/** 光标在屏上的位置：接字框放在那儿，输入法的候选框跟着出在光标旁边 */
function caretRect(): { left: number; top: number; height: number } | null {
  const sel = document.getSelection()
  if (sel?.rangeCount) {
    const r = sel.getRangeAt(0).getBoundingClientRect()
    if (r.top || r.left || r.height) return { left: r.left, top: r.top, height: r.height || 16 }
  }
  const el = document.activeElement
  if (el instanceof HTMLElement && el !== document.body) {
    const r = el.getBoundingClientRect()
    if (r.width || r.height) return { left: r.left, top: r.top, height: Math.min(r.height, 24) || 16 }
  }
  return null
}

/**
 * 一个看不见的接字框，放在光标那儿（输入法的候选框出在光标旁边）。这里和新建笔记那一处（new-note-hold.ts）共用这一个
 */
export function catcherBox(className: string): HTMLTextAreaElement {
  const box = document.createElement('textarea')
  box.setAttribute('aria-hidden', 'true')
  box.tabIndex = -1
  box.className = className
  box.spellcheck = false
  const at = caretRect()
  Object.assign(box.style, {
    position: 'fixed',
    left: at ? `${Math.max(0, at.left)}px` : '-10000px',
    top: at ? `${Math.max(0, at.top)}px` : '0',
    width: '10px',
    height: `${at?.height ?? 10}px`,
    opacity: '0',
    pointerEvents: 'none',
    resize: 'none',
    border: '0',
    padding: '0',
    overflow: 'hidden',
  })
  document.body.appendChild(box)
  return box
}

/** 正在接字 */
export const holdingKeys = () => hold !== null

/**
 * 焦点要换地方了（在按键、点击的那次事件里同步叫）：先接住这之后打的字，等 handKeys 交给新地方。
 * 已经在接：接着接。正在组字：不接（这一下不是用户按的键，换框会打断组字）
 */
export function holdKeys(): void {
  if (hold || composingAnywhere) return
  const active = document.activeElement
  const was = active instanceof HTMLElement && active !== document.body ? active : null
  const box = catcherBox('focus-hold')
  const h: Hold = { box, ops: [], was, composing: false, to: null, handing: false, timer: 0 }
  box.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || !KEYS.has(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    h.ops.push({ key: e.key, code: e.code, shift: e.shiftKey, alt: e.altKey })
  })
  box.addEventListener('input', (e) => {
    if ((e as InputEvent).isComposing || h.composing || !box.value) return
    h.ops.push({ text: box.value })
    box.value = ''
  })
  box.addEventListener('compositionstart', () => (h.composing = true))
  box.addEventListener('compositionend', (e) => {
    h.composing = false
    if (e.data) h.ops.push({ text: e.data })
    box.value = ''
    if (h.to) queueMicrotask(() => hold === h && handOver(h))
  })
  // 别处拿走了焦点（带 autoFocus 的小框自己抢了、用户点了别处）：记下的补进拿到焦点的那处。窗口失焦时焦点还在接字框上，不算
  box.addEventListener('blur', () =>
    queueMicrotask(() => {
      if (hold !== h || h.handing || document.activeElement === box) return
      const now = document.activeElement
      if (now instanceof HTMLElement && now !== document.body) return done(h, () => {})
      giveBack(h)
    }),
  )
  hold = h
  box.focus({ preventScroll: true })
  // 正在组字时不还（会打断组字）：组完再等一轮
  const wait = () => (h.timer = window.setTimeout(() => hold === h && (h.composing ? wait() : giveBack(h)), GIVE_UP_MS))
  wait()
}

/** 没人来接：还给原来那处（它不在了就只收起接字框，焦点留在页面上） */
function giveBack(h: Hold) {
  done(h, () => (h.was?.isConnected ? h.was.focus({ preventScroll: true }) : h.box.blur()))
}

/** 交出去：放焦点、拿掉接字框、补进记下的 */
function done(h: Hold, focus: () => void) {
  h.handing = true
  focus()
  h.handing = false
  if (document.activeElement === h.box) return
  clearTimeout(h.timer)
  if (hold === h) hold = null
  h.box.remove()
  replay(h.ops)
}

/** 交给 h.to 那处；焦点没放上（小框还藏着量位置）就接着接，等下一次 handKeys */
function handOver(h: Hold) {
  const to = h.to!
  h.to = null
  done(h, to)
}

/**
 * 新地方好了：焦点给它（元素，或者放焦点的那一下），接着的字按顺序补进去。没在接字时就是放焦点。
 * 组字没完时等组完；交是在这次事件之后（微任务里）做，React 正在提交时叫也行
 */
export function handKeys(to: HTMLElement | (() => void) | null | undefined): void {
  if (!to) return
  const focus = typeof to === 'function' ? to : () => to.focus({ preventScroll: true })
  const h = hold
  if (!h) return focus()
  h.to = focus
  if (!h.composing) queueMicrotask(() => hold === h && h.to && handOver(h))
}

/** 把一下补进现在有焦点的那处：字照打字插进去，键照按键发；每一下之后让界面画完（下一下看到的是这一下以后的样子） */
function replay(ops: Op[]) {
  for (const op of ops) {
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || el === document.body) return
    if ('text' in op) document.execCommand('insertText', false, op.text)
    else {
      const init = { key: op.key, code: op.code, shiftKey: op.shift, altKey: op.alt, bubbles: true, cancelable: true, composed: true }
      if (el.dispatchEvent(new KeyboardEvent('keydown', init))) keyDefault(el, op.key)
      el.dispatchEvent(new KeyboardEvent('keyup', init))
    }
    flushSync(() => {})
  }
}

/** 发出去的键没人拦（preventDefault）：做浏览器本来会做的那一下（发的不是真按键，浏览器不做） */
function keyDefault(el: HTMLElement, key: string) {
  const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null
  if (key === 'Backspace') document.execCommand('delete')
  else if (key === 'Delete') document.execCommand('forwardDelete')
  else if (key === 'Enter' && (el instanceof HTMLTextAreaElement || el.isContentEditable)) document.execCommand('insertLineBreak')
  else if (field && (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End')) {
    const end = field.value.length
    const at = key === 'Home' ? 0 : key === 'End' ? end : Math.max(0, Math.min(end, (field.selectionStart ?? 0) + (key === 'ArrowLeft' ? -1 : 1)))
    field.setSelectionRange(at, at)
  }
}

/** 代替 autoFocus：挂上时拿焦点，接着的字补进来（没在接字时就是 autoFocus） */
export function takeFocus(el: HTMLElement | null): void {
  if (el) handKeys(el)
}

/** 同 takeFocus，给已经有 ref 的框：on 变成 true 时拿焦点 */
export function useTakeFocus(ref: RefObject<HTMLElement | null>, on = true): void {
  useLayoutEffect(() => {
    if (on) handKeys(ref.current)
  }, [on, ref])
}

/**
 * 弹层刚挂上、还藏着量位置时焦点放不上：先接字，一帧帧再放（最多 frames 帧），放上了把接着的字补进去；
 * 放不上（弹层一直没露出来）由接字那边过一会儿还给原来那处。返回撤掉的函数（弹层关了：还在接的还给原来那处）
 */
export function focusSoon(get: () => HTMLElement | null | undefined, frames = 30): () => void {
  const before = hold
  holdKeys()
  const mine = hold !== before ? hold : null
  let raf = 0
  const tryFocus = (n: number) => {
    const el = get()
    if (el) handKeys(el)
    raf = requestAnimationFrame(() => {
      const now = get()
      if (now && document.activeElement === now) return
      if (n > 0) tryFocus(n - 1)
      else if (mine && hold === mine) giveBack(mine)
    })
  }
  raf = requestAnimationFrame(() => tryFocus(frames))
  return () => {
    cancelAnimationFrame(raf)
    if (mine && hold === mine) giveBack(mine)
  }
}
