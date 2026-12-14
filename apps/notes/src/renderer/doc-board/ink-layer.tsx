/**
 * 白板笔迹层（方案 B「白板笔迹层」，2026-11-25；格式 @cn/format ink.ts，DESIGN.v3 6.6「白板笔迹」）：Mac 上看、改 iPad 写的笔迹。
 * - 画：白板上盖一块和视野一样大的 canvas（不随 CSS zoom 放大，只画看得见的笔；缩到 40% 以下画简化的）；
 *   挂在卡上的组跟着那张卡画（每次画的时候量那张卡的位置：拖卡、列里上面插了一段、列宽 400、推开都跟着），卡看不见（收起的列、删了）就不画；
 *   深色主题照 PencilKit 反亮度（darkInk）。
 * - 改（Mac 第一版只改不写，用户定）：点一笔选中它那一组（⇧ 点加减一组）；空白处按住拖是框选，碰到的笔和卡一起选上；
 *   按住选中的笔拖是挪；操作条「已选N笔 · 颜色 ▾ · 转成文字 ｜ 删除」（转成文字 task-276m4，DocBoardView 做）；⌫ 删、Esc 取消。
 *   每一下写一次笔迹文件、提交一次，⌘Z 撤回（和白板别的动作同一串）。
 *   鼠标在空白处拖永远是框选，不会写出笔来。
 */
import { trackDrag } from '@cn/design/drag-end'
import { useDismiss } from '@cn/design/dismiss'
import {
  deleteInk,
  HIGHLIGHT_COLORS,
  INK_COLORS,
  inkColor,
  type InkDoc,
  inkGroups,
  type InkGroup,
  type InkStroke,
  inkStrokes,
  moveInk,
  parseInk,
  printInk,
  recolorInk,
} from '@cn/format'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ipcOn } from '../crash/ipc'
import { useT } from '../i18n'
import { t as tNow } from '../../shared/i18n'
import { titleOf } from '../../shared/layout'
import { SelBar } from '../multi-select/SelBar'
import { anchorOf, FloatPop, type PopAnchor } from '../pop-place'
import { distTo, geomOf, type InkGeom, paintInk, roughBox, shownColor, touchesBox } from './ink-draw'
import { topRowBoxes } from './top-hint'

type Pt = { x: number; y: number }

/** 缩到这个比例以下画简化的笔（只连控制点） */
const LOD_BELOW = 0.4
/** 点中一笔：离笔多远（屏幕上的点）还算点中 */
const HIT_PX = 4

export interface InkLayerProps {
  notePath: string
  readOnly: boolean
  /** 画布上真正的比例（CSS zoom） */
  scale: number
  wrap: RefObject<HTMLDivElement | null>
  plane: RefObject<HTMLDivElement | null>
  /** 卡的编号 → 白板上那张卡的元素（看不见是 null） */
  cardEl(id: string): HTMLElement | null
  /**
   * 一步做完：进白板的 ⌘Z、底部提示带「撤回」（before / after 是笔迹文件的全文）。动手的当下就进（写完之前按 ⌘Z 也撤的是这一步）；
   * 返回的函数：主进程和外面改的合过、写进去的和 after 不一样时，把这一步的 after 换成真写进去的
   */
  step(before: string, after: string, what: string): (written: string) => void
  /** 选了笔：卡的选中由白板自己管，这里只告诉它「点了笔」（点一笔时卡不再选着） */
  onPick(): void
  /** 拖着卡、改着字：操作条先藏起来 */
  hidden: boolean
  /** 同时选着几张卡（框选碰到的）：只出这一条操作条，写「已选N笔 · M张卡」，删除连卡一起删 */
  cards: number
  removeCards(): void
  /** 这块白板在前台 */
  active: boolean
  focus(): void
  /** 「转成文字」（task-276m4）：选着的这几笔交给白板转成一张文字卡 */
  toText(ids: string[]): void
}

/** 手写转成文字要的：哪几组、只选了一组里几笔时是哪几笔、那几组的原点（白板坐标，挂卡的跟着卡真实的位置）、占的地方 */
export interface InkPick {
  groups: string[]
  strokes: string[]
  origins: Record<string, Pt>
  box: { x: number; y: number; w: number; h: number }
}

