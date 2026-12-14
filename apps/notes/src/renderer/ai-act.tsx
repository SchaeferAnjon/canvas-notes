/**
 * AI 动手看得见（DESIGN.v3 2.3；流光方向 A2，原型 design/glow/proto-a2.html）。画在被操作的那一块（白板、文档、网页（右栏、中间栏、分屏那一格））上面：
 * - 整块改（整理白板、改开着的文档、操作网页）：四边一道柔光绕圈（ai-glow.tsx），顶上居中一条 32 高的胶囊，边上同一道光：
 *   「AI 正在整理这块白板 · 停下 esc」；做完光收成一圈再淡掉，胶囊换成「✓ 整理好了 · 挪了N张卡 · 撤回」1.8 秒后收起；
 *   按了停下光停住变灰，「停下了：这一步做完就停」→「停下了 · 做完的N步留着」，再淡掉。
 * - 只加一张卡：整块不亮，只那张卡边上一道光绕圈，卡下面「AI 在写这张卡 · 停下 esc」；做完停成一圈再淡掉。
 *   文档：AI 这一轮改到开着的这篇（文档工具、全能模式下命令行写盘、Edit，2026-11-24）整篇四边亮、顶上「AI 正在改这篇 · 停下 esc」，
 *   做完「✓ 改好了 · +20 −0 · 撤回」；改到的那一段竖线、字一点点长出来由编辑器自己画（ai-spot.ts）
 *   这篇以白板看法开着（或是白板文件）时白板那一格照样整块亮，顶上「AI 正在改这块白板 · 停下 esc」，收尾同一句「改好了 · +N −M」
 * - 「AI」小指针（20 的箭头 + 右下一个「AI」小胶囊）每去拿一样东西先移过去（0.55 秒），到了那样东西边上跑一圈光，挪的时候跟着走。
 * 主进程在 ai:act 里说（ai-act-store.ts 记着）。网页里的指针和「✂ 剪藏」画在网页自己里面（main/agent/web.ts）。
 */
import { UndoButton } from '@cn/ai-chat/answer-bar'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Codicon } from '@cn/design'
import type { AiActArea } from '../shared/agent'
import { type ActLines, actDoneText, actHaltText, docLinesHead } from '../shared/ai-act'
import { type ActEntry, actEntries, actVersion, boardShowsDoc, holdActing, lastGrab, onActs, onWrote, showDoc, still, stopActing, undoActing } from './ai-act-store'
import { type JumpHow, jumpToAiEdit, useEditsSaid } from './ai-jump'
import { app } from './ctx/actions'
import { titleOf } from '../shared/layout'
import { watchBoard } from './ai-card-grow'
import { type EdgePhase, GlowEdge, GlowRing, type RingMode } from './ai-glow'
import { AiIcon } from './engine-logo'
import { useT } from './i18n'
import './ai-act.css'

export { stopActing }

export function useActs(): number {
  return useSyncExternalStore(onActs, actVersion)
}

// 不翻：键，画的地方翻（ActBar 里 t(TEXT[area])）
const TEXT: Record<AiActArea, string> = { board: 'AI 正在整理这块白板', doc: 'AI 正在编辑此笔记', web: 'AI 正在操作这个网页' }

type Box = { x: number; y: number; w: number; h: number; r: string }

/** 整块那一圈光走到哪一步 */
function edgePhase(e: ActEntry): EdgePhase {
  if (!e.end) return e.stopping ? 'halt' : 'run'
  if (e.end.stopped) return 'gone'
  return e.end.step === 0 ? 'end' : e.end.step === 1 ? 'seal' : 'gone'
}

