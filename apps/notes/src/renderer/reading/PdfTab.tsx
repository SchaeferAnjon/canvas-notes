import { PdfCover } from '../feynman/cover'
import type { Mention } from '@cn/ai-chat/mentions'
import { smartZoomOn } from '../pane-zoom'
import { type SmartMem, smartToggle } from '../../shared/zoom-steps'
import { composing } from '../ime'
import { accelFor, isKey, useKeys } from '../keys'
/**
 * 中间栏的 PDF 标签：一页一页往下滚（只画看得到的几页），文字层能选字；
 * 拖一个框就问（框完右栏 AI 输入框顶上那一排第一张就是这块截图，回车就发），没框时 ⌘↵ 问整页、框着时 ⌘↵ 是引用；
 * 框好、选好的工具条和网页、HTML 上的一个样（task-6cxtc）「讲解一下 ↵ · 翻译 · 引用 ⌘↵ ｜ ⋯ · ×」（翻译弹译文小卡、不进对话，task-7g4l8），
 * 「⋯」里拷贝这段（框的是拷贝这块）、翻译设置…；点外面就收（CN-97）；
 * 纸里右边「这里问过」的小框（PdfMarks，task-xcm5z），点了右栏切到笔记那一段、框闪一下；从笔记点回来，翻到那页、框闪两下。
 * 照 design/pdf 方向 A（右栏切换）的 spec 1.2–1.4。
 */
import { Codicon } from '@cn/design'
import { trackDrag } from '@cn/design/drag-end'
import { appSettings } from '../settings-store'
import { pdfZoomName } from '../settings/pdf'
import { openSettingsAt } from '../settings/jump'
import { AiIcon } from '../engine-logo'
import { copy, menuAt, showMenu } from '../ctx/menu'
import { clampScale, fitScale, loadZoom, PRESETS, type PdfZoom, saveZoom, SCALE_MAX, stepScale, wheelScale } from './pdf-zoom'
import { openTranslateSettings, trScopeOn } from '../plugins/services'
import { ActBtn, TabActs } from '../shell/TabActs'
import { CONFUSED, type Highlight, highlightsOf, HL_DOT, type HlKind, quoteRect, type Rect } from '@cn/format'
import { type HlBox, PageHighlights } from './PdfHighlights'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { closePdf, loadPdf, pageText, type PdfDoc, pdfjs } from './pdf'
import { type NoteCardActs, type NoteCardUi, type NoteHit, PdfLinks, textInBox, useNoteCard, usePdfLinkHover, usePdfPage } from '@cn/pdf-view'
import { Markdown } from '../md-render'
import { openLinkHit } from '../ctx/editor-menu'
import { fillCrops } from './crop-fill'
import { PdfFind } from '../find/PdfFind'
import { PdfMarks } from './PdfMarks'
import { pageXf, usePdfInk, type Xf } from './pdf-ink'
import * as R from './store'
import type { Material } from '../../shared/materials'
import type { ReadingThread } from '../../shared/reading'
import { useDismiss } from '@cn/design/dismiss'
import { capStyle, clientArea, useCapPlace } from './cap-place'
import { PanelGuard } from '../crash/Guard'
import { CapButtons, ownKeyHit } from '../sel-bar/CapBar'
import { openTrCard } from '../tr-card'
import { trAskText } from '../../shared/tr-card'
import { useBar } from '../sel-bar/store'
import { cmdById, cmdOut, cmdText, openBarSettings } from '../sel-bar/run'
import { comboOf } from '../../shared/cmd-keys'
import { t as tNow } from '../../shared/i18n'
import { linkOn } from '@cn/family'
import { useFamily } from '../family-store'

/** 「⋯」里提 ParaRead 的那一句点过 × 了（这台 Mac 上记着） */
const PARAREAD_TIP = 'cn.familyTip.pararead'

interface Size {
  w: number
  h: number
  /** 页内坐标（笔迹：cropBox 左上角起、没旋转）→ 100% 时的页面像素（pdf-ink.tsx 的 pageXf） */
  xf: Xf
}
/** 拖框时：页面上的像素 */
interface Drag {
  page: number
  x0: number
  y0: number
  x1: number
  y1: number
}
/** 松手后留着的框（这一页上的比例）或选中的字 */
interface Boxed {
  page: number
  rect: Rect
  quote?: string
}

const PAD_TOP = 24
const GAP = 24
const MIN_BOX = 14
/** 纸左右留白（左边写页码；问过的小框在纸里，右边和左边一样宽，task-2onrm、task-xcm5z） */
const SIDE = 40