export interface InkLayer {
  text: string
  /** 笔迹文件现在的全文（刚写的也算，不等下一次画） */
  latest(): string
  doc: InkDoc
  sel: ReadonlySet<string>
  node: ReactNode
  /** 鼠标按下：点在笔上就选中（拖就是挪）并返回 true，白板别的处理不再管 */
  down(e: React.MouseEvent): boolean
  /** 框选：两个角（窗口坐标）、加在已选的上面 */
  marquee(a: Pt, b: Pt, add: boolean): void
  clear(): void
  /** ⌫ 删、Esc 取消；处理了返回 true */
  key(e: React.KeyboardEvent): boolean
  /** 撤回、重做：把笔迹文件写成这样（盘上和以为的不一样时主进程按编号合） */
  restore(text: string, what: string): void
  /** 写一步（白板装饰 decor/layer.tsx 写贴纸、胶带那几行用）：进白板的撤回；没变、只读时不写，返回 false */
  write(next: InkDoc, what: string, commit: string): boolean
  /**
   * 照白板上画的样子把手写拍成一张 PNG（白底、浅色下的颜色，最长边 1600）：费曼拿它当材料交给看图那家。
   * on：只拍挂在这几张卡上的（卡的编号）；不给是整块白板的。一笔都没有交回 null
   */
  snapshot(on?: ReadonlySet<string>): { mime: 'image/png'; base64: string } | null
  /** 这几笔转成文字要交的（组、笔、原点、占的地方）；一笔都画不出来（卡收起了、删了）是 null */
  pick(ids: Iterable<string>): InkPick | null
  /** 每一笔在白板上占的地方和它的组（整块白板转成文字时分块用，@cn/format inkBlocks） */
  pieces(): { group: string; box: { x: number; y: number; w: number; h: number } }[]
  /** 这几组（ink-from）现在还在的那几笔；strokes 给了只要这几笔 */
  strokesOf(groups: readonly string[], strokes?: readonly string[]): string[]
  /** 选中这几笔，选中框闪一下（点卡片上的笔形标记回到原笔迹） */
  select(ids: readonly string[], flash?: boolean): void
  /** 右键点在笔上：选中它那一组（点在选着的笔上时选着的不变），交回选着的；没点在笔上是 null */
  pickAt(cx: number, cy: number): string[] | null
  /** 改这几笔的颜色（右键菜单「颜色 ›」） */
  recolor(c: string, ids: Iterable<string>): void
  /** 删除这几笔（右键菜单「删除」） */
  remove(ids: Iterable<string>): void
  /** 笔迹颜色那几颗（右键菜单「颜色 ›」）：这几笔能用的颜色、名字、是不是现在的颜色 */
  colorChoices(ids: Iterable<string>): { c: string; name: string; on: boolean }[]
}

/** 两种颜色（#rrggbb）差不多吗：RGB 各通道差的平均不到 24 */
function near(a: string, b: string): boolean {
  const rgb = (c: string) => {
    const m = /^#([0-9a-f]{6})/i.exec(c.trim())
    if (!m) return null
    const v = parseInt(m[1]!, 16)
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
  }
  const x = rgb(a)
  const y = rgb(b)
  return !!x && !!y && (Math.abs(x[0]! - y[0]!) + Math.abs(x[1]! - y[1]!) + Math.abs(x[2]! - y[2]!)) / 3 < 24
}

/**
 * 读这块白板的笔迹文件，外面改了（iPad 同步下来、别处写的）跟着重读。
 * 这边正在写的时候（连着贴两张贴纸、删了马上撤回）读回来的可能是写之前的，不拿它盖掉这边新的：
 * 写着的时候、读的时候这边又改过（gen 变了）读回来的都不要，写完了再读一次。读 PDF 的笔迹（reading/pdf-ink.tsx）也用这一份
 */
export function useInkText(notePath: string): [string, (s: string) => void, React.MutableRefObject<string>, <T>(p: Promise<T>) => Promise<T>] {
  const [text, setText] = useState('')
  const ref = useRef('')
  const gen = useRef(0)
  /** 正在写的有几个 */
  const busy = useRef(0)
  const readRef = useRef<() => void>(() => undefined)
  const apply = (s: string) => {
    ref.current = s
    setText(s)
  }
  const set = (s: string) => {
    gen.current++
    apply(s)
  }
  /** 写笔迹文件都走这里：写完（最后一个）再读一次盘，写着时外面改的不丢 */
  const track = <T,>(p: Promise<T>): Promise<T> => {
    busy.current++
    const done = () => {
      busy.current--
      if (!busy.current) readRef.current()
    }
    p.then(done, done)
    return p
  }
  useEffect(() => {
    let live = true
    const read = () => {
      if (busy.current) return
      const g = gen.current
      void window.cn.inkRead(notePath).then(
        (s) => live && !busy.current && g === gen.current && s !== ref.current && apply(s),
        (e) => console.error('读笔迹失败', e),
      )
    }
    readRef.current = read
    set('')
    read()
    const off = ipcOn(window.cn.onFilesChanged, 'cn.onFilesChanged')(read)
    return () => {
      live = false
      readRef.current = () => undefined
      off()
    }
  }, [notePath])
  return [text, set, ref, track]
}