/**
 * 顶上那条：进行中、停下了、整理好了…撤回。
 * 文档栏（task-qxcub）：字那一半能点，跳到 AI 正在改、刚改完的那一处（ai-jump.ts）；改了几处时写「第 1/3 处」，再点、↓ 下一处，↑ 上一处；
 * 做完写「已修改 3 处 · +20 −4 · 查看改动 · 撤销」（行数和改动卡同一个数；查看改动开这次提交的对比，和历史里点这次提交同一个标签），留 8 秒，鼠标在上面不收。
 * away：改的是别的篇（没露着）：中间栏当前这一格顶上「AI 正在编辑《…》」（AiAwayLayer），点了先打开那篇再跳
 */
function ActBar(props: { e: ActEntry; area: AiActArea; away?: boolean; dock?: (self: HTMLElement) => HTMLElement | null }) {
  const t = useT()
  const { e, area } = props
  const end = e.end
  const fin = !!end && !end.stopped && end.step >= 2
  const halt = e.stopping || !!end?.stopped
  // 文档栏：点了跳到改处；一共几处、现在第几处（ai-edits.ts 记着的）
  const doc = area === 'doc' && e.area === 'doc' && !!e.path
  const said = useEditsSaid(doc && !props.away ? e.path : null)
  // 第几处：照浏览器页内查找写「1/3」（2026-12-14 用户定，以前「第 1/3 处」）
  const where = said && said.n > 1 ? `${said.i + 1}/${said.n}` : null
  const jumps = doc && !e.stopping && (!end || (fin && !end.undone))
  // 文档栏有这次提交的加减行数时说行数（「改好了 · +20 −0」，和改动卡同一个数、同样上色），没有（提交没成）照段数说；
  // 记着改了几处时说几处（「已修改 3 处」，做完的提示用「已 + 动词」）
  const lines = ((fin && !end!.undone) || end?.stopped) && !(fin && said) ? end!.lines : undefined
  const text = lines
    ? null
    : fin
      ? end!.undone
        ? t('已撤销')
        : said
          ? t('已修改 {n} 处', { n: said.n })
          : actDoneText(e.area, end!.tally)
      : end?.stopped
        ? actHaltText(end.tally)
        : e.stopping
          ? t('将在当前步骤完成后停止')
          : props.away
            ? t('AI 正在编辑《{name}》', { name: titleOf(e.path!) })
            : e.area === 'doc' && area === 'board'
              ? t('AI 正在改这块白板')
              : [t(TEXT[area]), where].filter(Boolean).join(' · ')
  const running = !end && !e.stopping
  const go = (how: JumpHow) => {
    const path = e.path!
    void jumpToAiEdit(path, how, { turn: e.turn, commit: end?.commit ?? null }).then(
      // 从别的篇点过来的：那篇打开（编辑器先拿了焦点）、跳好以后焦点交给那篇顶上这条，接着按 ↓ 跳下一处
      (ok) => ok && props.away && requestAnimationFrame(() => barOf(path)?.focus({ preventScroll: true })),
    )
  }
  const hold = (on: boolean) => fin && holdActing(e, on)
  // 白板那一格：放进白板顶上那一排（.db-top），和右上角那组按钮（消失笔、比例、收件箱）用 flex 让开，放不下字截短带省略号（task-qxcub）
  const [dock, setDock] = useState<HTMLElement | null>(null)
  const self = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const d = props.dock && self.current ? props.dock(self.current) : null
    if (d !== dock) setDock(d)
  })
  const node = (
    <div
      ref={self}
      className={'ai-actbar' + (dock ? ' in-top' : '') + (fin ? ' fin' : '') + (halt ? ' halt' : '') + (end?.step === 3 ? ' hide' : '')}
      role="status"
      data-testid="ai-actbar"
      onPointerEnter={() => hold(true)}
      onPointerLeave={() => hold(false)}
      onFocus={() => hold(true)}
      onBlur={() => hold(false)}
    >
      {running && !still() && <GlowRing mode="loop" testid="ai-bar-glow" />}
      {fin ? <Codicon name="check" size={12} className="ok" /> : <i className={'pulse' + (running ? ' on' : '')} />}
      {lines ? (
        <LinesSaid l={lines} stopped={!!end?.stopped} />
      ) : jumps ? (
        <button
          type="button"
          className="ai-jump"
          data-testid="ai-actbar-jump"
          title={said && said.n > 1 ? t('↓ 下一处　↑ 上一处') : props.away ? (text ?? undefined) : undefined}
          onClick={() => go('next')}
          onKeyDown={(k) => {
            if (k.key !== 'ArrowDown' && k.key !== 'ArrowUp') return
            k.preventDefault()
            go(k.key === 'ArrowDown' ? 'next' : 'prev')
          }}
        >
          {text}
          {/* 做完：几处后面照旧跟这次提交的加减行数（偏好「AI改文档也亮边」的「+N −M」，和改动卡同一个数），跳过以后再跟第几处 */}
          {fin && said && end!.lines && (
            <>
              {' · '}
              <Nums l={end!.lines} />
            </>
          )}
          {fin && said?.moved && where && ` · ${where}`}
        </button>
      ) : (
        <span className="said">{text}</span>
      )}
      {doc && fin && end!.commit && !end!.undone && (
        // 和「收不收改动」那一套左边那颗同一个样子（无边框、git-compare 图标）；开的是这次提交的对比，同历史里点这次提交
        <button type="button" className="cn-cb-btn ghost" data-act="view" data-testid="ai-actbar-diff" onClick={() => app().openDiff({ kind: 'commit', hash: end!.commit!, focus: e.path! }, `${titleOf(e.path!)} · ${end!.commit!.slice(0, 7)}`)}>
          <Codicon name="git-compare" size={14} />
          <span>{t('查看改动')}</span>
        </button>
      )}
      {/* 撤回：各处同一颗（无边框、discard 图标，task-eavzx） */}
      {fin && end!.commit && !end!.undone && <UndoButton label={t('撤销')} onClick={() => undoActing(e)} />}
      {!end && !e.stopping && (
        <button type="button" className="ai-stop" onClick={() => stopActing(e.turn)}>
          {t('停止')}
          <kbd>esc</kbd>
        </button>
      )}
    </div>
  )
  return dock ? createPortal(node, dock) : node
}