export function PdfTab(props: {
  path: string
  active: boolean
  /** 框好了：右栏打开到 AI */
  onAsk(): void
  /** 点了纸里问过的小框：右栏切到笔记那一段 */
  onShowNote(id: string): void
  onNotice(text: string): void
}) {
  /** 写在界面上的键照命令表（改了跟着变） */
  const K = useKeys()
  const { path } = props
  /** 选中小条的表（task-26nz7）：条上、⋯ 里有哪几颗；总开关关着时不弹（键照样能按） */
  const { bar, mine } = useBar()
  const r = R.useReading(path)!
  // 设置 › 软件家族：装了 ParaRead、联动开着时「⋯」里多一项换到 ParaRead 读
  const fam = useFamily()
  const paraRead = !!fam?.installed.pararead && linkOn(fam.list, fam.links, 'pr-menu')
  // 没装 ParaRead：「⋯」最下面顺手提一句（不弹窗；点 × 这台 Mac 上不再提，task-59o3v「用得上的地方顺手提一句」）
  const [tipOff, setTipOff] = useState(() => {
    try {
      return localStorage.getItem(PARAREAD_TIP) === '1'
    } catch {
      return false
    }
  })
  const paraTip = !!fam && !fam.installed.pararead && !tipOff
  const [doc, setDoc] = useState<PdfDoc | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [sizes, setSizes] = useState<Size[] | null>(null)
  const [width, setWidth] = useState(0)
  /** 旧写法记的「适合宽度的几倍」：量好栏宽后换成比例 */
  const legacyRel = useRef<number | null>(null)
  /** 缩放：适合宽度 / 适合整页 / 定死的比例；这份没记过照设置 › 读PDF「新打开的PDF缩放」 */
  const [zoom, setZoom] = useState<PdfZoom>(() => {
    const z = loadZoom(path, appSettings().pdf.zoom)
    legacyRel.current = z.rel ?? null
    return z.zoom
  })
  const [height, setHeight] = useState(0)
  /** 竖着的滚动条占的宽（系统设成「一直显示」时 11 左右，浮着的是 0）：右边留白扣掉它，纸离两边一样远 */
  const [sbW, setSbW] = useState(0)
  const [visible, setVisible] = useState<Set<number>>(new Set([1, 2]))
  const [page, setPage] = useState(1)
  const [pageEdit, setPageEdit] = useState(false)
  const [more, setMore] = useState(false)
  // 「⋯ 更多」：点外面（网页、HTML 里也算）、Esc、窗口失焦收起（公共的 useDismiss；以前只有鼠标移开才收）
  const moreRef = useRef<HTMLDivElement>(null)
  useDismiss(more, [moreRef], () => setMore(false))
  const [drag, setDrag] = useState<Drag | null>(null)
  const [boxed, setBoxed] = useState<Boxed | null>(null)
  /** 框好的工具条开着（框还在、工具条收了：点进了输入框） */
  const [capOpen, setCapOpen] = useState(false)
  /** 工具条上「⋯」开着 */
  const [capMore, setCapMore] = useState(false)
  const capRef = useRef<HTMLDivElement>(null)
  /** 第几块框（每框一块、取消一块加一）：截图截好时已经不是这一块了就丢掉 */
  const boxSeq = useRef(0)
  const [flash, setFlash] = useState<{ page: number; rect?: Rect; seq: number } | null>(null)
  const [hoverThread, setHoverThread] = useState<string | null>(null)
  // 划线（ParaRead 联动）：含义表、这份 PDF 笔记里的线、每页文字层画好了几次（画好了才找字）、找到的位置（右键认是哪一条）
  const kinds = R.useKinds()
  const hls = useMemo(() => highlightsOf(r.note.text, r.note.path).filter((h) => !h.file || h.file === path), [r.note.text, r.note.path, path])
  const [textSeq, setTextSeq] = useState<Record<number, number>>({})
  const onText = useCallback((n: number) => setTextSeq((x) => ({ ...x, [n]: (x[n] ?? 0) + 1 })), [])
  const hlBoxes = useRef<Record<number, Record<string, HlBox>>>({})
  const scroller = useRef<HTMLDivElement>(null)
  // 网址能点（@cn/pdf-view 的 links，ParaRead 同一套）：点了和文档里的网址一样在内置浏览器（右栏网页）开，按着 ⌥ 开成宽标签；按着 ⌘ 是框一块，不算点
  const pdfLinks = usePdfLinkHover({ root: scroller, open: (url, e) => openLinkHit(path, url, url, e.altKey), off: (e) => e.metaKey, tipClass: 'shell-tip long show' })
  /** 窗口里这一点下面的那道线（右键、悬停、点都认这一个）和这一点所在那一块在窗口里的位置；只看找到了位置的那几页 */
  const hlAt = useCallback(
    (x: number, y: number): { h: Highlight; rect: DOMRect } | null => {
      const el = scroller.current
      if (!el) return null
      for (const [n, boxes] of Object.entries(hlBoxes.current)) {
        const pageEl = el.querySelector<HTMLElement>(`.pdfpage[data-page="${n}"]`)
        const pb = pageEl?.getBoundingClientRect()
        if (!pb || !pb.width || x < pb.left || x > pb.right || y < pb.top || y > pb.bottom) continue
        const fx = (x - pb.left) / pb.width
        const fy = (y - pb.top) / pb.height
        for (const h of hls) {
          if (h.page !== Number(n)) continue
          const q = boxes[h.id]?.rects.find((q) => fx >= q[0] && fx <= q[0] + q[2] && fy >= q[1] - 0.004 && fy <= q[1] + q[3] + 0.006)
          if (q) return { h, rect: new DOMRect(pb.left + q[0] * pb.width, pb.top + q[1] * pb.height, q[2] * pb.width, q[3] * pb.height) }
        }
        return null
      }
      return null
    },
    [hls],
  )
  // ParaRead 写的划线笔记（task-8nwdq，用户定「共用悬停卡挪进 @cn/pdf-view」）：停在带笔记的线上 0.3 秒、或者点一道线，出和 ParaRead 同一张卡
  // （@cn/pdf-view 的 note-card.tsx）：整条笔记按右栏回答那一套 Markdown 排，卡里滚、能拷贝；「编辑」卡里换成文本框，「完成」写回配对笔记的「划线笔记」那一段。
  // 看不懂的线是一段问题段，不出这张卡
  const findHl = useCallback(
    (x: number, y: number, why: 'hover' | 'click'): HlHit | null => {
      const got = hlAt(x, y)
      if (!got || got.h.key === CONFUSED || (why === 'hover' && !got.h.note?.trim())) return null
      return { key: got.h.id, rect: got.rect, note: got.h.note ?? '', h: got.h }
    },
    [hlAt],
  )
  const { onShowNote, onNotice } = props
  const noteUi = useMemo((): NoteCardUi<HlHit> => hlCardUi(kinds), [kinds])
  const noteActs = useMemo(
    (): NoteCardActs<HlHit> => ({
      on: () => true,
      copyText: (x) => x.note.trim(),
      save: (x, text) =>
        R.setHlNote(path, x.h.id, text).catch((e: unknown) => {
          onNotice(errText(e))
          throw e
        }),
      show: (x) => onShowNote(x.h.thread ?? `hl:${x.h.id}`),
    }),
    [path, onShowNote, onNotice],
  )
  const noteCard = useNoteCard<HlHit>(findHl, { bounds: () => scroller.current?.getBoundingClientRect() ?? null, ui: noteUi, acts: noteActs })
  /** 按下的地方（松手时没挪开、没选字算点了一下：点在线上出它的卡） */
  const downAt = useRef<{ x: number; y: number } | null>(null)
  const restored = useRef(false)
  // 标签关了：排着的那一问不发、不记笔记（正在答的照常答完）
  useEffect(() => () => R.closed(path), [path])
  // 读了多久（ParaRead 联动「读到哪」合一）：标签在前面、窗口拿着焦点时每 15 秒记一次
  useEffect(() => {
    if (!props.active) return
    const STEP = 15_000
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && document.hasFocus()) R.addReadTime(path, STEP)
    }, STEP)
    return () => clearInterval(t)
  }, [props.active, path])

  // ---------- 打开 ----------
  useEffect(() => {
    let alive = true
    let opened: PdfDoc | null = null
    void R.load(path)
    loadPdf(path).then(
      async ({ doc: d, hash }) => {
        opened = d
        if (!alive) return closePdf(path, d)
        const out: Size[] = []
        for (let i = 1; i <= d.numPages; i++) {
          const p = await d.getPage(i)
          const vp = p.getViewport({ scale: 1 })
          out.push({ w: vp.width, h: vp.height, xf: pageXf(vp.transform, p.view) })
        }
        if (!alive) return
        setDoc(d)
        setSizes(out)
        // 后台读全文（AI 先把整份读一遍）；读的时候已经能问
        void R.readAll(path, hash, d.numPages)
        // 以前问过、笔记里那一段没有框的图的：照记下的框补一张（task-yp8l7）
        fillCrops(path).then(
          (said) => said && props.onNotice(said),
          (e) => props.onNotice(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')),
        )
      },
      (e) => alive && setError(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')),
    )
    return () => {
      alive = false
      if (opened) closePdf(path, opened)
    }
  }, [path])

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => {
      if (el.clientWidth) setWidth(el.clientWidth)
      if (el.clientHeight) setHeight(el.clientHeight)
      setSbW(el.offsetWidth - el.clientWidth - el.clientLeft * 2)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    measure()
    return () => ro.disconnect()
  }, [])

  const maxW = sizes ? Math.max(...sizes.map((s) => s.w)) : 600
  const maxH = sizes ? Math.max(...sizes.map((s) => s.h)) : 800
  // 适合宽度 / 整页：纸离这一栏左右两边各 40（左边写页码；常显的滚动条算在右边那 40 里），上下各留 24
  const view = { w: width + sbW - SIDE * 2, h: height - PAD_TOP * 2 }
  const fitOf = (f: 'width' | 'page') => fitScale(f, view, maxW, { w: maxW, h: maxH })
  const scale = !sizes || !width ? 1 : clampScale(typeof zoom === 'number' ? zoom : fitOf(zoom))
  /** 正在往哪个比例变（连着捏、连着按时，比例还没画出来就接着变） */
  const liveScale = useRef(scale)
  liveScale.current = scale
  // iPad 上写的笔迹（附件/<PDF 名>/笔迹.ink）：每页叠一层画出来，能选、挪、改色、删、撤回，不能写（pdf-ink.tsx）
  const ink = usePdfInk({ path, scale, sizes, scroller, visible, active: props.active })
  useEffect(() => {
    if (legacyRel.current === null || !sizes || !width) return
    setZoom(clampScale(fitOf('width') * legacyRel.current))
    legacyRel.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes, width])

  const pageTop = useCallback(
    (n: number) => {
      if (!sizes) return 0
      let y = PAD_TOP
      for (let i = 0; i < n - 1; i++) y += sizes[i]!.h * scale + GAP
      return y
    },
    [sizes, scale],
  )

  /**
   * 缩放时钉住的一点：窗口里 (x, y) 那里是第 page 页上 (fx, fy) 处（这一页上的比例）；换了比例后滚到这一点还在 (x, y)。
   * 捏合钉在手指下，按键和菜单钉在这一栏正中，栏宽变了（适合宽度跟着变）钉在顶上
   */
  const anchor = useRef<{ page: number; fx: number; fy: number; x: number; y: number } | null>(null)
  function pinAt(x: number, y: number) {
    const slots = scroller.current?.querySelectorAll<HTMLElement>('.pdfslot')
    if (!slots?.length) return
    let i = slots.length - 1
    for (let k = 0; k < slots.length; k++) {
      if (slots[k]!.getBoundingClientRect().bottom + GAP / 2 >= y) {
        i = k
        break
      }
    }
    const r = slots[i]!.getBoundingClientRect()
    anchor.current = { page: i + 1, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height, x, y }
  }
  const pinMiddle = () => {
    const b = scroller.current?.getBoundingClientRect()
    if (b) pinAt(b.left + b.width / 2, b.top + b.height / 2)
  }
  // 比例变了但没人钉过（栏宽变了、第一次量好）：这一刻 DOM 还是旧比例，钉住顶上那一行
  const prevScale = useRef(scale)
  if (prevScale.current !== scale) {
    prevScale.current = scale
    if (!anchor.current && scroller.current && restored.current) {
      const b = scroller.current.getBoundingClientRect()
      pinAt(b.left + b.width / 2, b.top + 1)
    }
  }
  useLayoutEffect(() => {
    const a = anchor.current
    const el = scroller.current
    anchor.current = null
    const slot = a && el?.querySelectorAll<HTMLElement>('.pdfslot')[a.page - 1]
    if (!a || !el || !slot) return
    const r = slot.getBoundingClientRect()
    el.scrollLeft += r.left + a.fx * r.width - a.x
    el.scrollTop += r.top + a.fy * r.height - a.y
  }, [scale])

  /** 换一个缩放（at：钉住的那一点，不给钉在这一栏正中） */
  function zoomTo(z: PdfZoom, at?: { x: number; y: number }) {
    if (at) pinAt(at.x, at.y)
    else pinMiddle()
    if (typeof z === 'number') liveScale.current = clampScale(z)
    setZoom(typeof z === 'number' ? clampScale(z) : z)
  }
  const zoomStep = (dir: 1 | -1) => zoomTo(stepScale(liveScale.current, dir))

  // 捏合（触控板捏合是带 ctrlKey 的滚轮）、按住 ⌘ 滚动：以手指为中心连续缩放
  const lastPinch = useRef(0)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const smart: SmartMem = { from: null, to: null }
    const onWheel = (e: WheelEvent) => {
      // 两指轻点两下（Chromium 先发一下按着 Ctrl、deltaY 为 0、可取消的滚轮，task-7wj77）：以指针为中心放大一倍，再点两下回到原来
      if (e.ctrlKey && e.deltaY === 0 && e.deltaX === 0) {
        if (!e.cancelable) return
        e.preventDefault()
        const at = { x: e.clientX, y: e.clientY }
        // 指着字：照 macOS 预览的智能缩放，放大到指着的那一栏 / 那一段占满这一格的宽（四周各留 5%）、横着居中；
        // 指着空白处或扫描的页（没有字层）：以指针为中心放大一倍。还停在放大到的比例时再点两下回到原来
        const col = pdfColumnAt(at.x, at.y)
        void smartZoomOn().then((on) => {
          if (!on) return
          const cur = liveScale.current
          let up = Math.min(SCALE_MAX, cur * 2)
          if (col) up = Math.min(SCALE_MAX, Math.max(cur * 1.05, (cur * el.clientWidth) / (col.w * 1.1)))
          const next = smartToggle(smart, cur, up)
          if (!col || next < cur) return zoomTo(next, at)
          zoomTo(next, { x: col.cx, y: at.y })
          // 放大以后这一栏横着居中（以它的中心为锚放大，中心不动；再挪到这一格正中）
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const r = el.getBoundingClientRect()
            el.scrollLeft += col.cx - (r.left + el.clientWidth / 2)
          }))
        })
        return
      }
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      lastPinch.current = Date.now()
      zoomTo(wheelScale(liveScale.current, e.deltaY), { x: e.clientX, y: e.clientY })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 回到上次看到的那页（只在打开时一次）；不是第 1 页就在底栏正中说一声（和别的提示一样，不压在页面上）
  useLayoutEffect(() => {
    if (restored.current || !sizes || !width || !r.loaded || !scroller.current) return
    restored.current = true
    const p = Math.min(Math.max(1, r.state.page), sizes.length)
    if (p > 1) {
      scroller.current.scrollTop = pageTop(p) - 8
      props.onNotice(`回到上次看到的第${p}页`)
    }
    onScroll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes, width, r.loaded])

  function onScroll() {
    // 卡贴着线放（窗口里的位置）：一滚就收起（卡里改着的字照样写回）
    noteCard.close()
    const el = scroller.current
    if (!el || !sizes) return
    const st = el.scrollTop
    const bottom = st + el.clientHeight
    // 现在是第几页：露出来最多的那一页，一样多取上面那页（窗口窄、一屏装下好几页时还是第 1 页，不自己跳到第 2 页）
    let y = PAD_TOP
    let n = 1
    let best = -1
    const vis = new Set<number>()
    for (let i = 0; i < sizes.length; i++) {
      const h = sizes[i]!.h * scale
      const shown = Math.min(y + h, bottom) - Math.max(y, st)
      if (shown > best + 1) {
        best = shown
        n = i + 1
      }
      if (y + h > st - el.clientHeight && y < st + el.clientHeight * 2) vis.add(i + 1)
      y += h + GAP
    }
    setVisible((old) => (same(old, vis) ? old : vis))
    setPage(n)
    if (restored.current) R.setPage(path, n)
  }
  useEffect(() => {
    if (sizes && width) onScroll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes, width, scale])

  useEffect(() => saveZoom(path, zoom), [path, zoom])

  // ---------- 从笔记跳回来：翻到那页，框的上沿停在视口上方约 80，框闪两下 ----------
  // AI 回答里带着引的那句（text）的页码链接（页码链接跳到段）：在那一页的文字里找是哪一段（这页没有再看后一页、前一页，AI 偶尔差一页），
  // 那段的上沿停在视口上方三分之一处、那段闪两下；找不到照旧翻到那页、整页闪。still：只闪不翻（悬停指着这份的链接，task-rl73y）
  useEffect(() => {
    const j = r.jump
    if (!j || !sizes || !scroller.current) return
    let alive = true
    let t: ReturnType<typeof setTimeout> | undefined
    const go = (p: number, rect: Rect | undefined, third: boolean) => {
      const sc = scroller.current
      if (!alive || !sc) return
      const y = pageTop(p) + (rect ? rect[1] * sizes[p - 1]!.h * scale : 0) - (third ? sc.clientHeight / 3 : 80)
      if (!j.still) sc.scrollTo({ top: Math.max(0, y), behavior: 'smooth' })
      setFlash({ page: p, ...(rect ? { rect } : {}), seq: j.seq })
      t = setTimeout(() => setFlash((f) => (f?.seq === j.seq ? null : f)), 1900)
    }
    const p = Math.min(Math.max(1, j.page), sizes.length)
    if (!j.text || j.rect || !doc) go(p, j.rect, false)
    else
      void (async () => {
        for (const n of [p, p + 1, p - 1].filter((n) => n >= 1 && n <= sizes.length)) {
          const rect = quoteRect(await pageText(doc, n), j.text!, n)
          if (rect) return go(n, rect, true)
        }
        go(p, undefined, false)
      })()
    return () => {
      alive = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.jump?.seq, sizes])

  // 发出去了（右栏回车、工具条按钮）：实线框和工具条马上收起来
  useEffect(() => {
    if (!r.pending) {
      setBoxed(null)
      setCapOpen(false)
    }
  }, [r.pending])
  useEffect(() => {
    if (!capOpen) setCapMore(false)
  }, [capOpen])
  // 工具条点外面就收（CN-97）：点进 AI 输入框（和它弹出来的菜单）只收工具条，框和图留着；点 PDF 空白处、标签条、右栏空白处连框一起取消；
  // esc：焦点在输入框里、输入框里是自己打的字时只收工具条，别的连框和图一起取消；窗口失焦（切到别的软件、点进右栏网页）什么都不动，回来还在
  useDismiss(capOpen, [capRef], (why, target, event) => {
    // 点进右栏网页（公共关闭报来的那一下没有 target）和窗口失焦一样：什么都不动
    if (why === 'blur' || (why === 'outside' && target === null)) return
    const el = target instanceof Element ? target : null
    if (why === 'outside' && el?.closest('[data-composer], [data-composer-pop]')) return setCapOpen(false)
    // 右键（在选着的字上要右键菜单「拷贝」「讲解一下」）：只收工具条，框和选着的字留着
    if (why === 'outside' && event instanceof PointerEvent && event.button !== 0) return setCapOpen(false)
    if (why === 'esc') {
      const t = document.activeElement
      if (t instanceof HTMLTextAreaElement && t.closest('[data-composer]') && t.dataset.own === '1') return setCapOpen(false)
    }
    cancelBox()
  })

  // ---------- 框一块 ----------
  const pageAt = (target: EventTarget | null) => (target as Element | null)?.closest('.pdfpage') as HTMLElement | null

  function onPointerDown(e: React.PointerEvent) {
    noteCard.press(e)
    downAt.current = null
    if (e.button !== 0) return
    // 点在 iPad 写的笔迹上：选中它（拖是挪），不选字、不框
    if (ink.down(e)) return
    if (!e.metaKey) downAt.current = { x: e.clientX, y: e.clientY }
    const pageEl = pageAt(e.target)
    if (!pageEl) return
    // 在能选的字上拖 = 选字；按住 ⌘ 在哪都框
    const onText = (e.target as Element).closest('.textLayer span') && !(e.target as Element).closest('.endOfContent')
    // 在字上拖是选字；点在网址上（字缝里也算）交给 pdfLinks 开，不起框
    if ((onText || pdfLinks.at(e.clientX, e.clientY)) && !e.metaKey) return
    e.preventDefault()
    window.getSelection()?.removeAllRanges()
    const b = pageEl.getBoundingClientRect()
    const x = e.clientX - b.left
    const y = e.clientY - b.top
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    let d = { page: Number(pageEl.dataset.page), x0: x, y0: y, x1: x, y1: y }
    setDrag(d)
    // 松手没送到页面（窗口外松手、失焦）：当没框，不截图、不问 AI（trackDrag，task-0nz63）
    trackDrag<PointerEvent>(e, {
      move: (ev) => {
        const el = scroller.current?.querySelector<HTMLElement>(`.pdfpage[data-page="${d.page}"]`)
        if (!el) return
        const r = el.getBoundingClientRect()
        d = { ...d, x1: clamp(ev.clientX - r.left, 0, r.width), y1: clamp(ev.clientY - r.top, 0, r.height) }
        setDrag(d)
      },
      end: (how) => (how === 'up' ? void finishBox(d) : setDrag(null)),
    })
  }

  async function finishBox(d: { page: number; x0: number; y0: number; x1: number; y1: number }) {
    setDrag(null)
    const s = sizes![d.page - 1]!
    const pw = s.w * scale
    const ph = s.h * scale
    const w = Math.abs(d.x1 - d.x0)
    const h = Math.abs(d.y1 - d.y0)
    if (w < MIN_BOX || h < MIN_BOX) {
      // 点一下空白处：选字的工具条收起来（框好的那块要按 esc 或 × 取消）
      if (boxed?.quote) setBoxed(null)
      // 点在线上（线盖到字外面的那一点）：出它的笔记卡
      clickHl()
      return
    }
    const rect: Rect = [Math.min(d.x0, d.x1) / pw, Math.min(d.y0, d.y1) / ph, w / pw, h / ph]
    setBoxed({ page: d.page, rect })
    setCapOpen(true)
    props.onAsk()
    const sentAt = R.get(path).sent
    const mine = ++boxSeq.current
    try {
      const c = await R.cropOf(path, d.page, rect)
      // 截好之前已经取消了这块（点了空白处、esc、×）或者又框了一块：晚到的截图丢掉，不再放回去
      if (mine !== boxSeq.current) return URL.revokeObjectURL(c.url)
      R.stage(path, { page: d.page, rect, url: c.url, png: c.png, w: c.cssW }, sentAt)
    } catch (e) {
      setBoxed(null)
      setCapOpen(false)
      props.onNotice(String((e as Error).message ?? e))
    }
  }

  /** PDF 里选着的那段字（页码、在页上的位置、去掉多余空白的字）；没选、选在别处是 null */
  function selectionBox(): Boxed | null {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null
    const range = sel.getRangeAt(0)
    const pageEl = pageAt(range.startContainer.parentElement)
    if (!pageEl || !scroller.current?.contains(pageEl)) return null
    const quote = sel.toString().replace(/\s+/g, ' ').trim()
    if (quote.length < 2) return null
    const pb = pageEl.getBoundingClientRect()
    const rb = range.getBoundingClientRect()
    return { page: Number(pageEl.dataset.page), rect: [(rb.left - pb.left) / pb.width, (rb.top - pb.top) / pb.height, rb.width / pb.width, rb.height / pb.height], quote }
  }

  /** 松手：按下后没挪开、没选着字、不是点在网址上，算点了一下；点在一道线上出它的笔记卡、钉住 */
  function clickHl(e?: { clientX: number; clientY: number }) {
    const d = downAt.current
    downAt.current = null
    if (!d || (e && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4)) return
    const sel = window.getSelection()
    if ((sel && !sel.isCollapsed) || pdfLinks.at(d.x, d.y)) return
    noteCard.openAt(d.x, d.y)
  }

  /** 选中一段字：工具条出在选区上方，问的时候截图换成引文 */
  function onSelectionEnd() {
    const b = selectionBox()
    if (!b) return
    setBoxed(b)
    setCapOpen(true)
  }

  /** 右键（DESIGN.v3 9.2）：选了字是拷贝、问 AI（就是引用：这段进输入框、光标进去）、讲解一下、翻译（译文小卡）；页面上是问这一页、跳到笔记、在访达中显示 */
  function onContext(e: React.MouseEvent) {
    const pageEl = pageAt(e.target)
    if (!pageEl) return
    const n = Number(pageEl.dataset.page)
    const sel = selectionBox()
    const threads = marked.filter((t) => t.page === n)
    // 点在一条线上：换含义、删掉、跳到笔记（ParaRead 联动）
    const hit = hlAt(e.clientX, e.clientY)?.h
    const hlItems = hit
      ? [
          '-' as const,
          ...(hit.key === CONFUSED
            ? []
            : kinds
                .filter((k) => k.key !== CONFUSED)
                .map((k) => ({ label: tNow('换成「{name}」', { name: k.name }), checked: k.key === hit.key, run: () => void R.setHighlight(path, hit.id, k.key).catch((x: unknown) => props.onNotice(errText(x))) }))),
          { label: tNow('删除划线'), run: () => void R.removeHl(path, hit.id).catch((x: unknown) => props.onNotice(errText(x))) },
          { label: tNow('在笔记中查看'), run: () => props.onShowNote(hit.thread ?? `hl:${hit.id}`) },
        ]
      : []
    void menuAt(e, [
      ...hlItems,
      sel && { edit: 'copy' },
      // AI 那几项（带引擎标志）自成一组
      '-',
      sel && { label: '问 AI', ai: 'chat', run: () => void capQuote(sel) },
      sel && { label: '讲解', ai: 'chat', run: () => capAsk('给我讲解一下', sel) },
      // 翻译（task-7g4l8）：译文小卡出在选区下面，不进右栏 AI 对话（同工具栏上的「翻译」）
      sel && trScopeOn('pdf') && { label: '翻译', ai: 'translate', run: () => capTranslate(sel) },
      '-',
      { label: `问这一页（第 ${n} 页）`, accel: accelFor('ask-page'), ai: 'chat', enabled: !!doc && r.running === null, run: () => askPage(n) },
      '-',
      threads.length > 0 && { label: '跳到笔记', run: () => props.onShowNote(threads[threads.length - 1]!.id) },
      '-',
      { label: '在访达中显示', run: () => window.cnReading.reveal(path) },
    ])
  }

  /** 选中一段字点一种颜色（键 1 到 9 也行）：划一条线写进配对笔记；看不懂的写成问题段，右栏笔记翻到那一段 */
  async function hlPick(key: string, b = boxed) {
    if (!b?.quote) return
    const kind = kinds.find((k) => k.key === key)
    if (!kind) return
    cancelBox()
    try {
      const got = await R.addHighlight(path, { page: b.page, rect: b.rect, text: b.quote, key })
      if (got.thread) props.onShowNote(got.thread)
      else props.onNotice(tNow('已划线为「{name}」并记入笔记', { name: kind.name }))
    } catch (e) {
      props.onNotice(errText(e))
    }
  }

  function cancelBox() {
    boxSeq.current++
    setBoxed(null)
    setCapOpen(false)
    R.unstage(path)
    window.getSelection()?.removeAllRanges()
  }

  /**
   * 引用（⌘↵，⇧⌘L 也行；task-6cxtc 把「改问法」「引用这块」合成这一颗）：框的图成为 AI 输入框顶上那一排的一块材料（来源「第28页 · 我框的」），
   * 选着的一段字成为一块引用（「第28页」）；框和工具条收起、光标进输入框，可以接着框、选下一块攒成 ①②
   */
  async function capQuote(b = boxed) {
    if (!b) return
    props.onAsk()
    if (b.quote) {
      cancelBox()
      R.addMaterial(path, { kind: 'quote', text: b.quote, src: `第 ${b.page} 页` })
      return
    }
    // 截图还在截的话等它好（最多 5 秒）
    for (let i = 0; i < 125 && !R.get(path).pending?.png; i++) await new Promise((res) => setTimeout(res, 40))
    const png = R.get(path).pending?.png
    cancelBox()
    if (!png) return props.onNotice('这块还没截好，再框一次')
    try {
      const mat: Material = { kind: 'image', name: await window.cn.aiPaste(png, 'image/png'), src: `第 ${b.page} 页 · 框选截图`, page: b.page }
      R.addMaterial(path, mat)
    } catch (e) {
      props.onNotice(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }

  /** 「⋯ › 拷贝这段 / 拷贝这块」：选的字、框的那块截图写进剪贴板 */
  async function capCopy(b = boxed) {
    setCapMore(false)
    if (!b) return
    try {
      if (b.quote) await copy(b.quote)
      else {
        const png = R.get(path).pending?.png
        if (!png) return props.onNotice('这块还没截好，再框一次')
        await window.cnMenu.copyImage(png)
      }
      props.onNotice(b.quote ? '已拷贝这段' : '已拷贝这块图')
    } catch (e) {
      props.onNotice(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }

  /** 已经点过「讲解一下」（译文小卡上的「问 AI」）的那一块：手快连点两下，第二下不再发（CN-28） */
  const asking = useRef<Boxed | null>(null)
  /** 工具条上的「讲解一下」、译文小卡上的「问 AI」：这一块带着 text 直接发（AI 还在答就排在后面） */
  async function capAsk(text: string, b = boxed) {
    if (!b) return
    if (asking.current === b) return
    asking.current = b
    props.onAsk()
    if (b.quote) R.stage(path, { page: b.page, rect: b.rect, quote: b.quote, direct: true })
    window.getSelection()?.removeAllRanges()
    // 截图还在截的话等它好；5 秒还没好就不带图问这一块（框的位置还在），晚到的截图丢掉
    for (let i = 0; i < 125 && !b.quote && !R.get(path).pending?.png; i++) await new Promise((res) => setTimeout(res, 40))
    if (!R.get(path).pending) R.stage(path, { page: b.page, rect: b.rect, direct: true })
    await R.send(path, text)
  }

  /** 框的那块里文字层上的字（框里看得到的那几截，按先后）；扫描的、图里的取不到是空的 */
  function boxText(b: Boxed): string {
    const pageEl = scroller.current?.querySelector<HTMLElement>(`.pdfpage[data-page="${b.page}"]`)
    const layer = pageEl?.querySelector('.textLayer')
    if (!pageEl || !layer) return ''
    const pb = pageEl.getBoundingClientRect()
    const [x, y, w, h] = b.rect
    // 中心在框里的字（和 ParaRead 同一套，@cn/pdf-view textInBox）
    return textInBox(layer, { left: pb.left + x * pb.width, top: pb.top + y * pb.height, right: pb.left + (x + w) * pb.width, bottom: pb.top + (y + h) * pb.height })
  }

  /**
   * 翻译（task-7g4l8，偏好「划词翻译别进AI对话」）：工具栏收起，选区（框）正下方弹译文小卡，用翻译设置里那一家翻，
   * 不进右栏 AI 对话、不进对话的上下文、不记笔记。框的是图：翻框里文字层上的字，取不到字直接说。
   * 卡上「问 AI」才把这一块（选的字或框的图）带着译文问一轮；关了卡（没问）框的那块一起取消，选的字留着
   */
  function capTranslate(b = boxed) {
    if (!b) return
    setCapOpen(false)
    setCapMore(false)
    const text = b.quote ?? boxText(b)
    const live = b.quote ? window.getSelection() : null
    const range = live && !live.isCollapsed && live.rangeCount ? live.getRangeAt(0).cloneRange() : null
    const anchor = () => {
      const r = range?.getBoundingClientRect()
      if (r && (r.width || r.height)) return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
      const pageEl = scroller.current?.querySelector<HTMLElement>(`.pdfpage[data-page="${b.page}"]`)
      if (!pageEl) return null
      const pb = pageEl.getBoundingClientRect()
      const top = pb.top + b.rect[1] * pb.height
      return { left: pb.left + b.rect[0] * pb.width, top, right: pb.left + (b.rect[0] + b.rect[2]) * pb.width, bottom: top + b.rect[3] * pb.height }
    }
    openTrCard({
      text,
      anchor,
      ...(scroller.current ? { bounds: () => clientArea(scroller.current!) } : {}),
      ...(text ? {} : { error: tNow('框选区域内没有可选的文字') }),
      ask: (tr) => void capAsk(trAskText(tr), b),
      onClose: (asked) => {
        if (!asked && !b.quote) cancelBox()
      },
    })
  }

  /**
   * 选中小条上自己加的那颗（task-26nz7）：选的字（框的是那块截图）照它的提示词问；写进笔记的答完记进这份的笔记，只在 AI 栏答的不记
   */
  async function capCmd(id: string, b = boxed) {
    const c = cmdById(id)
    if (!b || !c) return
    if (asking.current === b) return
    asking.current = b
    props.onAsk()
    const extra = { cmd: c.name, ...(cmdOut(c) === 'answer' ? { noNote: true as const } : {}) }
    if (b.quote) R.stage(path, { page: b.page, rect: b.rect, quote: b.quote, direct: true, ...extra })
    window.getSelection()?.removeAllRanges()
    for (let i = 0; i < 125 && !b.quote && !R.get(path).pending?.png; i++) await new Promise((res) => setTimeout(res, 40))
    const p = R.get(path).pending
    if (!p) R.stage(path, { page: b.page, rect: b.rect, direct: true, ...extra })
    else if (!b.quote) R.stage(path, { ...p, ...extra })
    const title = (path.split('/').pop() ?? path).replace(/\.pdf$/i, '')
    await R.send(path, cmdText(c, { text: b.quote ?? tNow('框下来的那张图'), title: `${title} · ${tNow('第 {n} 页', { n: b.page })}` }))
  }

  /** 问这一页：整页当一个框，直接发出；text：输入框里自己打的那句（不给是「给我讲解一下这一页」），mats：输入框里带的材料 */
  const pageAsking = useRef(false)
  async function askPage(n = page, text = '给我讲解一下这一页', mats: Material[] = [], mentions: Mention[] = []) {
    if (!doc || R.get(path).running !== null || pageAsking.current) return
    pageAsking.current = true
    props.onAsk()
    try {
      const c = await R.cropOf(path, n)
      R.stage(path, { page: n, url: c.url, png: c.png, w: c.cssW, direct: true })
      await R.send(path, text, [], { ...(mats.length ? { mats } : {}), ...(mentions.length ? { mentions } : {}) })
    } catch (e) {
      props.onNotice(String((e as Error).message ?? e))
    } finally {
      pageAsking.current = false
    }
  }

  // ⌘↵：框着、选着一块是引用（task-6cxtc），没框问这一页（在 AI 输入框里也一样，那边先接）；⇧⌘L 也是引用；
  // ↵：选着字、工具条开着、焦点不在输入框里时是讲解一下（框的那块回车由输入框发预填的那句）；esc 取消框
  useEffect(() => {
    if (!props.active) return
    const onKey = (e: KeyboardEvent) => {
      // 键照命令表（问这一页、引用、放大缩小，设置 › 快捷键里能改）；编辑器（边读边记的笔记）先接了的不管
      if (e.defaultPrevented) return
      const typing = (e.target as Element | null)?.closest?.('textarea, input, .cm-editor')
      // 选中小条上自己加的那颗的键（框着、选着时）
      const own = boxed && !typing && !e.isComposing ? ownKeyHit(comboOf(e), 'pdf', bar, mine) : null
      const digit = /^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.isComposing ? Number(e.key) : 0
      if (own) {
        e.preventDefault()
        void capCmd(own)
      } else if (digit && boxed?.quote && capOpen && !typing && kinds[digit - 1]) {
        // 选着一段字：键 1 到 4 划线（黄绿蓝红，和 ParaRead 一样）
        e.preventDefault()
        void hlPick(kinds[digit - 1]!.key)
      } else if (isKey(e, 'ask-page')) {
        e.preventDefault()
        if (boxed) void capQuote()
        else void askPage()
      } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.isComposing && boxed && capOpen && !typing) {
        e.preventDefault()
        void capAsk('给我讲解一下')
      } else if (isKey(e, 'quote') && boxed) {
        e.preventDefault()
        void capQuote()
      } else if (e.key === 'Escape' && boxed && !(e.target as Element)?.closest?.('textarea')) cancelBox()
      else if (isKey(e, 'zoom-in')) (e.preventDefault(), zoomStep(1))
      else if (isKey(e, 'zoom-out')) (e.preventDefault(), zoomStep(-1))
      else if (isKey(e, 'zoom-reset')) (e.preventDefault(), zoomTo('width'))
      else if (isKey(e, 'zoom-fit')) (e.preventDefault(), zoomTo('page'))
    }
    // 输入框里打了自己的问题再按 ⌘↵：带上这一页问这句（ReadingAi 发来，带着输入框里的材料）
    const onAskPage = (e: Event) => {
      const d = (e as CustomEvent<{ src: string; text: string; mats?: Material[]; mentions?: Mention[] }>).detail
      if (d.src === path) void askPage(page, d.text, d.mats ?? [], d.mentions ?? [])
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener(R.ASK_PAGE, onAskPage)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(R.ASK_PAGE, onAskPage)
    }
  })

  function goPage(n: number) {
    if (!sizes || !scroller.current) return
    scroller.current.scrollTop = pageTop(Math.min(Math.max(1, Math.round(n)), sizes.length)) - 8
  }

  /**
   * 页边「这里问过」照配对笔记画（ParaRead 联动「两边看到的完全一样」）：这台 Mac 上问过的照旧，笔记里有、这里没记录的那几段
   * （ParaRead 问的、别的电脑上问的、划成看不懂的）也画上，页码和框照笔记那一段的链接
   */
  const marked: ReadingThread[] = useMemo(() => {
    const own = new Set(r.state.threads.map((t) => t.id))
    const fromNote = r.note.sections.filter((s) => !own.has(s.id) && s.page > 0 && !s.web && (!s.file || s.file === path)).map((s): ReadingThread => ({ id: s.id, page: s.page, ...(s.rect ? { rect: s.rect } : {}), createdAt: 0 }))
    return fromNote.length ? [...r.state.threads, ...fromNote] : r.state.threads
  }, [r.state.threads, r.note.sections, path])
  const rounds = (id: string) => r.state.msgs.filter((m) => m.thread === id && m.role === 'user').length || (r.note.sections.find((x) => x.id === id)?.rounds ?? 0)

  // ---------- 纸里右边问过的小框（PdfMarks）：点一处右栏切到笔记那一节，框闪一下 ----------
  const current = r.focus?.id ?? null
  const fresh = r.state.threads.length ? r.state.threads.reduce((a, b) => (a.createdAt > b.createdAt ? a : b)) : null
  const flashSeq = useRef(0)
  function goThread(t: ReadingThread) {
    const seq = --flashSeq.current
    setFlash({ page: t.page, ...(t.rect ? { rect: t.rect } : {}), seq })
    setTimeout(() => setFlash((f) => (f?.seq === seq ? null : f)), 1900)
    props.onShowNote(t.id)
  }

  // 工具条：选区（框）上方 6，上面放不下放下面 6；左右先限在这一栏看得见的那块里，整条放不下先藏名字、再藏键帽，
  // 还放不下就浮出这一栏、收在窗口里（9 颗都留着，用户定的；position: fixed，不撑宽滚动区，cap-place.ts）
  const capAt = useCapPlace(
    capRef,
    () => {
      const slot = capRef.current?.parentElement
      if (!boxed || !slot || !scroller.current) return null
      // 选着的字还在（缩放不重建文字层）：量选区本身，字的高度不完全按比例变，照记下的比例算会差几个像素
      const live = boxed.quote ? selectionBox() : null
      const b = live?.page === boxed.page ? live : boxed
      const r = slot.getBoundingClientRect()
      const top = r.top + b.rect[1] * r.height
      return { sel: { left: r.left + b.rect[0] * r.width, top, right: r.left + (b.rect[0] + b.rect[2]) * r.width, bottom: top + b.rect[3] * r.height }, view: clientArea(scroller.current) }
    },
    [capOpen, boxed, width, scale, sizes],
    scroller,
  )

  /** 「100% ▾」：放大、缩小、适合宽度 / 整页、几档常用比例；勾的是现在这一个 */
  function zoomMenu() {
    const at = Math.round(scale * 100)
    void showMenu([
      { label: '放大', accel: accelFor('zoom-in'), enabled: scale < 5, run: () => zoomStep(1) },
      { label: '缩小', accel: accelFor('zoom-out'), enabled: scale > 0.25, run: () => zoomStep(-1) },
      '-',
      { label: '适合宽度', accel: accelFor('zoom-reset'), checked: zoom === 'width', run: () => zoomTo('width') },
      { label: '适合整页', accel: accelFor('zoom-fit'), checked: zoom === 'page', run: () => zoomTo('page') },
      '-',
      ...PRESETS.map((s) => ({ label: `${Math.round(s * 100)}%`, checked: typeof zoom === 'number' && Math.round(s * 100) === at, run: () => zoomTo(s) })),
      '-',
      { label: '触控板捏合、按住 ⌘ 滚动也能缩放', enabled: false, run: () => undefined },
    ])
  }

  return (
    <section className="pane pdfpane" hidden={!props.active} data-path={path}>
      {ink.node}
      <TabActs active={props.active}>
        {sizes && (
          <div className="pager num" data-testid="pdf-pager">
            {pageEdit ? (
              <input
                autoFocus
                aria-label="跳到第几页"
                defaultValue={page}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={() => setPageEdit(false)}
                onKeyDown={(e) => {
                  if (composing(e)) return
                  if (e.key === 'Enter') {
                    goPage(Number(e.currentTarget.value))
                    setPageEdit(false)
                  } else if (e.key === 'Escape') setPageEdit(false)
                }}
              />
            ) : (
              <button data-tip="点一下输入页码" data-side="below" onClick={() => setPageEdit(true)}>
                {page} / {sizes.length}
              </button>
            )}
          </div>
        )}
        {sizes && (
          // 比例本身就是按钮（同白板右上角的「80% ▾」），点开是缩放菜单
          <button
            type="button"
            className="pzoom num"
            data-testid="pdf-zoom"
            aria-label="缩放"
            data-tip="缩放"
            data-key={[K('zoom-in'), K('zoom-out'), K('zoom-reset')].filter(Boolean).join(' ') || undefined}
            data-side="below"
            onClick={zoomMenu}
          >
            <span>{Math.round(scale * 100)}%</span>
            <Codicon name="chevron-down" size={12} />
          </button>
        )}
        <ActBtn icon="comment-discussion" ai="chat" label="问这一页" keys={K('ask-page') ?? undefined} disabled={!doc || r.running !== null} onClick={() => void askPage()} />
        <div className="pdfmore" ref={moreRef}>
          <ActBtn icon="ellipsis" label="更多" aria-expanded={more} onClick={() => setMore((v) => !v)} />
          {more && (
            <div className="menu" role="menu" aria-label="更多" onMouseLeave={() => setMore(false)}>
              <button role="menuitem" onClick={() => (void window.cnReading.reveal(path), setMore(false))}>
                <Codicon name="folder-opened" size={14} />
                在访达中显示
              </button>
              {/* 设置 › 软件家族：装了 ParaRead、「PDF的『⋯』里放『在ParaRead里读（双语）』」开着时 */}
              {paraRead && (
                <button role="menuitem" onClick={() => (setMore(false), void window.cnFamily.readInParaRead(path).catch((e: unknown) => props.onNotice(String((e as Error).message ?? e))))}>
                  <Codicon name="link-external" size={14} />
                  {tNow('在 ParaRead 中阅读（双语）')}
                </button>
              )}
              <div className="sep" />
              {/* 从用的地方跳到设置（方向 A 的 A3）：最下面一项写清现在的值 */}
              <button role="menuitem" className="go" onClick={() => (setMore(false), openSettingsAt('pdfZoom'))}>
                <Codicon name="settings-gear" size={14} />
                {`新打开的 PDF 默认使用「${pdfZoomName(appSettings().pdf.zoom)}」`}
                <Codicon name="chevron-right" size={12} className="go-r" />
              </button>
              {paraTip && (
                <div className="fam-tip" data-testid="pararead-tip">
                  <button role="menuitem" onClick={() => (setMore(false), openSettingsAt('fam-pararead'))}>
                    {tNow('想原文下面跟着译文读：ParaRead')}
                    <Codicon name="chevron-right" size={12} />
                  </button>
                  <button
                    className="iconbtn"
                    aria-label={tNow('不再提 ParaRead')}
                    data-tip={tNow('不再提')}
                    onClick={() => {
                      try {
                        localStorage.setItem(PARAREAD_TIP, '1')
                      } catch {
                        // 存不下就只这一回不提
                      }
                      setTipOff(true)
                    }}
                  >
                    <Codicon name="close" size={12} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </TabActs>
      {/* 费曼学习讲着、材料是这一份：盖住，按住看一眼 */}
      <PdfCover path={path} />
      <div className="pdfbody" ref={bodyRef}>
        {error && <div className="pdferr">无法打开此 PDF：{error}</div>}
        {/* 在这份 PDF 里找（⇧⌘F）：读各页的字找，跳到那一页、文字层上铺淡底 */}
        {pdfLinks.tip}
        {noteCard.node}
        <PdfFind doc={doc} host={() => bodyRef.current} scroller={() => scroller.current} goPage={goPage} on={props.active} owner={path} />
        {/* PDF 的页面出错只这一格换成出错卡（task-pyb39），工具条、右栏照常 */}
        <PanelGuard area="pdf" label="PDF">
        <div
          className={'pdfv' + (drag ? ' drawing' : '')}
          ref={scroller}
          style={{ ['--pad-r' as string]: `${Math.max(0, SIDE - sbW)}px` }}
          tabIndex={0}
          onScroll={onScroll}
          onPointerDown={onPointerDown}
          onContextMenu={onContext}
          // 框一块的松手由 trackDrag 收（按下时开始跟）；没在框时松手是选字选完了
          onPointerUp={(e) => {
            if (drag) return
            onSelectionEnd()
            clickHl(e)
          }}
          // 停在带笔记的线上出笔记卡；停在网址上是网址的提示（一次只出一个）
          onMouseMove={(e) => (pdfLinks.at(e.clientX, e.clientY) ? noteCard.onLeave() : noteCard.onMove(e))}
          onMouseLeave={noteCard.onLeave}
          data-testid="pdf-view"
        >
          {sizes?.map((s, i) => {
            const n = i + 1
            const threads = marked.filter((t) => t.page === n)
            return (
              <div key={n} className="pdfrow" style={{ marginTop: n === 1 ? PAD_TOP : 0 }}>
              <div className="pdfslot" style={{ width: s.w * scale, height: s.h * scale }}>
                <span className="pno num">{n}</span>
                <PageView doc={doc!} n={n} w={s.w * scale} h={s.h * scale} scale={scale} render={!!doc && visible.has(n)} lastPinch={lastPinch} onText={onText} ready={textSeq[n] ?? 0} />
                <div className="pdfover">
                  {ink.layer(n)}
                  {drag?.page === n && <div className="fr drawing" style={px(drag)} />}
                  {boxed?.page === n && !boxed.quote && <div className="fr pending" style={pct(boxed.rect)} data-testid="pdf-box" />}
                  {threads.map((t) =>
                    t.rect ? <div key={t.id} className={'fr asked' + (hoverThread === t.id ? ' show' : '')} style={pct(t.rect)} /> : null,
                  )}
                  {flash?.page === n && <div key={flash.seq} className={'fr flash' + (flash.rect ? '' : ' whole')} style={flash.rect ? pct(flash.rect) : undefined} data-testid="pdf-flash" />}
                  {hls.some((h) => h.page === n) && (
                    <PageHighlights
                      page={n}
                      hls={hls.filter((h) => h.page === n)}
                      kinds={kinds}
                      textSeq={textSeq[n] ?? 0}
                      pageEl={() => scroller.current?.querySelector<HTMLElement>(`.pdfpage[data-page="${n}"]`) ?? null}
                      onBoxes={(p, b) => (hlBoxes.current[p] = b)}
                    />
                  )}
                </div>
                {threads.length > 0 && (
                  <PdfMarks
                    page={n}
                    width={s.w * scale}
                    height={s.h * scale}
                    threads={threads}
                    textSeq={textSeq[n] ?? 0}
                    pageEl={() => scroller.current?.querySelector<HTMLElement>(`.pdfpage[data-page="${n}"]`) ?? null}
                    rounds={rounds}
                    title={(id) => r.note.sections.find((x) => x.id === id)?.title ?? tNow('记录中')}
                    current={current}
                    fresh={fresh && Date.now() - fresh.createdAt < 1500 ? fresh.id : null}
                    hover={hoverThread}
                    setHover={setHoverThread}
                    onGo={goThread}
                  />
                )}
                {capOpen && bar.enabled && boxed?.page === n && !r.queued.length && (
                  <div
                    ref={capRef}
                    className={'cap capbar fixed' + (capAt?.nohl ? ' nohl' : '') + (capAt?.nokbd ? ' nokbd' : '') + (capAt?.out ? ' out' : '')}
                    style={capStyle(capAt)}
                    role="toolbar"
                    aria-label="框好的这块"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <CapButtons
                      own={boxed.quote ? <HlPick kinds={kinds} onPick={(k) => void hlPick(k)} /> : undefined}
                      place="pdf"
                      quote={!!boxed.quote}
                      more={capMore}
                      setMore={setCapMore}
                      onCancel={cancelBox}
                      escKey={K('escape')}
                      acts={{
                        explain: () => void capAsk('给我讲解一下'),
                        translate: () => capTranslate(),
                        quote: () => void capQuote(),
                        copy: () => void capCopy(),
                        cmd: (id) => void capCmd(id),
                        trSettings: () => openTranslateSettings(),
                        add: () => openBarSettings({ view: 'edit', sample: { text: boxed.quote ?? tNow('框下来的那张图'), title: (path.split('/').pop() ?? path).replace(/\.pdf$/i, '') } }),
                        settings: () => openBarSettings({ view: 'list' }),
                      }}
                    />
                  </div>
                )}
              </div>
              </div>
            )
          })}
        </div>
      </PanelGuard>
      </div>
    </section>
  )
}

const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** 选中一段字时小条上这一处特有的几颗颜色（排在讲解一下、翻译、引用后面）：点 + 名字（选色时就看得到名字，键 1 到 9 照这个顺序）；这一栏窄得放不下时名字藏起来只留点 */
function HlPick(p: { kinds: HlKind[]; onPick(key: string): void }) {
  return (
    <>
      {p.kinds.map((k, i) => (
        <button key={k.key} className="hlp" data-k={k.key} data-testid="hl-pick" data-tip={`${k.name} ${i + 1}`} data-side="below" onClick={() => p.onPick(k.key)}>
          <i className={k.key === CONFUSED ? 'wv' : ''} style={{ ['--hl' as string]: HL_DOT[k.color] }} />
          <span>{k.name}</span>
        </button>
      ))}
      <span className="sepv" />
    </>
  )
}

const px = (d: Drag) => ({ left: Math.min(d.x0, d.x1), top: Math.min(d.y0, d.y1), width: Math.abs(d.x1 - d.x0), height: Math.abs(d.y1 - d.y0) })
const pct = (r: Rect) => ({ left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%` })
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b)

function same(a: Set<number>, b: Set<number>) {
  if (a.size !== b.size) return false
  for (const x of a) if (!b.has(x)) return false
  return true
}

/** 一页：看得到才画（画布 + 文字层）；看不到的只占位。怎么画、换比例怎么重画在共用包 @cn/pdf-view（ParaRead 也用） */
const PageView = memo(function PageView(p: { doc: PdfDoc; n: number; w: number; h: number; scale: number; render: boolean; lastPinch: React.RefObject<number>; onText?(n: number): void; ready: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  usePdfPage({ doc: p.doc, n: p.n, scale: p.scale, render: p.render, holder, text: textRef, TextLayer: pdfjs.TextLayer, OPS: pdfjs.OPS, lastPinch: p.lastPinch, onText: p.onText })
  return (
    <div className="pdfpage" data-page={p.n} style={{ width: p.w, height: p.h, ['--total-scale-factor' as string]: p.scale, ['--scale-round-x' as string]: '1px', ['--scale-round-y' as string]: '1px' }}>
      <div className="pdfcanvas" ref={holder} />
      <div className="textLayer" ref={textRef} />
      <PdfLinks doc={p.doc} n={p.n} ready={p.ready} text={textRef} hidden={!p.render} />
    </div>
  )
})

/**
 * 两指轻点两下指着的那一栏（task-7wj77，照 macOS 预览的智能缩放）：指针下那段字所在的那一栏，
 * 取同一页字层里和这段字横着重叠、上下离指针 300 以内的字，合起来左右多宽。没指着字（空白处、扫描的页）回 null。
 * 回来的是屏幕坐标：宽 w、中心 cx
 */
function pdfColumnAt(x: number, y: number): { w: number; cx: number } | null {
  // 一个文字块一个 span（@cn/pdf-view 对齐时在里面加的小块 .tf 不算）
  const hit = document.elementFromPoint(x, y)?.closest('.textLayer span:not(.tf)')
  const layer = hit?.closest('.textLayer')
  if (!hit || !layer) return null
  const h = hit.getBoundingClientRect()
  let l = h.left
  let r = h.right
  for (const s of layer.querySelectorAll<HTMLElement>('span:not(.tf)')) {
    const b = s.getBoundingClientRect()
    if (!b.width || Math.abs(b.top - y) > 300) continue
    if (b.right < h.left || b.left > h.right) continue
    l = Math.min(l, b.left)
    r = Math.max(r, b.right)
  }
  return r > l ? { w: r - l, cx: (l + r) / 2 } : null
}

/** 划线笔记卡上的一处：那一道线 */
type HlHit = NoteHit & { h: Highlight }

/**
 * 划线笔记卡在画布笔记这边的样子和字（卡本身在 @cn/pdf-view，ParaRead 同一张）：外框同译文小卡（12 圆角、浮层底、浮起阴影），
 * 卡头是含义的颜色和名字（同右栏「笔记」里那一行），正文按右栏回答那一套 Markdown 排（md-render 的 Markdown，.md-ans 段距；不认链接：是用户的笔记），Codicons；字和 ParaRead 同一个意思用同一个词
 */
function hlCardUi(kinds: HlKind[]): NoteCardUi<HlHit> {
  return {
    cls: { card: 'hlcard', head: 'hlc-hd', foot: 'hlc-ft', btn: 'hlc-btn' },
    head: (x) => {
      const k = kinds.find((k) => k.key === x.h.key)
      return (
        <>
          <i className="hlc-dot" style={{ background: HL_DOT[k?.color ?? 'gray'] }} />
          <span>{k?.name ?? (x.h.name || x.h.key)}</span>
        </>
      )
    },
    md: (text) => <Markdown text={text} math ans />,
    icons: { edit: <Codicon name="edit" size={14} />, copy: <Codicon name="copy" size={14} />, copied: <Codicon name="check" size={14} />, show: <Codicon name="note" size={14} /> },
    words: { edit: tNow('编辑'), copy: tNow('拷贝'), copied: tNow('已拷贝'), show: tNow('在笔记中查看'), done: tNow('完成'), cancel: tNow('取消'), placeholder: tNow('写笔记') },
  }
}
