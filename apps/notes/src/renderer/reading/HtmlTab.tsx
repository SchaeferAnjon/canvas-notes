/**
 * 中间栏打开库里的 HTML（做好的可视化、Claude Code 生成的网页，spec 1.11）：放在没有来源的沙箱 iframe 里跑，能拖能点，不联网、碰不到别的文件。
 * 工具栏：标题 + 「可视化 · 课程/线性代数 · 第 3 讲」+ 右端「在隔离环境里运行 · 不联网」、「框一块问」、「问这一屏」（⌘↵）。
 * 框一块问和 PDF 一样（spec 1.3）：点「框一块问」或按住 ⌘（焦点在软件里时）拖一个框，框下面黑色工具条，右栏 AI 输入框里放好截图。
 * 工具条和 PDF、网页上的一个样（task-6cxtc）：讲解一下 ↵ · 翻译 · 引用 ⌘↵ ｜ ⋯（拷贝这块、翻译设置…）· ×。
 * 翻译（task-7g4l8）：框下面弹译文小卡，不进右栏 AI 对话；HTML 在沙箱里，框的只是一张图、取不到字，卡上直接说，「问 AI」照旧带着这块图问。
 * 截图是窗口上画出来的那一块（主进程 capturePage），沙箱里的页面不用开口子。
 * dream：梦游分支上还没收下的那份（报告里「预览可视化」），只看不问。
 */
import type { Mention } from '@cn/ai-chat/mentions'
import { Codicon } from '@cn/design'
import { useDismiss } from '@cn/design/dismiss'
import { trackDrag } from '@cn/design/drag-end'
import { isKey, useKeys } from '../keys'
import { AiIcon } from '../engine-logo'
import { ActBtn, PageNote, TabActs } from '../shell/TabActs'
import { openTranslateSettings } from '../plugins/services'
import type { Rect } from '@cn/format'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as R from './store'
import { capStyle, useCapPlace } from './cap-place'
import type { Material } from '../../shared/materials'
import './reading.css'
import { CapButtons, ownKeyHit } from '../sel-bar/CapBar'
import { openTrCard } from '../tr-card'
import { trAskText } from '../../shared/tr-card'
import { useBar } from '../sel-bar/store'
import { cmdById, cmdOut, cmdText, openBarSettings } from '../sel-bar/run'
import { comboOf } from '../../shared/cmd-keys'
import { t as tNow } from '../../shared/i18n'
import { followTheme, HTML_SANDBOX, keepHome, navUrl, themeUrl, vaultUrl } from './html-frame'
import { type BridgeStatus, capOf, pageMsg, stepSrc } from '../../shared/course-bridge'
import { vaultName, vaultRoot } from '../vault-name'