/** 白板顶上那一排（文档白板、导图都有，右上角那组按钮在它右端）：顶上那条放进去 */
const boardTop = (root: Element | null | undefined): HTMLElement | null => root?.querySelector<HTMLElement>('.db-top') ?? null

/** 露着的这一篇顶上那条的字那一半（能点、能接 ↓） */
function barOf(path: string): HTMLElement | null {
  const layer = [...document.querySelectorAll<HTMLElement>('[data-testid="ai-act"][data-path]')].find((el) => el.dataset.path === path && el.offsetParent !== null)
  return layer?.querySelector<HTMLElement>('[data-testid="ai-actbar-jump"]') ?? null
}

/**
 * AI 正在编辑的那篇没在哪一格露着（task-qxcub）：中间栏当前这一格顶上「AI 正在编辑《…》」，点了打开那篇、跳到改的那一处。
 * 挂在中间栏每个标签那一格（.cslot）上，文档、白板、PDF、首页、网页都一样：和文档看法顶上那条同一个位置、同一个样子（同一个 ActBar）。
 * path：这一格开着的是哪篇（它自己正被 AI 改、或刚改完时由它自己那一层画，这里不画）；on：这一格看得见、是当前格
 */
export function AiAwayLayer(props: { path: string | null; on: boolean }) {
  useActs()
  const list = actEntries()
  const mine = !!props.path && list.some((a) => a.path === props.path && (a.area === 'doc' || a.area === 'board'))
  const away = props.on && !mine ? list.find((a) => a.area === 'doc' && a.whole && !a.end && a.path && a.path !== props.path && !litSomewhere(a.path)) : undefined
  if (!away) return null
  // 这一格开着白板：放进白板顶上那一排，和白板自己的提示条同一种排法
  const dock = (self: HTMLElement) => boardTop(self.closest('.cslot')?.querySelector('[data-testid="doc-board"], [data-testid="board"]'))
  return (
    <div className="ai-act ai-act-doc ai-act-away" data-testid="ai-act" data-area="doc" data-away="">
      <ActBar e={away} area="doc" away dock={dock} />
    </div>
  )
}