export function useInkLayer(p: InkLayerProps): InkLayer {
  const t = useT()
  const [text, setText, textRef, track] = useInkText(p.notePath)
  const doc = useMemo(() => parseInk(text), [text])
  /** 改的时候用最新的那份（拖着的时候外面改了也不拿旧的写回去） */
  const docRef = useRef(doc)
  docRef.current = doc
  const groups = useMemo(() => inkGroups(doc), [doc])
  const strokes = useMemo(() => inkStrokes(doc), [doc])
  const byGroup = useMemo(() => {
    const m = new Map<string, InkStroke[]>()
    for (const s of strokes) m.set(s.g, [...(m.get(s.g) ?? []), s])
    return m
  }, [strokes])
  const [sel, setSel] = useState<Set<string>>(new Set())
  // 文件变了（撤回、外面删了）：选着的里面已经没有的去掉
  useEffect(() => {
    const ids = new Set(strokes.map((s) => s.id))
    setSel((cur) => ([...cur].every((id) => ids.has(id)) ? cur : new Set([...cur].filter((id) => ids.has(id)))))
  }, [strokes])
  /** 拖着选中的笔：挪了多少（白板坐标），画的时候加上 */
  const [drag, setDrag] = useState<Pt | null>(null)
  const [colors, setColors] = useState<PopAnchor | null>(null)
  /** 选中框闪一下（点卡片上的笔形标记回到原笔迹）：闪的时候量好的框（窗口坐标）和一个号（再点一次重新闪） */
  const [flashBox, setFlashBox] = useState<{ n: number; left: number; top: number; width: number; height: number } | null>(null)
  const wantFlash = useRef(false)
  const [up, setUp] = useState(true)
  const canvas = useRef<HTMLCanvasElement>(null)
  const pRef = useRef(p)
  pRef.current = p

  // ----- 量位置：组的原点在白板上的哪（挂卡的跟着卡），每次画的时候量 -----
  const placeOf = (g: InkGroup, cards: Map<string, Pt | null>): Pt | null => {
    if (g.on === null) return { x: g.x, y: g.y }
    if (!cards.has(g.on)) {
      const el = pRef.current.cardEl(g.on)
      const plane = pRef.current.plane.current
      if (!el || !plane || !el.checkVisibility()) cards.set(g.on, null)
      else {
        const r = el.getBoundingClientRect()
        const b = plane.getBoundingClientRect()
        const s = pRef.current.scale || 1
        cards.set(g.on, { x: (r.left - b.left) / s, y: (r.top - b.top) / s })
      }
    }
    const c = cards.get(g.on)
    return c ? { x: c.x + g.x, y: c.y + g.y } : null
  }

  /** 这一回画出来的每一笔在白板上的原点（点中、框选用；没画的不在里面） */
  const shown = useRef(new Map<string, { s: InkStroke; g: InkGeom; o: Pt }>())
  /** 挂着笔的卡和它们所在的列：长高、挪了就重画 */
  const watched = useRef(new Set<Element>())
  const ro = useRef<ResizeObserver | null>(null)

  const draw = () => {
    const cv = canvas.current
    const w = pRef.current.wrap.current
    const plane = pRef.current.plane.current
    if (!cv || !w || !plane) return
    const t0 = performance.now()
    const area = cv.parentElement!
    const ar = area.getBoundingClientRect()
    const wr = w.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const cw = Math.round(w.clientWidth)
    const ch = Math.round(w.clientHeight)
    cv.style.left = `${wr.left - ar.left}px`
    cv.style.top = `${wr.top - ar.top}px`
    cv.style.width = `${cw}px`
    cv.style.height = `${ch}px`
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
      cv.width = Math.round(cw * dpr)
      cv.height = Math.round(ch * dpr)
    }
    const ctx = cv.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, cv.width, cv.height)
    shown.current = new Map()
    if (!strokes.length) return
    const s = pRef.current.scale || 1
    const pr = plane.getBoundingClientRect()
    const ox = pr.left - wr.left
    const oy = pr.top - wr.top
    // 视野（白板坐标），四周多留一点
    const pad = 8 / s
    const vx0 = -ox / s - pad
    const vy0 = -oy / s - pad
    const vx1 = (cw - ox) / s + pad
    const vy1 = (ch - oy) / s + pad
    const dark = document.documentElement.dataset.tone === 'dark'
    const css = getComputedStyle(area)
    const acc = css.getPropertyValue('--acc').trim() || '#12805a'
    const glowAlt = `color-mix(in srgb, ${css.getPropertyValue('--t1').trim() || '#15231d'} 40%, transparent)`
    const lod = s < LOD_BELOW
    const cards = new Map<string, Pt | null>()
    const sel = selRef.current
    const d = dragRef.current
    let bx0 = Infinity
    let by0 = Infinity
    let bx1 = -Infinity
    let by1 = -Infinity
    const wantWatch = new Set<Element>()
    for (const st of strokes) {
      const g = groups.get(st.g)
      if (!g) continue
      const o0 = placeOf(g, cards)
      if (!o0) continue
      if (g.on) {
        const el = pRef.current.cardEl(g.on)
        if (el) {
          wantWatch.add(el)
          const col = el.closest('.db-col')
          if (col) wantWatch.add(col)
        }
      }
      const rough = roughBox(st)
      if (!rough) continue
      const on = sel.has(st.id)
      const o = on && d ? { x: o0.x + d.x, y: o0.y + d.y } : o0
      const [x0, y0, x1, y1] = rough
      if (o.x + x1 < vx0 || o.x + x0 > vx1 || o.y + y1 < vy0 || o.y + y0 > vy1) {
        if (on) {
          bx0 = Math.min(bx0, o.x + x0)
          by0 = Math.min(by0, o.y + y0)
          bx1 = Math.max(bx1, o.x + x1)
          by1 = Math.max(by1, o.y + y1)
        }
        continue
      }
      const geom = geomOf(st)
      if (!geom) continue
      if (on) {
        bx0 = Math.min(bx0, o.x + geom.box[0])
        by0 = Math.min(by0, o.y + geom.box[1])
        bx1 = Math.max(bx1, o.x + geom.box[2])
        by1 = Math.max(by1, o.y + geom.box[3])
      }
      shown.current.set(st.id, { s: st, g: geom, o })
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (ox + o.x * s), dpr * (oy + o.y * s))
      const color = shownColor(st.c, dark)
      if (on) {
        // 选中的笔：强调色的光晕（照小样 drop-shadow 2px + 1px）；笔的颜色和强调色差不多（薄荷的绿墨水）时光晕看不出，换成字色 40%
        ctx.shadowColor = near(color, acc) ? glowAlt : acc
        ctx.shadowBlur = 4 * dpr
      }
      paintInk(ctx, geom, color, { dark, k: s * dpr, lod: lod && !on })
      if (on) {
        ctx.shadowBlur = 0
        ctx.shadowColor = 'transparent'
      }
    }
    ctx.globalAlpha = 1
    // 选中的那几笔外面一圈虚线框（四周空 6，圆角 8，1.5px 强调色）
    if (sel.size && bx0 < Infinity) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const l = ox + bx0 * s - 6
      const tp = oy + by0 * s - 6
      const r = ox + bx1 * s + 6
      const b = oy + by1 * s + 6
      ctx.strokeStyle = acc
      ctx.lineWidth = 1.5
      ctx.setLineDash([5, 4])
      ctx.beginPath()
      ctx.roundRect(l, tp, r - l, b - tp, 8)
      ctx.stroke()
      ctx.setLineDash([])
      selBox.current = { left: wr.left + l, top: wr.top + tp, right: wr.left + r, bottom: wr.top + b }
      if (wantFlash.current) {
        wantFlash.current = false
        const n = Date.now()
        setFlashBox({ n, left: wr.left - ar.left + l, top: wr.top - ar.top + tp, width: r - l, height: b - tp })
      }
    } else selBox.current = null
    // 正在改字的那张卡：笔迹在这块按卡的圆角挖空，底下的手写不透上来（卡是实底、玻璃主题半透明都一样；iPad BoardInkLayer 同样挖空，task-03bb7）；
    // 连卡外那圈 4 的改字光圈（.db-card.editing 的 box-shadow）一起挖，光圈完整；卡打着字长高了跟着重画（下面的 ResizeObserver）
    const ed = plane.querySelector<HTMLElement>('.db-card.editing')
    if (ed) {
      const r = ed.getBoundingClientRect()
      const ring = 4 * s
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = 'destination-out'
      ctx.beginPath()
      ctx.roundRect(r.left - wr.left - ring, r.top - wr.top - ring, r.width + 2 * ring, r.height + 2 * ring, (parseFloat(getComputedStyle(ed).borderTopLeftRadius) || 0) * s + ring)
      ctx.fill()
      ctx.globalCompositeOperation = 'source-over'
      wantWatch.add(ed)
    }
    // 挂着笔的卡（和它的列）长高了、挪了：重画
    if (!ro.current) ro.current = new ResizeObserver(() => schedule())
    for (const el of watched.current) if (!wantWatch.has(el)) ro.current.unobserve(el)
    for (const el of wantWatch) if (!watched.current.has(el)) ro.current.observe(el)
    watched.current = wantWatch
    // 这一帧画了几笔、用了多久（性能测试 ink-perf.spec.ts 读）
    cv.dataset.shown = String(shown.current.size)
    cv.dataset.ms = (performance.now() - t0).toFixed(2)
    if (!cv.dataset.first && strokes.length) cv.dataset.first = cv.dataset.ms
  }
  const selRef = useRef(sel)
  selRef.current = sel
  const dragRef = useRef(drag)
  dragRef.current = drag
  const selBox = useRef<{ left: number; top: number; right: number; bottom: number } | null>(null)
  const drawRef = useRef(draw)
  drawRef.current = draw
  const raf = useRef(0)
  const schedule = () => {
    if (raf.current) return
    raf.current = requestAnimationFrame(() => {
      raf.current = 0
      drawRef.current()
    })
  }

  // 每画一次白板（卡挪了、字改了、缩放了）就重画；滚动、窗口变大小、换主题也重画
  useLayoutEffect(() => drawRef.current())
  useEffect(() => {
    const w = p.wrap.current
    const plane = p.plane.current
    if (!w) return
    w.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    const r = new ResizeObserver(schedule)
    r.observe(w)
    if (plane) r.observe(plane)
    const mo = new MutationObserver(schedule)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tone', 'data-skin'] })
    return () => {
      w.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      r.disconnect()
      mo.disconnect()
      ro.current?.disconnect()
      ro.current = null
      watched.current = new Set()
      cancelAnimationFrame(raf.current)
      raf.current = 0
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.wrap, p.plane])

  // ----- 点中、框选 -----
  const toPlane = (cx: number, cy: number): Pt | null => {
    const plane = p.plane.current
    if (!plane) return null
    const r = plane.getBoundingClientRect()
    const s = p.scale || 1
    return { x: (cx - r.left) / s, y: (cy - r.top) / s }
  }
  const hitAt = (cx: number, cy: number): InkStroke | null => {
    const q = toPlane(cx, cy)
    if (!q) return null
    const tol = HIT_PX / (p.scale || 1)
    const list = [...shown.current.values()]
    for (let i = list.length - 1; i >= 0; i--) {
      const { s, g, o } = list[i]!
      const [x0, y0, x1, y1] = g.box
      const lx = q.x - o.x
      const ly = q.y - o.y
      if (lx < x0 - tol || lx > x1 + tol || ly < y0 - tol || ly > y1 + tol) continue
      if (distTo(g, lx, ly) <= tol) return s
    }
    return null
  }
  const groupOf = (s: InkStroke) => (byGroup.get(s.g) ?? [s]).map((x) => x.id)

  // ----- 写：一下一次写、一次提交，进白板的 ⌘Z -----
  const title = titleOf(p.notePath)
  const save = (next: InkDoc, what: string, commit: string) => {
    const before = textRef.current
    const after = printInk(next)
    if (after === before || p.readOnly) return false
    setText(after)
    const fix = p.step(before, after, what)
    void track(window.cn.inkWrite(p.notePath, after, before, `${commit} · ${title}`)).then(
      (r) => {
        if (r.text !== after) {
          setText(r.text)
          fix(r.text)
        }
      },
      (e) => {
        setText(before)
        fix(before)
        console.error('写笔迹失败', e)
      },
    )
    return true
  }
  const now = () => Date.now()
  const move = (ids: string[], dx: number, dy: number) => {
    const n = ids.length
    // 拖着挪笔迹是小操作：不出提示（2026-11-25 偏好「小操作不弹成功提示」），⌘Z 照样撤回
    save(moveInk(docRef.current, ids, dx, dy, { now: now() }), '', `笔迹：移动 ${n} 笔`) // 不翻：提交说明
  }
  const recolor = (c: string, from: Iterable<string> = sel) => {
    const ids = [...from].filter((id) => {
      const s = strokes.find((x) => x.id === id)
      if (!s) return false
      const hl = (HIGHLIGHT_COLORS as readonly string[]).includes(c)
      return hl ? s.pen === 'marker' : s.pen !== 'marker'
    })
    const n = ids.length
    if (!n) return
    save(recolorInk(docRef.current, ids, c, { now: now() }), tNow('已更改 {n} 笔的颜色', { n }), `笔迹：${n} 笔改了颜色`) // 不翻：提交说明
  }
  const remove = (ids: Iterable<string>) => {
    const list = [...ids]
    const n = list.length
    if (!n) return
    save(deleteInk(docRef.current, list), tNow('已删除 {n} 笔', { n }), `笔迹：删了 ${n} 笔`) // 不翻：提交说明
    setSel(new Set())
  }

  const down = (e: React.MouseEvent): boolean => {
    if (e.button !== 0) return false
    const hit = hitAt(e.clientX, e.clientY)
    if (!hit) return false
    e.preventDefault()
    e.stopPropagation()
    p.focus()
    const grp = groupOf(hit)
    let next: Set<string>
    if (e.shiftKey) {
      next = new Set(sel)
      const allIn = grp.every((id) => next.has(id))
      for (const id of grp) allIn ? next.delete(id) : next.add(id)
    } else next = sel.has(hit.id) ? new Set(sel) : new Set(grp)
    setSel(next)
    p.onPick()
    setColors(null)
    if (p.readOnly || !next.has(hit.id)) return true
    const start = toPlane(e.clientX, e.clientY)!
    let moved = false
    let last: Pt = { x: 0, y: 0 }
    trackDrag(e, {
      move: (ev: MouseEvent) => {
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return
        moved = true
        const q = toPlane(ev.clientX, ev.clientY)!
        last = { x: q.x - start.x, y: q.y - start.y }
        setDrag(last)
      },
      end: () => {
        setDrag(null)
        if (moved) move([...next], last.x, last.y)
      },
    })
    return true
  }

  const marquee = (a: Pt, b: Pt, add: boolean) => {
    const pa = toPlane(Math.min(a.x, b.x), Math.min(a.y, b.y))
    const pb = toPlane(Math.max(a.x, b.x), Math.max(a.y, b.y))
    if (!pa || !pb) return
    const hits = [...shown.current.values()].filter(({ g, o }) => touchesBox(g, pa.x - o.x, pa.y - o.y, pb.x - o.x, pb.y - o.y)).map(({ s }) => s.id)
    const next = new Set(add ? [...baseSel.current, ...hits] : hits)
    setSel((cur) => (cur.size === next.size && [...next].every((id) => cur.has(id)) ? cur : next))
  }
  /** 框选开始时已经选着的（⇧ 框选加在它们上面） */
  const baseSel = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!drag) baseSel.current = sel
  }, [sel, drag])

  const clear = () => {
    setColors(null)
    if (sel.size) setSel(new Set())
  }
  const key = (e: React.KeyboardEvent): boolean => {
    if (!sel.size) return false
    if ((e.key === 'Backspace' || e.key === 'Delete') && !p.readOnly) {
      e.preventDefault()
      remove(sel)
      return true
    }
    if (e.key === 'Escape') {
      clear()
      return false
    }
    return false
  }
  const restore = (next: string, what: string) => {
    const before = textRef.current
    setText(next)
    void track(window.cn.inkWrite(p.notePath, next, before, `笔迹：${what} · ${title}`)).then( // 不翻：提交说明
      (r) => r.text !== next && setText(r.text),
      (e) => (setText(before), console.error('写笔迹失败', e)),
    )
  }

  // ----- 操作条：已选N笔（· M张卡）· 颜色 ▾ ｜ 删除 -----
  const picked = strokes.filter((s) => sel.has(s.id))
  const hasMarker = picked.some((s) => s.pen === 'marker')
  const hasInk = picked.some((s) => s.pen !== 'marker')
  const dark = document.documentElement.dataset.tone === 'dark'
  /** 选中的几笔都是一个颜色：就是它（「颜色」按钮上画这个点，浮层里这一颗带圈） */
  const same = picked.length && picked.every((s) => inkColor(s.c) === inkColor(picked[0]!.c)) ? inkColor(picked[0]!.c) : null
  const names: Record<string, string> = {
    '#1d2421': t('黑'),
    '#1e4aa4': t('蓝'),
    '#9f2323': t('红'),
    '#12805a': t('绿'),
    '#c27700': t('橙'),
    '#ffd84d': t('黄'),
    '#9be3b7': t('浅绿'),
    '#ffb3c7': t('粉'),
  }
  const swatches = (list: readonly string[], label: string) => (
    <div className="ink-sw-row" role="group" aria-label={label}>
      {list.map((c) => (
        <button
          key={c}
          type="button"
          className={'ink-sw' + (same === c ? ' on' : '')}
          aria-label={names[c] ?? c}
          aria-pressed={same === c}
          data-tip={names[c] ?? c}
          data-side="below"
          data-c={c}
          style={{ background: shownColor(c, dark) }}
          onClick={() => (recolor(c), setColors(null), p.focus())}
        />
      ))}
    </div>
  )
  const node = (
    <>
      <canvas ref={canvas} className="db-ink" aria-hidden data-testid="db-ink" data-strokes={strokes.length} />
      {flashBox && <div key={flashBox.n} className="db-ink-flash" data-testid="ink-flash" style={{ left: flashBox.left, top: flashBox.top, width: flashBox.width, height: flashBox.height }} onAnimationEnd={() => setFlashBox(null)} />}
      {sel.size > 0 && p.active && (
        <SelBar
          count={p.cards ? t('已选 {n} 笔 · {m} 张卡', { n: sel.size, m: p.cards }) : t('已选 {n} 笔', { n: sel.size })}
          items={
            p.readOnly
              ? []
              : [
                  { k: 'color', label: t('颜色'), ...(same ? { dot: shownColor(same, dark) } : { icon: 'symbol-color' as const }), menu: true, tip: t('改这几笔的颜色') },
                  // 手写转成文字（task-276m4）：排在颜色后面、删除前面，原来两颗的位置不动；窄了先收颜色，它留字
                  ...(p.cards ? [] : [{ k: 'text', label: t('转成文字'), icon: 'case-sensitive' as const, keep: true as const, tip: t('所选笔迹转成一张文字卡片') }]),
                  { k: 'delete', label: t('删除'), icon: 'trash', red: true, sep: true, tip: p.cards ? t('删除所选笔迹和卡片') : t('删除所选笔迹'), keys: '⌫' },
                ]
          }
          foldOrder={['color']}
          label={t('选中的笔迹')}
          testid="ink-selbar"
          hidden={p.hidden || !!drag}
          open={colors ? 'color' : null}
          scrollers={[p.wrap.current]}
          measure={() => {
            const area = p.wrap.current?.parentElement
            if (!area || !p.wrap.current?.checkVisibility()) return null
            const a = area.getBoundingClientRect()
            // 左边的工具板：操作条不压着它（设计稿 A 的浅色图压住了「子白板」那一项），这一格从它右边算起
            const pal = area.querySelector<HTMLElement>(':scope > .bpal')?.getBoundingClientRect()
            return { sel: selBox.current, area: { left: pal && pal.width ? Math.max(a.left, pal.right) : a.left, top: a.top, right: a.right, bottom: a.bottom }, avoid: topRowBoxes(area) }
          }}
          onAct={(k, el) => {
            if (k === 'delete') {
              remove(sel)
              if (p.cards) p.removeCards()
            } else if (k === 'text') {
              setColors(null)
              p.toText([...sel])
            } else if (k === 'color') {
              // 操作条在选区上面：浮层往上开，不盖住要改的那几笔
              setUp(el.closest<HTMLElement>('.selbar')?.dataset.below !== '1')
              setColors((c) => (c ? null : anchorOf(el)))
            }
          }}
        />
      )}
      {colors && sel.size > 0 && (
        <FloatPop at={colors} gap={6} up={up} className="ink-colors" role="dialog" aria-label={t('笔迹颜色')} data-testid="ink-colors" onMouseDown={(e) => e.preventDefault()}>
          {hasInk && (
            <>
              <div className="ink-sw-h">{t('墨水')}</div>
              {swatches(INK_COLORS, t('墨水'))}
            </>
          )}
          {hasMarker && (
            <>
              <div className="ink-sw-h">{t('荧光笔')}</div>
              {swatches(HIGHLIGHT_COLORS, t('荧光笔'))}
            </>
          )}
        </FloatPop>
      )}
      {colors && <ColorsCloser onClose={() => setColors(null)} />}
    </>
  )
  const snapshot = (on?: ReadonlySet<string>): { mime: 'image/png'; base64: string } | null => {
    const cards = new Map<string, Pt | null>()
    const got: { g: InkGeom; o: Pt; c: string }[] = []
    for (const st of strokes) {
      const g = groups.get(st.g)
      if (!g || (on && (g.on === null || !on.has(g.on)))) continue
      const o = placeOf(g, cards)
      const geom = o && geomOf(st)
      if (o && geom) got.push({ g: geom, o, c: shownColor(st.c, false) })
    }
    if (!got.length) return null
    const pad = 16
    const x0 = Math.min(...got.map((x) => x.o.x + x.g.box[0])) - pad
    const y0 = Math.min(...got.map((x) => x.o.y + x.g.box[1])) - pad
    const x1 = Math.max(...got.map((x) => x.o.x + x.g.box[2])) + pad
    const y1 = Math.max(...got.map((x) => x.o.y + x.g.box[3])) + pad
    const k = Math.min(2, 1600 / Math.max(x1 - x0, y1 - y0))
    const cv = document.createElement('canvas')
    cv.width = Math.max(1, Math.round((x1 - x0) * k))
    cv.height = Math.max(1, Math.round((y1 - y0) * k))
    const ctx = cv.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, cv.width, cv.height)
    for (const x of got) {
      ctx.setTransform(k, 0, 0, k, (x.o.x - x0) * k, (x.o.y - y0) * k)
      paintInk(ctx, x.g, x.c, { dark: false, k })
    }
    return { mime: 'image/png', base64: cv.toDataURL('image/png').replace(/^data:image\/png;base64,/, '') }
  }

  /** 一笔在白板上的原点和形状（画不出来的是 null） */
  const placed = (st: InkStroke, cards: Map<string, Pt | null>) => {
    const g = groups.get(st.g)
    const o = g && placeOf(g, cards)
    const geom = o && geomOf(st)
    return o && geom ? { g: g!, o, geom } : null
  }
  const pick = (ids: Iterable<string>): InkPick | null => {
    const want = new Set(ids)
    const cards = new Map<string, Pt | null>()
    const got = strokes.filter((s) => want.has(s.id)).map((s) => ({ s, at: placed(s, cards) })).filter((x) => x.at)
    if (!got.length) return null
    const gs = [...new Set(got.map((x) => x.s.g))]
    // 一组的笔全选着就记组；只选了一组里的几笔再记笔号
    const partial = gs.some((g) => (byGroup.get(g) ?? []).some((s) => !want.has(s.id)))
    const x0 = Math.min(...got.map((x) => x.at!.o.x + x.at!.geom.box[0]))
    const y0 = Math.min(...got.map((x) => x.at!.o.y + x.at!.geom.box[1]))
    const x1 = Math.max(...got.map((x) => x.at!.o.x + x.at!.geom.box[2]))
    const y1 = Math.max(...got.map((x) => x.at!.o.y + x.at!.geom.box[3]))
    const origins: Record<string, Pt> = {}
    for (const x of got) origins[x.s.g] = placeOf(x.at!.g, cards)!
    return { groups: gs, strokes: partial ? got.map((x) => x.s.id) : [], origins, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } }
  }
  const pieces = () => {
    const cards = new Map<string, Pt | null>()
    return strokes.flatMap((s) => {
      const at = placed(s, cards)
      if (!at) return []
      const [x0, y0, x1, y1] = at.geom.box
      return [{ group: s.g, box: { x: at.o.x + x0, y: at.o.y + y0, w: x1 - x0, h: y1 - y0 } }]
    })
  }
  const strokesOf = (gs: readonly string[], only?: readonly string[]) => {
    const want = new Set(gs)
    const keep = only?.length ? new Set(only) : null
    return strokes.filter((s) => want.has(s.g) && (!keep || keep.has(s.id))).map((s) => s.id)
  }
  const select = (ids: readonly string[], flash = false) => {
    setColors(null)
    setSel(new Set(ids))
    p.onPick()
    if (flash) {
      wantFlash.current = true
      schedule()
    }
  }
  const pickAt = (cx: number, cy: number): string[] | null => {
    const hit = hitAt(cx, cy)
    if (!hit) return null
    if (sel.has(hit.id)) return [...sel]
    const grp = groupOf(hit)
    setSel(new Set(grp))
    p.onPick()
    setColors(null)
    return grp
  }
  const colorChoices = (ids: Iterable<string>) => {
    const want = new Set(ids)
    const ps = strokes.filter((s) => want.has(s.id))
    const one = ps.length && ps.every((s) => inkColor(s.c) === inkColor(ps[0]!.c)) ? inkColor(ps[0]!.c) : null
    return [...(ps.some((s) => s.pen !== 'marker') ? INK_COLORS : []), ...(ps.some((s) => s.pen === 'marker') ? HIGHLIGHT_COLORS : [])].map((c) => ({ c, name: names[c] ?? c, on: one === c }))
  }

  return { text, latest: () => textRef.current, doc, sel, node, down, marquee, clear, key, restore, write: save, snapshot, pick, pieces, strokesOf, select, pickAt, recolor, remove, colorChoices }
}

/** 颜色小浮层：点外面（网页里也算）、Esc、窗口失焦收起（公共的 useDismiss）；浮层和选中条上那颗颜色按钮算里面 */
export function ColorsCloser(props: { onClose(): void }) {
  useDismiss(true, [], () => props.onClose(), { keep: '.ink-colors, .selbar .sb[data-k="color"]' })
  return null
}