const stem = (p: string) => (p.split('/').pop() ?? p).replace(/\.[^.]+$/, '')
const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export function HtmlTab(props: { path: string; active: boolean; onAsk(): void; onNotice(t: string): void; dream?: boolean; by?: string }) {
  /** 写在界面上的键照命令表（改了跟着变） */
  const K = useKeys()
  const { path } = props
  /** 选中小条的表（task-26nz7）：条上、⋯ 里有哪几颗；总开关关着时不弹（键照样能按） */
  const { bar, mine } = useBar()
  const [meta, setMeta] = useState<{ type?: string; lecture?: string; title?: string; by?: string }>({})
  const [seq, setSeq] = useState(0)
  const [more, setMore] = useState(false)
  // 「⋯ 更多」：点外面（网页、HTML 里也算）、Esc、窗口失焦收起（公共的 useDismiss；以前只有鼠标移开才收）
  const moreRef = useRef<HTMLDivElement>(null)
  useDismiss(more, [moreRef], () => setMore(false))
  /** 框选层开着（点了「框一块问」或按住 ⌘） */
  const [framing, setFraming] = useState(false)
  const [cmd, setCmd] = useState(false)
  const [drag, setDrag] = useState<Box | null>(null)
  const [boxed, setBoxed] = useState<Box | null>(null)
  /** 工具条上「⋯」开着 */
  const [capMore, setCapMore] = useState(false)
  /** 框着的这块弹着译文小卡（工具栏收起） */
  const [trOn, setTrOn] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  // 地址在这个小框活着时不变（换主题走 postMessage，不重载；点「重新载入」换新的小框时再算）
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const frameSrc = useMemo(() => themeUrl(navUrl(vaultUrl(path, props.dream ? 'dream' : 'vault'))), [path, props.dream, seq])
  // 换主题跟着换颜色（AI 画的图只写 --cn-* 颜色，task-5rk3i）
  useEffect(() => {
    const f = frameRef.current
    if (!props.active || !f) return
    const untheme = followTheme(f)
    const unhome = keepHome(f)
    return () => (untheme(), unhome())
  }, [props.active, seq])
  const capRef = useRef<HTMLDivElement>(null)
  const r = R.useReading(path)!
  const canAsk = !props.dream
  /** 课件桥（task-1n6dq 第二期）：页面说过「hi」才有；能用哪几样、对应哪篇笔记（why 是 ask 时页顶问「允许 / 拒绝」） */
  const [bridge, setBridge] = useState<BridgeStatus | null>(null)
  /** 点了「允许 / 拒绝」：条先收起（记进库、提交要一会儿），没记上再露出来 */
  const [deciding, setDeciding] = useState(false)
  /** 同一份，给消息监听和「允许 / 拒绝」用（不等重画） */
  const bridgeRef = useRef<BridgeStatus | null>(null)
  const putBridge = (s: BridgeStatus | null) => {
    bridgeRef.current = s
    setBridge(s)
  }
  const metaRef = useRef(meta)
  metaRef.current = meta

  // 标题和属性从文件的 <title>、<meta name="类型"> 里读（主进程读字，不跑它的脚本）；字给 AI 看
  useEffect(() => {
    // 梦游分支上的那份：报告里那一条写着是哪家哪个模型做的（CN-54）
    if (props.dream) return setMeta({ type: `梦游做的可视化${props.by ? ` · ${props.by}` : ''} · 还没收下` })
    void R.load(path)
    void window.cnReading.htmlMeta(path).then(
      (m) => {
        setMeta({ type: m.props['类型'], lecture: m.props['第几讲'], title: m.title, ...(m.props['模型'] ? { by: m.props['模型'] } : {}) })
        const text = m.text
        R.update(path, () => ({ pages: 1, readN: 1, blocks: { 1: text ? [{ id: 'p1-b1', page: 1, kind: 'text', text, x: 0, y: 0, w: 1, h: 1 }] : [] } }))
      },
      () => setMeta({}),
    )
  }, [path, seq, props.dream, props.by])

  // 课件桥：页面里的 bridge.js 说「hi」时告诉它能用哪几样（hello）；问 AI、读文件照能力办，没给的一律回 error（同插件授权）。
  // 只认这个小框发来的（e.source），换了小框（重新载入）重新等它说 hi
  useEffect(() => {
    putBridge(null)
    if (!props.active || !canAsk) return
    let live = true
    const win = () => frameRef.current?.contentWindow ?? null
    const post = (m: object) => win()?.postMessage(m, '*')
    const hello = (s: BridgeStatus) => {
      putBridge(s)
      const root = vaultRoot()
      post({ cn: 'hello', caps: s.caps, file: root ? `${root}/${path}` : path })
      // 已经记录过的那几问：卡片上接着写「已记录到《…》」
      if (s.note) for (const card of R.notedCards(path)) post({ cn: 'noted', card, note: s.note.split('/').pop()!.replace(/\.md$/i, '') })
    }
    const onMsg = (e: MessageEvent) => {
      if (!e.source || e.source !== win()) return
      const m = pageMsg(e.data)
      if (!m) return
      const no = (what: string, id?: number) => post({ cn: 'error', ...(id !== undefined ? { id } : {}), message: what })
      if (m.cn === 'hi') {
        void window.cnBridge.status(path).then((s) => live && hello(s), (err) => props.onNotice(errText(err)))
        return
      }
      if (m.cn === 'bad') return no(`unknown: ${m.what}`, m.id)
      const cap = capOf(m)
      const st = bridgeRef.current
      if (!st || !cap || !st.caps.includes(cap)) return no(`no ${cap ?? m.cn}`, m.cn === 'read' ? m.id : undefined)
      if (m.cn === 'ask') {
        const course = metaRef.current.title ?? stem(path)
        const src = stepSrc(course, m.n, m.title)
        props.onAsk()
        void R.send(path, m.q, [], {
          // 问的那句下面挂「课件 · 第 N 步「标题」」（引文那一行的样子）；那一步的字跟着这一处交给 AI（prompts.ts）
          mats: [{ kind: 'quote', text: src, src: '' }],
          bridge: { card: m.card, n: m.n, title: m.title, ...(m.text ? { text: m.text } : {}), ...(st.note && st.caps.includes('note') ? { note: st.note } : {}) },
        })
      } else if (m.cn === 'read') {
        const id = m.id
        void window.cnBridge.read(path, m.name).then((data) => post({ cn: 'file', id, data }), (err) => no(errText(err), id))
      }
    }
    // 记录到笔记 / 撤销：告诉课件那张卡片
    const onNoted = (e: Event) => {
      const d = (e as CustomEvent<R.BridgeNote>).detail
      if (d.pdf === path) post({ cn: 'noted', card: d.card, note: d.note })
    }
    window.addEventListener('message', onMsg)
    window.addEventListener(R.BRIDGE_NOTE, onNoted)
    return () => {
      live = false
      window.removeEventListener('message', onMsg)
      window.removeEventListener(R.BRIDGE_NOTE, onNoted)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, props.active, seq, canAsk])

  /** 页顶「允许 / 拒绝」：记进库里，告诉页面现在能用哪几样 */
  async function decide(allow: boolean) {
    setDeciding(true)
    try {
      const s = await window.cnBridge.decide(path, allow)
      putBridge(s)
      const root = vaultRoot()
      frameRef.current?.contentWindow?.postMessage({ cn: 'hello', caps: s.caps, file: root ? `${root}/${path}` : path }, '*')
    } catch (err) {
      props.onNotice(errText(err))
    } finally {
      setDeciding(false)
    }
  }

  // 标签关了：排着的那一问不发、不记笔记（正在答的照常答完）
  useEffect(() => () => void (canAsk && R.closed(path)), [path, canAsk])

  // 框好的这块（小条开着）：点外面就取消，同读 PDF（CN-97）：点进 AI 输入框（和它弹出来的菜单）、右键不算，框留着接着问；
  // 窗口失焦（点进 HTML 页面、右栏网页，切到别的软件）什么都不动。Esc 照旧归下面的键盘监听（公共的 useDismiss）
  useDismiss(!!boxed && !drag, [capRef], (why, target, event) => {
    if (why === 'blur' || (why === 'outside' && target === null)) return
    const el = target instanceof Element ? target : null
    if (why === 'outside' && el?.closest('[data-composer], [data-composer-pop]')) return
    if (why === 'outside' && event instanceof PointerEvent && event.button !== 0) return
    cancel()
  }, { esc: false })

  // 发出去了、引用成了材料：框收起来
  useEffect(() => {
    if (!r.pending) setBoxed(null)
  }, [r.pending])
  useEffect(() => {
    if (!boxed) setCapMore(false)
  }, [boxed])

  // 按住 ⌘：框选层打开（焦点在 iframe 里时软件收不到按键，用「框一块问」按钮）；esc 取消；⌘↵（⇧⌘L 也行）框着一块是引用（同 PDF，task-6cxtc），没框问这一屏
  useEffect(() => {
    if (!props.active || !canAsk) return
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Meta') setCmd(true)
      else if (e.key === 'Escape' && (boxed || framing) && !(e.target as Element)?.closest?.('textarea')) cancel()
      else if (!e.defaultPrevented && boxed && !e.isComposing && ownKeyHit(comboOf(e), 'html', bar, mine)) {
        // 选中小条上自己加的那颗的键（框着时）
        e.preventDefault()
        void capCmd(ownKeyHit(comboOf(e), 'html', bar, mine)!)
      } else if (!e.defaultPrevented && isKey(e, 'ask-page')) {
        e.preventDefault()
        if (boxed) void capQuote()
        else void askScreen()
      } else if (!e.defaultPrevented && boxed && isKey(e, 'quote')) {
        e.preventDefault()
        void capQuote()
      }
    }
    const up = (e: KeyboardEvent) => e.key === 'Meta' && setCmd(false)
    const blur = () => setCmd(false)
    // 输入框里打了自己的问题再按 ⌘↵：带上这一屏问这句（ReadingAi 发来，带着输入框里的材料）
    const onAskPage = (e: Event) => {
      const d = (e as CustomEvent<{ src: string; text: string; mats?: Material[]; mentions?: Mention[]; taken?: boolean }>).detail
      if (d.src !== path) return
      d.taken = true
      void askScreen(d.text, d.mats ?? [], d.mentions ?? [])
    }
    window.addEventListener(R.ASK_PAGE, onAskPage)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener(R.ASK_PAGE, onAskPage)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  })

  const frameRect = () => body.current?.getBoundingClientRect() ?? null

  function cancel() {
    setBoxed(null)
    setFraming(false)
    if (R.get(path).pending) R.unstage(path)
  }

  /** 截窗口上的一块（窗口坐标），放进右栏 AI 输入框；rect 是这一屏上的比例 */
  async function stageShot(x: number, y: number, w: number, h: number, rect?: Rect, direct = false) {
    props.onAsk()
    const png = await window.cnReading.capture(null, { x, y, w, h })
    const url = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: 'image/png' }))
    R.stage(path, { page: 0, ...(rect ? { rect } : {}), url, png, web: { url: path, title: meta.title ?? stem(path) }, ...(direct ? { direct } : {}) })
  }

  function onDown(e: React.PointerEvent) {
    if (e.button !== 0) return
    const b = frameRect()!
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setBoxed(null)
    const x = e.clientX - b.left
    const y = e.clientY - b.top
    let d = { x0: x, y0: y, x1: x, y1: y }
    setDrag(d)
    // 松手没送到页面（窗口外松手、失焦）：当没框，不截图、不问 AI（trackDrag，task-0nz63）
    trackDrag<PointerEvent>(e, {
      move: (ev) => {
        const r = frameRect()!
        d = { ...d, x1: Math.min(Math.max(0, ev.clientX - r.left), r.width), y1: Math.min(Math.max(0, ev.clientY - r.top), r.height) }
        setDrag(d)
      },
      end: (how) => (how === 'up' ? void onUp(d) : setDrag(null)),
    })
  }
  async function onUp(d: { x0: number; y0: number; x1: number; y1: number }) {
    setDrag(null)
    const b = frameRect()!
    const w = Math.abs(d.x1 - d.x0)
    const h = Math.abs(d.y1 - d.y0)
    if (w < 14 || h < 14) return
    setBoxed(d)
    setFraming(false)
    const x = Math.min(d.x0, d.x1)
    const y = Math.min(d.y0, d.y1)
    try {
      await stageShot(b.left + x, b.top + y, w, h, [x / b.width, y / b.height, w / b.width, h / b.height])
    } catch (err) {
      setBoxed(null)
      props.onNotice(errText(err))
    }
  }

  async function capAsk(text: string) {
    props.onAsk()
    const p = R.get(path).pending
    if (!p) return
    await R.send(path, text)
  }

  /** 翻译：框下面弹译文小卡（框留着、工具栏收起）；框的是沙箱里的一张图，取不到字，卡上直接说；关了卡（没问 AI）框一起取消 */
  function capTranslate() {
    const b = boxed
    if (!b) return
    setCapMore(false)
    setTrOn(true)
    const at = () => {
      const r = body.current?.getBoundingClientRect()
      return r ? { left: r.left + Math.min(b.x0, b.x1), top: r.top + Math.min(b.y0, b.y1), right: r.left + Math.max(b.x0, b.x1), bottom: r.top + Math.max(b.y0, b.y1) } : null
    }
    openTrCard({
      text: '',
      error: tNow('框选区域内没有可选的文字'),
      anchor: at,
      bounds: () => {
        const r = body.current!.getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
      },
      ask: (tr) => void capAsk(trAskText(tr)),
      onClose: (asked) => {
        setTrOn(false)
        if (!asked) cancel()
      },
    })
  }

  /** 选中小条上自己加的那颗（task-26nz7）：框的那块照它的提示词问；只在 AI 栏答的不记笔记 */
  async function capCmd(id: string) {
    const c = cmdById(id)
    const p = R.get(path).pending
    if (!c || !p) return
    props.onAsk()
    R.stage(path, { ...p, cmd: c.name, ...(cmdOut(c) === 'answer' ? { noNote: true as const } : {}) })
    await R.send(path, cmdText(c, { text: tNow('框下来的那张图'), title: meta.title ?? stem(path) }))
  }

  /** 引用：框的这块截图成为右栏输入框顶上那一排的一块材料，框收起、光标进输入框，接着框下一块攒成 ①② */
  async function capQuote() {
    props.onAsk()
    try {
      if (!(await R.quotePending(path))) props.onNotice('这块还没截好，再框一次')
    } catch (err) {
      props.onNotice(errText(err))
    }
  }

  /** 「⋯ › 拷贝这块」：框的那块截图写进剪贴板 */
  async function capCopy() {
    setCapMore(false)
    const png = R.get(path).pending?.png
    if (!png) return props.onNotice('这块还没截好，再框一次')
    try {
      await window.cnMenu.copyImage(png)
      props.onNotice('已拷贝这块图')
    } catch (err) {
      props.onNotice(errText(err))
    }
  }

  /** 问这一屏：整个看得到的那屏当一个框，直接发出；mats：输入框里带的材料 */
  async function askScreen(text = '给我讲解一下这一屏', mats: Material[] = [], mentions: Mention[] = []) {
    const b = frameRect()
    if (!b || R.get(path).running !== null) return
    try {
      await stageShot(b.left, b.top, b.width, b.height, undefined, true)
      await R.send(path, text, [], { ...(mats.length ? { mats } : {}), ...(mentions.length ? { mentions } : {}) })
    } catch (err) {
      props.onNotice(errText(err))
    }
  }

  const layer = canAsk && (framing || cmd || !!drag)
  const box = drag ?? boxed
  // 工具条：框上方 6，上面放不下放下面 6；左右限在这一栏里、各留 8；整条放不下才藏键帽（cap-place.ts，同 PDF）
  const capAt = useCapPlace(
    capRef,
    () => {
      const b = body.current?.getBoundingClientRect()
      if (!boxed || drag || !b) return null
      return {
        sel: { left: b.left + Math.min(boxed.x0, boxed.x1), top: b.top + Math.min(boxed.y0, boxed.y1), right: b.left + Math.max(boxed.x0, boxed.x1), bottom: b.top + Math.max(boxed.y0, boxed.y1) },
        view: { left: b.left, top: b.top, right: b.right, bottom: b.bottom },
      }
    },
    [boxed, drag],
  )
  return (
    <section className="pane htmlpane" hidden={!props.active} data-path={path}>
      <TabActs active={props.active}>
        <PageNote>
          {[meta.type ?? 'HTML', meta.lecture && `第 ${meta.lecture} 讲`, meta.by].filter(Boolean).join(' · ')}
        </PageNote>
        <ActBtn icon="refresh" label="重新载入" onClick={() => setSeq((n) => n + 1)} />
        {canAsk && (
          <>
            <ActBtn icon="screen-full" label="框一块问" keys={K('cmd-drag') ?? undefined} on={framing} onClick={() => setFraming((v) => !v)} />
            <ActBtn icon="comment-discussion" ai="chat" label="问这一屏" keys={K('ask-page') ?? undefined} disabled={r.running !== null} onClick={() => void askScreen()} />
          </>
        )}
        <div className="pdfmore" ref={moreRef}>
          <ActBtn icon="ellipsis" label="更多" aria-expanded={more} onClick={() => setMore((v) => !v)} />
          {more && (
            <div className="menu" role="menu" aria-label="更多" onMouseLeave={() => setMore(false)}>
              <div className="mnote">
                <Codicon name="lock" size={14} />
                在隔离环境里运行 · 不联网
              </div>
              <button role="menuitem" onClick={() => (void window.cnReading.reveal(path), setMore(false))}>
                <Codicon name="folder-opened" size={14} />
                在访达中显示
              </button>
            </div>
          )}
        </div>
      </TabActs>
      <div className="htmlbody" ref={body}>
        {props.active && <iframe key={seq} ref={frameRef} title={meta.title ?? stem(path)} src={frameSrc} sandbox={HTML_SANDBOX} data-testid="html-frame" />}
        {bridge?.why === 'ask' && !deciding && (
          <div className="bridgeperm" role="alert" data-testid="bridge-perm">
            <Codicon name="plug" size={16} />
            <div className="x">
              <b>{tNow('这个网页想用画布笔记的 3 项能力')}</b>
              <small>
                {tNow('问 AI（会用你的 AI 额度） · 记录到笔记 · 读它所在的「{folder}」文件夹。来源：不是由你的技能生成', { folder: bridge.folder ? bridge.folder.split('/').join(' / ') : vaultName() })}
              </small>
            </div>
            <button type="button" className="pb" onClick={() => void decide(false)}>
              {tNow('拒绝', { ctx: '等点头' })}
            </button>
            <button type="button" className="pb solid" onClick={() => void decide(true)}>
              {tNow('允许')}
            </button>
          </div>
        )}
        <div className={'htmlframe' + (layer ? ' on' : '')} data-testid="html-frame-layer" onPointerDown={layer ? onDown : undefined}>
          {framing && !drag && <span className="hint">拖出一个框询问 AI · esc 取消</span>}
          {box && (
            <div
              className={'fr ' + (drag ? 'drawing' : 'pending')}
              data-testid="html-box"
              style={{ left: Math.min(box.x0, box.x1), top: Math.min(box.y0, box.y1), width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0) }}
            />
          )}
          {boxed && !drag && bar.enabled && !trOn && (
            <div
              ref={capRef}
              className={'cap capbar' + (capAt?.nohl ? ' nohl' : '') + (capAt?.nokbd ? ' nokbd' : '')}
              role="toolbar"
              aria-label="框好的这块"
              style={capStyle(capAt)}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <CapButtons
                place="html"
                quote={false}
                more={capMore}
                setMore={setCapMore}
                onCancel={cancel}
                escKey={K('escape')}
                acts={{
                  explain: () => void capAsk('给我讲解一下'),
                  translate: () => capTranslate(),
                  quote: () => void capQuote(),
                  copy: () => void capCopy(),
                  cmd: (id) => void capCmd(id),
                  trSettings: () => openTranslateSettings(),
                  add: () => openBarSettings({ view: 'edit', sample: { text: tNow('框下来的那张图'), title: meta.title ?? stem(path) } }),
                  settings: () => openBarSettings({ view: 'list' }),
                }}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