/** 这一篇正在哪一格露着、亮着（文档看法、白板看法；藏在后面的标签不算） */
function litSomewhere(path: string): boolean {
  return [...document.querySelectorAll<HTMLElement>('[data-testid="ai-act"][data-path]')].some((el) => el.dataset.path === path && el.offsetParent !== null)
}

/** 「改好了 · +20 −0」：数字照改动卡（加的绿、删的红，是 0 的那一半淡下去），等宽数字 */
function LinesSaid(props: { l: ActLines; stopped: boolean }) {
  return (
    <span>
      {docLinesHead(props.stopped)} · <Nums l={props.l} />
    </span>
  )
}

/** 「+20 −0」 */
function Nums({ l }: { l: ActLines }) {
  return (
    <>
      <span className={'n add' + (l.added ? '' : ' zero')}>+{l.added}</span> <span className={'n del' + (l.removed ? '' : ' zero')}>−{l.removed}</span>
    </>
  )
}

/**
 * 画在这一块（host，position: relative，不随内容滚动）上面。
 * path：白板、文档是那一篇；网页是哪一页（右栏 right，中间栏、分屏那一格是它标签的 id），只亮 AI 正在动的那一页。
 * bar：顶上那条要不要（右栏网页太窄、网页里自己画指针时只要四边的光）
 */
export function AiActLayer(props: { area: AiActArea; path?: string | null; host: React.RefObject<HTMLElement | null>; bar?: boolean }) {
  useActs()
  const { area, host } = props
  const path = props.path ?? null
  // 白板这一格也认「这篇整篇在改」（文档以白板看法开着、白板文件，被 AI 用命令行写盘、Edit 改了，主进程只知道改的是哪个文件）
  const mine = actEntries().filter((a) => (area === 'web' ? a.area === 'web' && a.path === path : a.path === path && (a.area === area || (area === 'board' && boardShowsDoc(a)))))
  const whole = mine.find((a) => a.whole) ?? null
  const live = mine.find((a) => !a.end) ?? null
  const spots = area === 'board' ? mine.filter((a) => !a.whole && a.spot) : []
  // 这篇开着（文档看法、白板看法都算）：AI 这一轮改到它时整篇亮（ai-act-store 只认开着的那一格，没开着的那篇不画、esc 不接走）
  useEffect(() => (area !== 'web' && path ? showDoc(path, area === 'board') : undefined), [area, path])
  /** 指针在哪；dur：这一下移过去用多久（一长串时短一点，和主进程的节奏一样） */
  const [cur, setCur] = useState<{ x: number; y: number; shown: boolean; follow: boolean; dur?: number }>({ x: 0, y: 0, shown: false, follow: false })
  const [ring, setRing] = useState<{ seq: number; once: number; at: number; boxes: Box[] } | null>(null)
  /** 这一层自己：卡片、指针的位置都按它算（文档切成的白板上它盖白板这一格），盖不住的切掉 */
  const self = useRef<HTMLDivElement>(null)
  const frame = () => self.current ?? host.current
  // 白板开着 AI 时卡片挪动带动画（.ai-on 下的 .bcard / .bcol 有 left/top 的过渡）；文档切成的白板顶上那条说明让位，
  // 收尾时「整理好了…撤回」还在，说明等它收起再回来（不叠在一起）
  const on = mine.length > 0
  useLayoutEffect(() => {
    const h = host.current
    if (!h) return
    h.classList.toggle('ai-on', on)
    return () => h.classList.remove('ai-on')
  }, [on])
  // 指针最开始放在这一块正中，看不见；第一次去拿东西时淡入；做完收起
  useEffect(() => {
    if (!live) setCur((c) => ({ ...c, shown: false }))
    else {
      const h = frame()
      if (h) setCur({ x: h.clientWidth * 0.4, y: h.clientHeight * 0.4, shown: false, follow: false })
    }
    setRing(null)
  }, [live?.turn])

  const rectOf = (el: HTMLElement): Box => {
    const hr = frame()!.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    return { x: r.left - hr.left, y: r.top - hr.top, w: r.width, h: r.height, r: getComputedStyle(el).borderRadius || '10px' }
  }
  const find = (id: string) => host.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`) ?? null

  const g = lastGrab()
  const grabKey = live && g && g.turn === live.turn && g.area === area && g.path === path ? g.seq : 0
  const timer = useRef<{ raf: number; timers: ReturnType<typeof setTimeout>[] }>({ raf: 0, timers: [] })
  useEffect(() => {
    if (!grabKey || !g) return
    const st = timer.current
    let tries = 0
    // 刚加的卡：文件改了、白板重画出来要一两帧，等它出来（最多约半秒）
    const begin = () => {
      if (!g.ids.some((id) => find(id))) {
        if (++tries < 30) st.raf = requestAnimationFrame(begin)
        return
      }
      go(g.ids.find((id) => find(id))!)
    }
    const go = (first: string) => {
      const point = () => {
        const el = find(first)
        if (!el) return null
        const r = rectOf(el)
        return { x: r.x + Math.min(40, r.w / 2), y: r.y + Math.min(18, r.h / 2) }
      }
      // 移过去 0.55 秒（一长串时主进程给的时间更短，跟着它）
      const dur = Math.max(150, Math.min(550, g.ms - 50))
      const p = point()
      if (p) setCur({ ...p, shown: true, follow: false, dur })
      // 到了：那几样边上跑一圈光（0.9 秒，一长串时短一点），停成一圈 0.25 秒，1.2 秒淡掉；挪的时候光和指针跟着它走
      st.timers.push(
        setTimeout(() => {
          const t0 = performance.now()
          const once = Math.max(450, Math.min(900, g.ms + 300))
          const loop = () => {
            const boxes = g.ids
              .map(find)
              .filter((x): x is HTMLElement => !!x)
              .map(rectOf)
            setRing({ seq: g.seq, once, at: performance.now() - t0, boxes })
            const q = point()
            if (q) setCur({ ...q, shown: true, follow: true })
            if (performance.now() - t0 < once + 1450) st.raf = requestAnimationFrame(loop)
            else setRing(null)
          }
          st.raf = requestAnimationFrame(loop)
        }, dur),
      )
    }
    begin()
    return () => {
      cancelAnimationFrame(st.raf)
      for (const t of st.timers) clearTimeout(t)
      st.timers = []
    }
  }, [grabKey])

  // AI 写了这块白板（加卡、改卡、自己写文件）：新的卡、改过字的卡里的字一点点长出来，卡的大小不动（task-6kun1）
  useEffect(() => {
    if (area !== 'board' || !path) return
    return onWrote((p) => {
      if (p === path && host.current) watchBoard(host.current)
    })
  }, [area, path])

  if (!mine.length) return null
  const ringMode = (r: { once: number; at: number }): RingMode => (r.at < r.once ? 'once' : r.at < r.once + 250 ? 'settle' : 'fade')
  return (
    <div ref={self} className={`ai-act ai-act-${area}`} data-testid="ai-act" data-area={area} data-path={path ?? undefined}>
      {whole && <GlowEdge phase={edgePhase(whole)} halted={!!whole.end?.stopped || whole.stopping} />}
      {whole && props.bar !== false && <ActBar e={whole} area={area} {...(area === 'board' ? { dock: () => boardTop(host.current) } : {})} />}
      {ring &&
        ring.boxes.map((r, i) => (
          <div key={`${ring.seq}-${i}`} className="ai-grab" data-testid="ai-grab-ring" style={{ left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: r.r }}>
            <GlowRing mode={ringMode(ring)} once={ring.once} />
          </div>
        ))}
      {spots.map((s) => (
        <SpotCard key={`${s.turn}-${s.spot!.seq}`} e={s} find={find} rectOf={rectOf} room={() => ({ w: frame()?.clientWidth ?? 0, h: frame()?.clientHeight ?? 0 })} />
      ))}
      {live && (
        <div
          className={'ai-cursor' + (cur.shown ? ' on' : '') + (cur.follow ? ' follow' : '')}
          data-testid="ai-cursor"
          style={{ left: cur.x, top: cur.y, ...(cur.dur && !cur.follow ? { transitionDuration: `${cur.dur}ms, ${cur.dur}ms, 200ms` } : {}) }}
          aria-hidden
        >
          <svg viewBox="0 0 20 20">
            <path d="M3.5 2.2 16.6 9.4 10.4 10.9 7.4 16.8Z" />
          </svg>
          {/* 指针旁的小胶囊：动手的那一家的标志 + AI（偏好「AI 图标用引擎标志」） */}
          <span>
            <i className="lg">
              <AiIcon job="chat" size={10} />
            </i>
            AI
          </span>
        </div>
      )}
    </div>
  )
}

/** 只加一张卡：那张卡边上一道光一直绕，卡下面「AI 在写这张卡 · 停下 esc」；做完停成一圈 1.2 秒淡掉，停下的说一句再淡掉 */
function SpotCard(props: { e: ActEntry; find(id: string): HTMLElement | null; rectOf(el: HTMLElement): Box; room(): { w: number; h: number } }) {
  const t = useT()
  const { e } = props
  const [box, setBox] = useState<Box | null>(null)
  const inl = useRef<HTMLDivElement>(null)
  // 那一颗放不下（卡在这一块的右边上）：往左挪到放得下
  useLayoutEffect(() => {
    const el = inl.current
    if (!el || !box) return
    const w = props.room().w
    el.style.left = `${Math.max(8, Math.min(box.x, w - el.offsetWidth - 8))}px`
  })
  // 卡还会动（白板拖动、缩放、AI 接着挪）：每帧跟着它，位置没变不重画
  useEffect(() => {
    let raf = 0
    let last = ''
    const tick = () => {
      const el = e.spot!.ids.map(props.find).find(Boolean)
      const b = el ? props.rectOf(el) : null
      const k = b ? `${b.x},${b.y},${b.w},${b.h}` : ''
      if (k !== last) {
        last = k
        setBox(b)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [e.spot!.seq])
  if (!box) return null
  const end = e.end
  const mode: RingMode | null = !end ? 'loop' : end.stopped ? null : end.step >= 2 ? 'fade' : 'settle'
  const said = !end ? t('AI 在写这张卡') : end.stopped ? t('已停止：保留此卡') : null
  return (
    <>
      {mode && (
        <div className="ai-grab" data-testid="ai-spot-ring" style={{ left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: box.r }}>
          <GlowRing mode={mode} />
        </div>
      )}
      {said && (
        <div
          ref={inl}
          className={'ai-inl' + (end?.step === 3 ? ' hide' : '')}
          data-testid="ai-spot-bar"
          // 卡下面 8；卡贴着这一块的底边、下面放不下时放到卡上面
          style={{ top: box.y + box.h + 40 > props.room().h ? box.y - 32 : box.y + box.h + 8 }}
        >
          <i className={'dot' + (end ? '' : ' on')} />
          <span>{said}</span>
          {!end && !e.stopping && (
            <button type="button" className="stop" onClick={() => stopActing(e.turn)}>
              {t('停下 esc')}
            </button>
          )}
        </div>
      )}
    </>
  )
}
