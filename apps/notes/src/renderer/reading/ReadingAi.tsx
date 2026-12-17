/**
 * 读 PDF 时右栏 AI 那一格（方向 A：和「笔记」用竖条切换）。spec 1.3 发出去前的预览、1.5 AI 右栏。
 * 输入框是共用的那个（composer.tsx，第 2b 段）：底行谁来答 · 模型 · effort，顶上一排材料。
 * 框好的那块是那一排的第一张（不带编号，左下角「第28页」），预填「给我讲解一下」并全选（直接打字就换掉），回车就发；
 * 框着时 ⌘↵ 是引用（task-6cxtc：这块成为顶上那一排的一块材料、光标在输入框里，接着框别处攒成 ①②）；回答下面「还是不懂」「换个方式讲」，再下面一行后台记笔记的进度。
 */
import { when } from '../../shared/when'
import { noteName } from '../../shared/ai-note'
import { isKey, useKeys } from '../keys'
import { Codicon } from '@cn/design'
import { readAsk, webAsk } from '../ai-greet'
import { pageHead } from '../../shared/read-along'
import { Greeting, QuickRow } from '../ai-quick'
import { onMessageMenu } from '../ctx/message-menu'
import { UserMsgActs } from '../replies/save-reply'
import { sayOf } from '../replies/store'
import { fillReply, type ReplyPlace } from '../../shared/replies'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type ReadingMsg, withoutVizMark } from '../../shared/reading'
import { ownUsed } from '../../shared/personal'
import { touchedOf, useCiteWatch } from '../cite-names'
import { AiError } from '@cn/ai-chat/ai-error'
import { openEnginePick } from '@cn/ai-chat/ai-picker'
import { aiErrorCode } from '../../shared/ai-errors'
import { LoginCard } from '../ai-setup'
import { AnswerTurn, UserTurn } from '@cn/ai-chat/turns'
import { AiHead, type DockNav, type OlderChat, useFollowActs } from '../ai-head'
import { type SeenItem, SeenStrip } from '@cn/ai-chat/seen'
import { AiInput, type Lead, MatMsg, sendText, useComposer, useConvPick } from '@cn/ai-chat/composer'
import { QueuedAsks } from '@cn/ai-chat/queued'
import { canInterject, canInterjectImages } from '@cn/ai-engines/shared'
import { midSendable } from '@cn/ai-chat/mid'
import { SubAgentBar } from '@cn/ai-chat/subagents'
import { useAgents } from '../ai-agents'
import type { AiPick, EngineInfo } from '@cn/ai-engines/shared'
import { ChangeBlock } from '../ai-change'
import { StepRow } from '@cn/ai-chat/steps'
import { AnswerRow } from '../answer-row'
import { FigNote } from '../ai-fig'
import { ChangeBar } from '@cn/ai-chat/answer-bar'
import { jumpDone, useChatJump } from '@cn/ai-chat/chat-jump'
import { app } from '../ctx/actions'
import { readKey, readLabel } from '../ai-place'
import { setDraft } from '../ai-web-stay'
import { fmtTime } from '../../shared/video'
import { flashMark, groupMark, type Mark, sideGroups } from '@cn/ai-chat/side/marks'
import { AskBox } from '@cn/ai-chat/side/AskBox'
import { showSide as revealSide, useSideHost } from '@cn/ai-chat/side/host'
import { SideInline } from '@cn/ai-chat/side/SideInline'
import { ChatToc, type TocSide } from '@cn/ai-chat/chat-toc'
import { NewBelow, useFollow } from '@cn/ai-chat/follow'
import { t as tNow } from '../../shared/i18n'
import { titleOf } from '../../shared/layout'
import * as R from './store'
import { openUsed } from '../settings/jump'
import type { DiffSource } from '../../shared/diff'
import { type Ctx, slashGroups, type SlashItem } from '../../shared/ai-cmds'
import { useAiCmds } from '../commands/store'
import { useProposal } from '../commands/proposals'
import { useVideoTitle, videoOfPage } from '../video/store'
import { useSlash } from '../commands/SlashMenu'
import { openCmdEditor } from '../commands/editor'
import { libPlace, runIn } from '../commands/handoff'
import { runReadingCmd } from './cmds'
import { ensureBeforeSend, pickTarget, showAskIn } from '../web-notes/flow'
import { useTargets } from '../web-notes/target'
import { setNoteSwitch, useNoteSwitch } from '../ai-note-switch'
import { type NotedState, NotedLine, NoteTargetMenu, type NoteTargetItem, NoteTip, type NoteTipState, recItem } from '../ai-note-ui'
import type { AbAct, AbMenuItem } from '@cn/ai-chat/answer-bar'
import type { PopAnchor } from '../pop-place'
import { focusSoon } from '../focus-hold'

/** 待问那块的小标签：PDF「第28页」；网页、HTML；视频「接着问」是「00:06 · 视频名」 */
function pendingLabel(p: R.Pending): string {
  if (!p.web) return `第 ${p.page} 页`
  if (p.web.t !== undefined) return `${fmtTime(p.web.t)} · ${p.web.title}`
  return /^https?:/i.test(p.web.url) ? '网页' : 'HTML'
}

/** / 命令的那一轮（reading/store.ts cmdTurn 开的）：回答下面是命令结果的按钮，不是讲解用的「还是不懂」「换个方式讲」 */
const isCmdTurn = (m: ReadingMsg) => m.thread.startsWith('cmd-')

/** 框好一块时预填的那句 */
const PREFILL = '给我讲解一下'

/**
 * 对话目录里这一问写什么（task-3e53q）：问的话；框一块直接「给我讲解一下」的好几问长一个样，前面加上第几页好认
 */
function tocLabel(m: ReadingMsg): string {
  const text = m.text.replace(/\s+/g, ' ').trim()
  if (m.page && (!text || text.startsWith(PREFILL))) return tNow('第 {page} 页 · {text}', { page: m.page, text: text || tNow('框的那块') })
  return text || tNow('框的那块')
}

const vaultImg = (p: string) => 'cn-file://vault/' + p.split('/').map(encodeURIComponent).join('/')
const stemOf = (p: string) => (p.split('/').pop() ?? p).replace(/\.[^.]+$/, '')
const stamp = (t: number) => when(t, { time: true })

/** 旁支最下面那一行「记到哪」：记进的那篇（挂在被问那一问后面）；这条旁支不记、还没定记进哪篇时说只跟着这段对话存 */
function recordOf(target: string | null, on: boolean): { icon: 'note' | 'comment-discussion'; text: string } {
  if (!target || !on) return { icon: 'comment-discussion', text: tNow('不记入笔记，随此对话保存') }
  return { icon: 'note', text: tNow('记进《{name}》，挂在被问那一问后面', { name: target }) }
}

/** 一个元素在窗口里的位置（「换一篇…」贴着它问） */
const anchorOf = (el: HTMLElement): PopAnchor => {
  const b = el.getBoundingClientRect()
  return { left: b.left, top: b.top, bottom: b.bottom, right: b.right }
}

/** 名字太长截一截（⋯ 菜单里《》里最多 n 个字） */

export function ReadingAi(props: {
  pdf: string
  hidden: boolean
  /** 对话菜单、「看得到」⌄ 单子里的「切换到这一页的对话」（D 组 CN-132；读 PDF 的对话从别处点开时也用这一套显示、接着问） */
  nav: DockNav
  onShowNote(id: string): void
  onOpenHtml(path: string): void
  onNotice(text: string): void
  onCollapse(): void
  /** 「在笔记里看」：笔记标签没开就开上、在别的标签后面就换到它（读 PDF、HTML 有） */
  onShowNotes(): void
  /** AI 命令「先给你看」（自己的命令在视频、网页上用）：在中间栏开对比标签、收下或不要以后关掉它（task-9womr） */
  onOpenDiff(src: DiffSource, title: string): void
  onCloseDiff(proposal: string): void
  /** / 命令新建的那一篇：「打开」开到中间 */
  onOpen(path: string): void
}) {
  const K = useKeys()
  const { pdf } = props
  const r = R.useReading(pdf)!
  // 输入框的字和顶上那一排材料（composer.tsx）
  const c = useComposer(props.onNotice)
  const input = c.text
  const setInput = c.setText
  // 输入框有字、带着引用：换页时这段不算空着，不换走（AI 对话绑页面，AiDock）
  const drafting = !!input.trim() || c.mats.length > 0
  useEffect(() => {
    setDraft(readKey(pdf), drafting)
    return () => setDraft(readKey(pdf), false)
  }, [pdf, drafting])
  const box = c.ta
  // 谁来答 · 模型 · effort（CN-91 方向 C）：模型和 effort 记在这份 PDF 的对话里，没选过用设置 › AI「AI 对话」那一行
  const cp = useConvPick<AiPick, EngineInfo>(r.state.pick, (p) => R.setPick(pdf, p), props.onNotice)
  const engine = cp.pick.engine
  const engines = cp.engines
  const [flashMsg, setFlashMsg] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const engineLabel = engines.find((e) => e.id === engine)?.label ?? 'Claude Code'
  /** AI 干活时只能排队的那家（Gemini）：问框顶上写「Gemini 仅支持排队」（task-irkps） */
  const onlyQueue = canInterject(engine, { tools: true }) ? null : engineLabel
  /** 立即发送能不能带图（Claude Code 能，task-irkps 第二轮） */
  const steerImages = canInterjectImages(engine, { tools: true })
  // / 菜单（task-9womr）：「这份 PDF」或「这个视频」那一组，自己的命令在这里能用的，整个库的换到收件箱、首页那段对话跑
  const webUrl = R.isWebSrc(pdf) ? pdf.slice(4) : null
  const here: Ctx = webUrl ? (videoOfPage(webUrl) ? 'video' : 'web') : /\.html?$/i.test(pdf) ? 'html' : 'pdf'
  /** 回答下面那排的快捷回复按哪一处排（task-eavzx）：PDF 和 HTML 是读 PDF，网页、视频各是各的 */
  const replyPlace: ReplyPlace = here === 'html' ? 'pdf' : here
  const cmds = useAiCmds()
  /** 「再问一次」再跑那条命令：照 / 菜单在这里能找到的那一条；找不到（命令删了、换了地方）返回 false */
  const rerun = (text: string) => {
    const name = text.slice(1)
    const it = slashGroups({ here, also: here === 'video' ? ['web'] : [], q: name, mine: cmds.mine, slash: cmds.slash })
      .flatMap((g) => g.items)
      .find((x) => x.name === name)
    if (!it) return false
    runCmd(it)
    return true
  }
  const runCmd = (it: SlashItem) => {
    // 快捷回复（task-eavzx）：/ 菜单里点它就是在这段对话里发那句（空照最新那条回答填好）
    if (it.mine?.reply) {
      const all = r.state.msgs
      const i = all.findLastIndex((m) => m.role === 'ai' && !!m.text)
      const a = i >= 0 ? all[i]! : null
      const q = a && i > 0 && all[i - 1]!.role === 'user' ? all[i - 1]!.text : ''
      void R.send(pdf, fillReply(sayOf(it.mine), { answer: a?.text ?? '', question: q, page: a?.page ? String(a.page) : '' }) || it.mine.name)
      return
    }
    if (it.builtin?.lib) {
      const pl = libPlace(it.name)
      runIn(pl.key, '/' + it.name)
      props.nav.pick(pl)
      return
    }
    void runReadingCmd({ pdf, place: { key: readKey(pdf), label: readLabel(pdf) }, pick: { engine, ...cp.req }, onOpenDiff: props.onOpenDiff, onCloseDiff: props.onCloseDiff }, it)
  }
  const sl = useSlash({
    text: input,
    here,
    also: here === 'video' ? ['web'] : [],
    engine,
    onRun: (it) => {
      setInput('')
      runCmd(it)
    },
    onClose: () => setInput(''),
    onEdit: (cmd) => openCmdEditor({ kind: 'edit', cmd, who: cp.label, engine, pick: { engine, ...cp.req } }),
    onCopy: (builtin) => openCmdEditor({ kind: 'copy', builtin, who: cp.label, engine, pick: { engine, ...cp.req } }),
  })


  // 框好一块（还没点工具条上的按钮）：输入框预填「给我讲解一下」并全选，焦点进来好回车就发；
  // 输入框里已经有自己打的字就不动它，框的这块挂在那一排第一张（光标放到最后）；
  // 改问法：输入框空着、光标在里面；马上就发的（工具条按钮、问这一页、⌘↵）不预填（CN-23）
  const pendingKey = r.pending ? `${r.pending.page}:${r.pending.rect?.join(',') ?? ''}:${r.pending.quote ?? ''}:${r.pending.blank ? 1 : 0}` : ''
  const selectNext = useRef(false)
  /** 要全选、放光标了：字没变（改问法前输入框本来就是空的）时也要再放一次 */
  const [selectSeq, setSelectSeq] = useState(0)
  const prefilled = useRef('')
  const inputNow = useRef(input)
  inputNow.current = input
  useEffect(() => {
    if (!r.pending || r.pending.direct) return
    const own = inputNow.current.trim() && inputNow.current !== prefilled.current
    if (own) {
      prefilled.current = ''
      requestAnimationFrame(() => {
        const t = box.current
        if (!t) return
        t.focus()
        t.setSelectionRange(t.value.length, t.value.length)
      })
      return
    }
    selectNext.current = true
    prefilled.current = r.pending.blank ? '' : PREFILL
    setInput(prefilled.current)
    setSelectSeq((n) => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey])
  // 框的那块不要了（esc、×、点了空白处、「引用这块」成了材料）：预填的字跟着清掉，自己打的留着
  const hadPending = useRef(false)
  useEffect(() => {
    if (r.pending) {
      hadPending.current = true
      return
    }
    if (!hadPending.current) return
    hadPending.current = false
    const pre = prefilled.current
    prefilled.current = ''
    if (pre && inputNow.current === pre) setInput('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.pending])
  // 不管从哪里发出去（回车、工具条、问这一页、⌘↵）：预填的字清掉；自己打的、还没发的字留着
  const sentSeen = useRef(r.sent)
  useEffect(() => {
    if (sentSeen.current === r.sent) return
    sentSeen.current = r.sent
    const pre = prefilled.current
    prefilled.current = ''
    if (pre && inputNow.current === pre) setInput('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.sent])
  // 排着的那几问不发了（停下、不发了、换了一块）：它们的字和材料回到输入框，光标放到最后。
  // 输入框里已经有自己打的字就接在后面、空一行（第 3 轮：点停下把刚打的字换掉了）
  useEffect(() => {
    const back = r.restore
    if (!back) return
    const pre = prefilled.current
    prefilled.current = ''
    if (inputNow.current === pre) setInput('')
    c.restore(back.text, back.mats)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.restore?.seq])
  // 外面加进来的材料（PDF、HTML、网页上「引用」，右栏网页选字「问 AI」）：编号插在光标处、光标进输入框；预填的字不要了
  const incoming = r.incoming.length ? r.incoming[r.incoming.length - 1]!.seq : 0
  useEffect(() => {
    if (!incoming) return
    for (const g of R.takeIncoming(pdf)) {
      if (prefilled.current && inputNow.current === prefilled.current) {
        prefilled.current = ''
        setInput('')
      }
      c.add(g.mat, g.doc ? { doc: { tab: null } } : {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming])
  // 等预填的字真的写进输入框以后再全选（不然写字会把光标挪到最后）
  useLayoutEffect(() => {
    if (!selectNext.current || !box.current) return
    selectNext.current = false
    box.current.focus()
    box.current.select()
  }, [input, pendingKey, selectSeq])

  // ⌘J、圆钮打开的：光标进输入框，直接打字问
  useEffect(() => {
    if (!props.hidden && R.takeAiFocus()) box.current?.focus()
  }, [props.hidden])

  // 新问、读进来：回到最底接着跟；边生成边显示：跟着就滚到底，人往上翻了就停（@cn/ai-chat/follow，fol 在下面开着旁支那里）。
  // 开着旁支时换回这一格不滚走，停在那条旁支上
  const lastLen = r.state.msgs.length ? r.state.msgs[r.state.msgs.length - 1]!.text.length : 0
  const asks = r.state.msgs.filter((m) => m.role === 'user').length
  const sideOpen = useRef(false)
  useEffect(() => {
    if (!sideOpen.current) fol.follow()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asks])
  useEffect(() => {
    fol.stick()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.state.msgs.length, lastLen])
  useEffect(() => {
    if (props.hidden || sideOpen.current) return
    fol.follow()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.hidden])

  // 从笔记点「完整对话」：滚到那次对话，外圈亮一下
  useEffect(() => {
    const cv = r.convo
    if (!cv || props.hidden) return
    const el = list.current?.querySelector<HTMLElement>(`[data-thread="${CSS.escape(cv.id)}"]`)
    if (el) fol.pinned.current = false
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    setFlashMsg(cv.id)
    const t = setTimeout(() => setFlashMsg(null), 2000)
    return () => clearTimeout(t)
  }, [r.convo?.seq, props.hidden])

  // 文档里「回到 AI 对话」点回来（插进文档那块的块头链接，task-eavzx）：滚到那条回答、闪一下（同 AI 对话）
  const jump = useChatJump()
  useEffect(() => {
    if (!jump || jump.key !== readKey(pdf) || props.hidden) return
    // 那条回答在点「+」收起来的一段里：先切回那段，画出来再滚过去（这个 effect 跟着 msgs 再跑一次）
    const old = R.olderWith(pdf, (m) => String(m.id) === String(jump.msg))
    if (old !== null && !R.busy(r)) return void R.switchChat(pdf, old)
    const el = list.current?.querySelector<HTMLElement>(`[data-msg="${jump.msg}"]`)
    jumpDone(jump.seq)
    if (!el) return app().notice(tNow('此对话中未找到该回答（已点击「新对话」）'))
    fol.pinned.current = false
    el.scrollIntoView({ block: 'center' })
    el.classList.remove('jumped')
    void el.offsetWidth
    el.classList.add('jumped')
    setTimeout(() => el.classList.remove('jumped'), 1600)
  }, [jump, pdf, props.hidden, r.state.msgs])

  /** 输入框里是自己打的字（不是预填的、不是空的） */
  const own = !!input.trim() && input !== prefilled.current

  /** page：⌘↵ 在答的时候排上的，发出时带上这一页；how：AI 在答时 Tab、⌄ 菜单的「排队」（不给是立即发送，task-irkps） */
  async function send(page?: number, how?: 'queue') {
    const mats = c.plain()
    // 只贴了图、字里除了编号一个字都没有：默认问这张图讲的是什么（CN-24）
    const text = sendText(input, mats)
    // 还在答上一问：和点浮条「讲解一下」一样排在后面，答完依次发（store.send 排队）
    if (!text && !mats.length) return
    // 网页那一处（task-6cxtc）：还没定这个网页记到哪篇先问一句，取消就不发（字留在输入框里）；
    // 视频问答块「接着问」那一串记进那块问答所在的那篇，不问
    if (R.sendsToWebNote(pdf) && !(await ensureBeforeSend(r.pending?.web?.url ?? pdf.slice(4)))) return
    // 输入框里 @ 点名的文档：跟着这一问交给 AI，问的那条里画成胶囊（同 AI 对话）
    const mentions = c.mentions
    c.clear()
    // AI 在答（task-irkps）：回车、实心那颗是立即发送，插进正在答的那一问；带这一页的 ⌘↵、带材料的、只能排队的照旧排在后面。
    // 框着一块（待问区那张卡）也是材料：立即发送只交字，那块会落下，所以排在后面，轮到时连那块一起发
    if (r.running !== null && how !== 'queue' && !page && !r.pending && midSendable(mats, steerImages) && !onlyQueue) return void R.steer(pdf, text, mentions, mats)
    void R.send(pdf, text, [], { ...(page ? { page } : {}), ...(mats.length ? { mats } : {}), ...(mentions.length ? { mentions } : {}) })
  }

  /**
   * ⌘↵：框着一块（不管焦点在 PDF 上还是输入框里）是引用（这块成为一块材料，task-6cxtc）；没框时输入框里有自己打的问题就带上这一页问这句（HTML 带这一屏），
   * 空着或只有预填的字交给 PDF 标签「问这一页」；网页那一处没有「这一页」，⌘↵ 只管引用
   */
  function cmdEnter(e: React.KeyboardEvent) {
    if (r.pending && !r.pending.direct && !r.pending.blank) {
      e.preventDefault()
      e.stopPropagation()
      void R.quotePending(pdf)
      return
    }
    if (R.isWebSrc(pdf)) return
    if (!own) return
    e.preventDefault()
    e.stopPropagation()
    // 还在答、没框：排在后面，发出时带上这一页（和不在答时的 ⌘↵ 一样，第 3 轮：排着发出去时没带这一页）
    if (r.running !== null) return send(r.state.page || 1)
    const text = input.trim()
    const mats = c.plain()
    const mentions = c.mentions
    c.clear()
    window.dispatchEvent(new CustomEvent(R.ASK_PAGE, { detail: { src: pdf, text, ...(mats.length ? { mats } : {}), ...(mentions.length ? { mentions } : {}) } }))
  }

  const running = r.running !== null
  const agents = useAgents(R.agentKey(pdf))
  const msgs = r.state.msgs
  /** 对话菜单「之前的对话」：点「+」收起来的那几段，新的在上；名字是那段第一问的原话 */
  const olderItems: OlderChat[] = [...(r.state.older ?? [])].reverse().map((c) => {
    const asks = c.msgs.filter((m) => m.role === 'user')
    return {
      id: c.id,
      label: asks[0]?.text.trim().split('\n')[0] || tNow('框着问的一块'),
      at: c.msgs.reduce((t, m) => Math.max(t, m.time), 0),
      asks: asks.length,
      pick: () => void R.switchChat(pdf, c.id),
      disabled: R.busy(r),
    }
  })
  const lastAi = [...msgs].reverse().find((m) => m.role === 'ai')
  /** 实心的「打开」只给最后一个能打开的（和 AI 对话里一样：一屏一颗实心按钮） */
  const lastOpen = [...msgs].reverse().find((m) => m.open && !m.change?.reverted)
  const sectionCount = r.note.sections.length
  // 问过的那几句（旁支，方向 A）：一句一个小标，数字是这一句开了几条；开着的那一句整句亮、小标强调色底
  const sides = r.state.sides ?? []
  const groups = new Map<number, ReturnType<typeof sideGroups<(typeof sides)[number]>>>()
  for (const msg of new Set(sides.map((s) => s.msg)))
    groups.set(
      msg,
      sideGroups(sides.filter((s) => s.msg === msg)),
    )
  const marks = new Map<number, Mark[]>([...groups].map(([msg, gs]) => [msg, gs.map((g) => groupMark(g, r.side.open))]))
  const open = sides.find((s) => s.id === r.side.open) ?? null
  const openGroup = open ? (groups.get(open.msg)?.find((g) => g.sides.includes(open)) ?? null) : null
  sideOpen.current = !!open
  const fol = useFollow(list, !!open)
  /** 对话目录里的旁支：问过的（和开着的那条），挂在它那一句的小标上 */
  const tocSides: TocSide[] = [...groups.values()].flat().flatMap((g) => g.sides.filter((x) => x.msgs.length || x.id === open?.id).map((x) => ({ id: x.id, name: R.sideName(x), group: g.key })))
  const asked = msgs.some((m) => m.role === 'user')
  const host = useSideHost(list, open && openGroup ? { msg: open.msg, key: openGroup.key } : null)
  /** 点小标：这一句开着的那条收起；没开着就打开这一句最后开的那条 */
  const toggleSide = (key: string) => {
    const g = [...groups.values()].flat().find((x) => x.key === key)
    if (!g) return
    if (g.sides.some((s) => s.id === r.side.open)) return R.closeSide(pdf)
    R.showSide(pdf, g.sides[g.sides.length - 1]!.id)
  }
  // 回到主对话（PDF 上框了一块、别处带进来一块、主对话发出去了一问）：旁支收起，主输入框回来
  const mainSeq = `${pendingKey}|${r.sent}|${incoming}`
  const mainSeen = useRef(mainSeq)
  useEffect(() => {
    if (mainSeen.current === mainSeq) return
    mainSeen.current = mainSeq
    if (r.side.open && (r.pending || incoming || r.sent)) R.closeSide(pdf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainSeq])
  // 刚收起的那一句：闪一下（原型 A）
  useLayoutEffect(() => {
    const f = r.side.flash
    if (!f) return
    const key = [...groups.values()].flat().find((g) => g.sides.some((s) => s.id === f.side))?.key
    if (key) flashMark(list.current, key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.side.flash?.seq])
  /** 视频那一处：右栏开着这个视频时它的标题（从圆钮、⌘J 进来还没问过时，网页标题没人记下） */
  const videoTitle = useVideoTitle(R.isWebSrc(pdf) ? pdf.slice(4) : null)
  /** 网页上问的那几处的网页标题（头上胶囊、「看得到」写它）；还没问过、只引用了时用引用时记下的（task-6cxtc 复审）；视频用视频标题 */
  const webTitle = [...r.state.threads].reverse().find((t) => t.web)?.web?.title ?? r.pending?.web?.title ?? r.webTitle ?? videoTitle
  /** 头上胶囊、空对话里写的：这段对话是哪里的 */
  const label = readLabel(pdf, webTitle)
  /** 网页那一处：「看得到」和空白提示写这一页叫什么（「2.2. 数据预处理」，不是域名、整串网址） */
  const webHead = R.isWebSrc(pdf) ? pageHead(webTitle, pdf.slice(4)) : null
  const html = /\.html?$/i.test(pdf)
  const pend = r.pending
  // 输入框顶上那一排的第一张：框好的那块（左下角「第28页」）、选着的那段、视频那一帧
  const lead: Lead | null = !pend
    ? null
    : pend.quote
      ? {
          label: pendingLabel(pend),
          quote: pend.quote,
          img: pend.image && pend.web?.t !== undefined ? vaultImg(pend.image) : null,
          alt: pend.web?.t !== undefined ? `${fmtTime(pend.web.t)} 这一帧` : '选中的这段',
          removeLabel: '不要这段了',
          onRemove: () => R.unstage(pdf, true),
        }
      : {
          label: pendingLabel(pend),
          img: pend.url ?? null,
          alt: pend.page ? `第 ${pend.page} 页框的那块` : '框的那块',
          removeLabel: '不要这块了',
          onRemove: () => R.unstage(pdf, true),
        }
  // 底行提示：框着一块时说三个键（CN-92 方向 A），改问法时说怎么发、怎么取消；平时说回车和 ⌘↵
  // 键照命令表（问这一页的键能改）
  const ask = K('ask-page')
  const hintNow = pend && !pend.direct ? (pend.blank ? `${K('enter')} 发送 · ${K('escape')} 取消这块` : `${K('enter')} 讲解一下${ask ? ` · ${ask} 引用` : ''} · ${K('escape')} 取消这块`) : undefined
  const hint = R.isWebSrc(pdf) || !ask ? `${K('enter')} 发送` : `${K('enter')} 发送 · ${ask} ${html ? '问这一屏' : '问这一页'}`

  // ---------- 记笔记开关（2026-11-24 方向 A「开关两颗」，shared/ai-note.ts） ----------
  const activeTh = r.state.threads.find((t) => t.id === r.activeThread) ?? null
  /** 在看什么：PDF 和库里的 HTML 是 pdf；网页上问的看是视频还是网页 */
  const noteKind = R.kindOf(pdf, pend ?? activeTh)
  const sw = useNoteSwitch(noteKind)
  // 网页的剪藏那篇（AI 笔记挂在它下面）换了、配了对：重画
  useTargets()
  const target = R.noteTargetNow(pdf, pend ? null : activeTh)
  const targetName = target ? titleOf(target.note) : null
  const [tip, setTipNow] = useState<NoteTipState | null>(null)
  const tipTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const showTip = (next: NoteTipState | null, ms?: number) => {
    clearTimeout(tipTimer.current)
    setTipNow(next)
    if (next && ms) tipTimer.current = setTimeout(() => setTipNow(null), ms)
  }
  useEffect(() => () => clearTimeout(tipTimer.current), [])
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null)
  const [undoing, setUndoing] = useState<ReadonlySet<number>>(new Set())
  /** 这一处「只在 AI 栏答」的（选中小条上自己加的那颗） */
  const noNoteTh = (thread: string) => !!r.state.threads.find((t) => t.id === thread)?.noNote
  /** 主对话里答好的几问（/ 命令那一轮、只在 AI 栏答的不算） */
  const answeredAis = msgs.filter((m) => m.role === 'ai' && m.text.trim() && !m.error && !isCmdTurn(m) && !noNoteTh(m.thread))
  const unnoted = answeredAis.filter((m) => !m.note)
  const noted = answeredAis.filter((m) => m.note === 'done')
  const toastErr = (e: unknown) => props.onNotice(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))

  /** 补进去：前面没记的几问按先后记进去 */
  async function backfill(ids: number[]) {
    showTip(null)
    for (const id of ids) await R.noteAsk(pdf, id)
    showTip({ ok: true, text: tNow('已补录，按提问顺序排列') }, 3000)
  }

  async function toggleMain(at: HTMLElement | null) {
    const on = !sw.main
    // 网页、视频还没配对剪藏那篇（AI 笔记记进它，剪藏去处重新设计第 9 节）：先选一篇，取消就不开
    if (on && !target && (noteKind === 'web' || noteKind === 'video') && webUrl) {
      if (!(await pickTarget(webUrl, webTitle))) return
    }
    try {
      await setNoteSwitch(noteKind, { ...sw, main: on })
    } catch (e) {
      return toastErr(e)
    }
    const name = noteName(titleOf(R.noteTargetNow(pdf, pend ? null : activeTh)?.note ?? ''), 18)
    if (on) {
      const ids = unnoted.map((m) => m.id)
      if (ids.length) showTip({ text: tNow('前 {n} 问未记录', { n: ids.length }), acts: [{ label: tNow('补录'), run: () => void backfill(ids) }, { label: tNow('仅记录新回答'), dim: true, run: () => showTip(null) }] })
      else showTip({ ok: true, text: tNow('之后的回答将记录到《{name}》', { name }) }, 3500)
    } else showTip({ text: noted.length ? tNow('之后不再记录；已记录的 {n} 问保留在《{name}》', { n: noted.length, name: noteName(name, 14) }) : tNow('之后不再记录') }, 4000)
  }

  async function toggleNoteSide() {
    try {
      await setNoteSwitch(noteKind, { ...sw, side: !sw.side })
    } catch (e) {
      return toastErr(e)
    }
    showTip({ text: !sw.side ? tNow('之后的旁支也记录，挂在对应问题下') : tNow('之后的旁支不记录') }, 3000)
  }

  /** 「记进哪篇 ▾」的菜单：PDF 只有配对那篇；网页、视频是这个网站剪藏那篇本身（能换一篇，同地址栏小牌的选择框） */
  const menuItems: NoteTargetItem[] =
    noteKind === 'pdf'
      ? [{ id: 'pair', label: targetName ?? '', sub: tNow('配对的那篇'), checked: true }]
      : [
          ...(targetName && target ? [{ id: 'self', label: targetName, sub: tNow('剪藏那篇'), checked: true, onClick: () => props.onOpen(target.note) }] : []),
          ...(webUrl ? [{ id: 'other', label: targetName ? tNow('换一篇…') : tNow('选一篇…'), onClick: () => void pickTarget(webUrl, webTitle) }] : []),
        ]
  const menuFoot =
    noteKind === 'pdf'
      ? tNow('阅读 PDF 时默认开启记笔记和旁支。更改这两个开关后，下次阅读 PDF 沿用更改后的设置。')
      : tNow('问答记入该剪藏下附属的 AI 笔记。浏览网页时默认开启记笔记和旁支；更改这两个开关后，下次沿用更改后的设置。')

  const notedOf = (m: ReadingMsg): NotedState | null => {
    if (m.note === 'writing') return { state: 'writing' }
    if (m.note === 'error') return { state: 'error', error: m.noteError ?? '' }
    if (m.note !== 'done') return null
    // 旧版记的（旧写法整段，没有 notePath）：照旧说记进了哪，不给撤回
    const to = m.notePath ? titleOf(m.notePath) : (m.noteTo?.replace(/^.*《(.*)》.*$/, '$1') ?? titleOf(r.note.path))
    return { state: 'done', to, ...(undoing.has(m.id) ? { undoing: true } : {}) }
  }
  /** 「放到第 N 页」：这一处是贴截图问的、没认出是哪一页（或照正看着的那页定的），中间正看着的不是这一页 */
  const moveOf = (m: ReadingMsg): { move?: { lost: boolean; pre?: boolean; from: number; page: number; onMove(): void } } => {
    const th = r.state.threads.find((t) => t.id === m.thread)
    const at = r.state.page
    if (!th || (th.found !== 'none' && th.found !== 'view') || at < 1 || at === th.page || m.note === 'writing' || !m.text || m.error) return {}
    // 照正看着的那页定的：只在最后一条回答下面给（翻页时前面每条都冒出一句太吵）；没定位的一直给，直到挪走
    if (th.found === 'view' && r.state.msgs.findLast((x) => x.role === 'ai')?.id !== m.id) return {}
    // 讲前置知识的（AI 标了〔前置知识〕）记进了笔记末尾「前置知识」那一节
    return { move: { lost: th.found === 'none', ...(m.pre && m.notePath ? { pre: true } : {}), from: th.page, page: at, onMove: () => void R.moveAsk(pdf, m.id, at).catch((e: unknown) => props.onNotice(String((e as Error).message ?? e))) } }
  }
  async function undoNote(id: number, side?: string) {
    setUndoing((x) => new Set(x).add(id))
    try {
      await R.unnoteAsk(pdf, id, side)
    } catch (e) {
      toastErr(e)
    } finally {
      setUndoing((x) => {
        const n = new Set(x)
        n.delete(id)
        return n
      })
    }
  }
  /** 「已记进《…》」点了：PDF 的笔记在右栏「笔记」里看；网页、视频的在中间打开那篇、定位到这一问，右栏网页不动 */
  const openNote = (m: ReadingMsg) => (m.notePath && (R.isWebSrc(pdf) || bridgeOf(m)) ? showAskIn(m.notePath, m.id) : props.onShowNote(m.thread))
  /** ⋯ 最前面那一项：记了的「从《…》拿掉」，没记的「记进《…》」（开关关着也能单记这一条） */
  const noteItemOf = (m: ReadingMsg): AbMenuItem | null => {
    if (isCmdTurn(m) || m.note === 'writing') return null
    if (m.note === 'done') return m.notePath ? { id: 'unnote', icon: 'note', label: tNow('从《{name}》移除', { name: noteName(titleOf(m.notePath), 12) }), tip: tNow('仅移除已记录的这一问（含其旁支）'), onClick: () => void undoNote(m.id) } : null
    // 课件桥问的那一处：记进课件对应的那篇（没有对应的那篇、没给「记录到笔记」这项能力的不给）
    const bt = bridgeOf(m)
    if (bt) return bt.note ? { id: 'note', icon: 'note', label: tNow('记录到《{name}》', { name: noteName(titleOf(bt.note), 12) }), tip: tNow('只把这一条记进去'), onClick: () => void R.noteAsk(pdf, m.id) } : null
    return targetName ? { id: 'note', icon: 'note', label: tNow('记录到《{name}》', { name: noteName(targetName, 12) }), tip: tNow('只把这一条记进去'), onClick: () => void R.noteAsk(pdf, m.id) } : null
  }
  /** 课件桥问的那一处（课件卡片上点「问 AI」）：note 是能记录到的那篇 */
  const bridgeOf = (m: ReadingMsg) => {
    const th = r.state.threads.find((t) => t.id === m.thread)
    return th?.bridge ? { ...th.bridge, note: th.note } : null
  }
  /**
   * 课件桥那一问的回答下面那排（原型 proto/app.html）：没记是「记录到笔记」，记了换成「✓ 已记录到《…》」（点了在那篇里定位到这一问）；
   * 记着的时候、出错时照旧是下面那行（正在记进笔记…、为什么没记上）
   */
  const noteActOf = (m: ReadingMsg): AbAct | null => {
    const bt = m.role === 'ai' && !m.error && m.text.trim() ? bridgeOf(m) : null
    if (!bt?.note) return null
    if (m.note === 'done' && m.notePath) return { id: 'noted', icon: 'pass', label: tNow('已记录到《{name}》', { name: titleOf(m.notePath) }), tip: tNow('在笔记中查看'), onClick: () => openNote(m) }
    return m.note ? null : { id: 'note', icon: 'note', label: tNow('记录到笔记'), tip: tNow('记录到《{name}》第 {n} 步那一节', { name: titleOf(bt.note), n: bt.n }), onClick: () => void R.noteAsk(pdf, m.id) }
  }
  /** 开着的那条旁支记不记：单拨过照它，没拨过跟「旁支」开关 */
  const openSideOn = open ? (open.note ?? sw.side) : false

  // 「看得到」那一行：最左一句是这份 PDF / HTML / 网页 / 视频，右边全文、记入、笔记几轮、这次带上的网页
  const page = r.seePage || r.state.page
  const seeMain: SeenItem = R.isWebSrc(pdf)
    ? here === 'video'
      ? { key: 'page', icon: 'device-camera-video', label: webHead ?? '', full: tNow('视频 · {name}', { name: webHead ?? '' }) }
      : { key: 'page', icon: 'globe', label: webHead ?? '', full: tNow('网页 · {name}', { name: webHead ?? '' }) }
    : html
      ? { key: 'page', icon: 'file-code', label: stemOf(pdf), full: `${stemOf(pdf)}.html` }
      : {
          key: 'page',
          icon: 'file-pdf',
          label: stemOf(pdf),
          tail: ` · ${r.pages ? tNow('第 {p} / {n} 页', { p: page, n: r.pages }) : tNow('第 {p} 页', { p: page })}`,
          full: `${stemOf(pdf)}.pdf · ${r.pages ? tNow('第 {p} / {n} 页', { p: page, n: r.pages }) : tNow('第 {p} 页', { p: page })}`,
        }
  const recOn = sw.main && !!targetName && !!target
  const follow = useFollowActs(props.nav)
  const seeItems: SeenItem[] = [
    ...(r.pages > 0
      ? [
          r.readN < r.pages
            ? { key: 'read', icon: 'loading', spin: true, label: `${r.readN} / ${r.pages}`, full: tNow('全文 · {a} / {n} 页', { a: r.readN, n: r.pages }) }
            : { key: 'read', icon: 'check', tone: 'ok' as const, label: tNow('全文'), full: tNow('全文 · {n} 页', { n: r.pages }) },
        ]
      : []),
    // 开着「记笔记」、定了记进哪篇：「记入」那颗，点了打开那篇（PDF 开右栏「笔记」）
    ...(recOn ? [recItem(tNow, { target: targetName!, side: sw.side, onOpen: () => (noteKind === 'pdf' ? props.onShowNotes() : props.onOpen(target!.note)) })] : []),
    // 记入那颗在时不再单列「笔记几轮」
    ...(!R.isWebSrc(pdf) && sectionCount > 0 && !recOn ? [{ key: 'notes', icon: 'note', label: String(sectionCount), full: tNow('笔记 · {n} 轮', { n: sectionCount }) }] : []),
    ...(!R.isWebSrc(pdf) && r.pending?.web && /^https?:/i.test(r.pending.web.url) ? [{ key: 'web', icon: 'globe', full: tNow('网页 · {name}', { name: r.pending.web.title }) }] : []),
  ]

  return (
    <aside className="right aicell reading-ai ai" aria-label="边读边问 AI" hidden={props.hidden}>
      <AiHead place={{ key: readKey(pdf), label }} nav={props.nav} newTip="新对话：现在这段收进对话菜单，能切回；笔记都留着" newDisabled={R.busy(r)} onNew={() => void R.newChat(pdf)} older={props.nav.away ? undefined : olderItems} />
      {/* 看得到（2026-11-27 方案 2，@cn/ai-chat SeenStrip）：这份 PDF · 第几页 / 共几页 | ✓ 全文 | 记入 | 笔记几轮。
          读 PDF 这一套的对话每一问都落在这份的某一页上，换到别的页留着它时也照旧写这份（AI 下一问看的就是它）；⌄ 单子里「切换到《Y》的 AI ⌥⌘J」 */}
      <SeenStrip testid="reading-sees" {...(props.nav.away ? {} : { lead: tNow('当前') })} main={seeMain} items={seeItems} actions={follow} />
      {/* 对话目录（task-3e53q「三、b」）：问过一问就在右边贴边出一列短横线 */}
      {/* 回答里的图「保存到库」「在中间打开」存在记笔记记进的那篇旁边（task-009pm）；还没定是哪篇的进「AI 图」 */}
      <FigNote.Provider value={target?.note ?? null}>
      <div className={'msgs-box' + (asked ? ' toc' : '')}>
      <div
        className={'msgs' + (msgs.length === 0 ? ' greeting' : '')}
        ref={list}
        // 回答里光写页码的「第 4 页」是这份 PDF 的：和别的引用一样点一下出卡（那页缩略图）、⌘点翻过去（cite.tsx 认 data-cite-pdf，task-3e53q 已定 1）
        data-cite-pdf={/\.pdf$/i.test(pdf) ? pdf : undefined}
        onClick={(e) => {
          // HTML 上问的「第 N 屏」照旧点了就翻（cite.tsx 只接 PDF 的）
          const a = (e.target as Element).closest<HTMLElement>('a.pg[data-page]')
          if (a && !/\.pdf$/i.test(pdf)) R.jumpTo(pdf, Number(a.dataset.page))
          // 问过的那句后面的小标：切到那条旁支，开着的那条再点是关掉
          const b = (e.target as Element).closest<HTMLElement>('.badge[data-side]')
          if (b) toggleSide(b.dataset.side!)
        }}
        onKeyDown={(e) => {
          const b = (e.target as Element).closest<HTMLElement>('.badge[data-side]')
          if (b && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            toggleSide(b.dataset.side!)
          }
        }}
      >
        {/* 空对话和别处同一个样子（task-0tgz2 打招呼）：怎么框一块问写在那一句和输入框的占位字里；「问这一页」在输入框上面那一排 */}
        {msgs.length === 0 && <Greeting engine={engine} ask={webHead ? webAsk(webHead) : readAsk(label)} />}
        {msgs.map((m, i) => {
          const prev = msgs[i - 1]
          const startsThread = m.role === 'user' && (!prev || prev.thread !== m.thread || (prev.role === 'ai' && m.time - prev.time > 10 * 60_000))
          return (
            <Msg
              place={replyPlace}
              pdf={pdf}
              conv={`reading:${pdf}`}
              chatKey={readKey(pdf)}
              key={m.id}
              m={m}
              sep={startsThread ? `${Date.now() - m.time < 10 * 60_000 ? '现在' : stamp(m.time)}${m.page ? ` · 第 ${m.page} 页` : ''}` : null}
              flash={flashMsg === m.thread && startsThread}
              last={m === lastAi && !running}
              primary={m === lastOpen}
              running={running && m.id === r.running}
              // 选中的那段只挂在选它的那一问上（task-wejy8）：同一处隔了 10 分钟再问，头上照旧写时间和页，不再挂那段
              quote={startsThread && !msgs.slice(0, i).some((x) => x.thread === m.thread && x.role === 'user') ? r.state.threads.find((t) => t.id === m.thread)?.quote : undefined}
              onAgain={(t) => {
                setInput('')
                // / 命令那一轮的「再问一次」：再跑一次这条命令，不是把「/命令名」当一句话问 AI
                if (isCmdTurn(m) && rerun(t)) return
                void R.send(pdf, t)
              }}
              onRephrase={(t) => {
                setInput(t)
                focusSoon(() => box.current)
              }}
              onOpen={props.onOpen}
              onOpenDiff={props.onOpenDiff}
              ask={m.role === 'ai' && prev?.role === 'user' ? prev.text : undefined}
              busy={running}
              marks={marks.get(m.id)}
              engine={{ id: m.engine ?? engine, label: engines.find((e) => e.id === (m.engine ?? engine))?.label }}
              onShowNote={() => props.onShowNote(m.thread)}
              {...(R.isWebSrc(pdf) || bridgeOf(m)
                ? {}
                : {
                    onShowNotes: () => {
                      props.onShowNotes()
                      R.focusSection(pdf, m.thread)
                    },
                  })}
              onRevert={() => void R.revertChange(pdf, m.id).catch((e: unknown) => props.onNotice(String((e as Error).message ?? e)))}
              onViz={() => void R.makeViz(pdf, m.id)}
              onOpenHtml={props.onOpenHtml}
              // 课件桥那一问记好了的写在那排里（noteActOf），不再多一行
              noted={m.role === 'ai' && !(m.note === 'done' && m.notePath && bridgeOf(m)) ? notedOf(m) : null}
              {...(m.notePath ? { onUndoNote: () => void undoNote(m.id), onOpenNote: () => openNote(m) } : m.note === 'done' ? { onOpenNote: () => openNote(m) } : {})}
              noteItem={m.role === 'ai' ? noteItemOf(m) : null}
              noteAct={noteActOf(m)}
              bridged={!!bridgeOf(m)}
              {...(m.role === 'ai' ? moveOf(m) : {})}
            />
          )
        })}
      </div>
      {asked && <ChatToc list={list} sides={tocSides} openSide={open?.id ?? null} onSide={(id) => R.showSide(pdf, id)} />}
      <NewBelow f={fol} />
      </div>
      </FigNote.Provider>
      {/* 回答里选中一句（CN-90 方向 A）：选区下方的小框，上面一格先打问题，下面「引用 ⌘↵」（⇧⌘L 也行；输入框顶上那一排的一块，来源「AI的回答 · 第28页」）、「问这句 ↵」（下格开旁支） */}
      <AskBox
        list={list}
        active={!props.hidden}
        onQuote={(text, src) => c.add({ kind: 'quote', text, src })}
        onAsk={(at, question) => void R.openSide(pdf, at, question)}
      />
      {/* 开着的那条旁支：就在被问那句所在的那一段下面（方向 A「就地展开」，task-4edsc） */}
      {host &&
        open &&
        openGroup &&
        createPortal(
          <SideInline
            side={{ id: open.id, quote: open.quote, name: R.sideName(open), msgs: open.msgs }}
            group={openGroup.sides.map((s) => ({ id: s.id, name: R.sideName(s) }))}
            running={r.sideRunning[open.id] !== undefined}
            record={recordOf(targetName, openSideOn)}
            noteTag={{ on: openSideOn, onToggle: () => void R.setSideNote(pdf, open.id, !openSideOn).catch(toastErr) }}
            noted={(id) => {
              const sm = open.msgs.find((x) => x.id === id)
              const st = sm ? notedOf(sm) : null
              return sm && st ? <NotedLine s={st} testId="side-noted" {...(sm.notePath ? { onUndo: () => void undoNote(id, open.id), onOpen: () => openNote(sm) } : {})} /> : null
            }}
            conv={`reading:${pdf}`}
            picks={cp.picks}
            {...(R.isWebSrc(pdf)
              ? {}
              : {
                  onNote: () => {
                    props.onShowNotes()
                    R.focusSide(pdf, open.thread, open.quote)
                  },
                })}
            place={replyPlace}
            link={{ key: readKey(pdf), msg: open.msg }}
            onSend={(text, mats, mentions) => void R.sendSide(pdf, open.id, text, mats, mentions)}
            onStop={() => R.stopSide(pdf, open.id)}
            // 旁支在答时的两种发法（task-irkps，同主对话）：排着的跟着这条旁支
            ways={{
              only: onlyQueue,
              images: steerImages,
              noImages: !onlyQueue && !steerImages ? engineLabel : null,
              queued: (r.sideQueued[open.id] ?? []).map((q) => ({ text: q.text, mats: q.mats ?? [] })),
              onQueue: (text, mats, mentions) => void R.sendSide(pdf, open.id, text, mats, mentions, 'queue'),
              onNow: onlyQueue ? null : (i) => void R.sendSideQueuedNow(pdf, open.id, i),
              onUndo: (i) => {
                const q = R.dropSideQueued(pdf, open.id, i)
                return q ? { text: q.text, mats: q.mats ?? [] } : null
              },
              takeBack: () => R.takeSideBack(pdf, open.id).map((q) => ({ text: q.text, mats: q.mats ?? [] })),
            }}
            onClose={() => R.closeSide(pdf)}
            onNew={() => void R.newSideOn(pdf, open.id)}
            onSwitch={(id) => R.showSide(pdf, id)}
            onPut={(text) => {
              // 直接进主对话的输入框（不走「外面带进来的」那条路：那条会把旁支收起）；旁支照旧开着（原型 A）
              c.add({ kind: 'quote', text, src: `旁支 · ${R.sideName(open)}` })
              props.onNotice(tNow('已插入主对话输入框，未发送'))
            }}
            menu={{
              title: R.isWebSrc(pdf) ? '这个网页的旁支' : /\.html?$/i.test(pdf) ? '这一份 HTML 的旁支' : '这一份 PDF 的旁支',
              all: sides
                .filter((s) => s.msgs.length || s.id === open.id)
                .map((s) => {
                  const page = r.state.threads.find((t) => t.id === s.thread)?.page ?? 0
                  return { id: s.id, name: R.sideName(s), right: `${page > 0 ? `第 ${page} 页 · ` : ''}${R.sideAsks(s)} 问` }
                }),
              onRename: (name) => R.renameSide(pdf, open.id, name),
              onDelete: () => R.deleteSide(pdf, open.id),
            }}
            onNotice={props.onNotice}
            takeFocus={R.takeSideFocus}
            onGrow={() => revealSide(list.current, host, openGroup.key)}
            omniWhere={tNow('收起旁支后在输入框下方更改')}
          />,
          host,
        )}
      {/* 输入框上面那一排（和 AI 对话同一个）：读 PDF 是「问这一页」（⌘↵ 同一件事），HTML 是「问这一屏」；框着一块、打了字、发了第一问都收起 */}
      {msgs.length === 0 && !input && !c.mats.length && !r.pending && !R.isWebSrc(pdf) && !props.nav.away && (
        <QuickRow
          items={[{ text: html ? '问这一屏' : '问这一页', engine, go: () => window.dispatchEvent(new CustomEvent(R.ASK_PAGE, { detail: { src: pdf, text: html ? '给我讲解一下这一屏' : '给我讲解一下这一页' } })) }]}
        />
      )}
      {tip && !open && <NoteTip tip={tip} />}
      {menuAt && <NoteTargetMenu anchor={menuAt} items={menuItems} foot={menuFoot} onClose={() => setMenuAt(null)} />}
      <AiInput
        c={c}
        className="reading-in"
        placeholder={pend?.web?.t !== undefined ? `接着问${fmtTime(pend.web.t)}这一帧…` : pend?.blank ? '打你自己的问法…' : `跟${engineLabel}说，${R.isWebSrc(pdf) ? '在网页上按住 ⌘ 框一块' : '在左边框一块'}就能问`}
        hint={hint}
        hintNow={hintNow}
        lead={lead}
        picks={cp.picks}
        // 开着旁支时缩成一行灰字（方向 A：不和旁支的输入框摞着），点它收起旁支、回到这里；全能模式那行一起藏起来
        slim={open ? { onWake: () => R.closeSide(pdf) } : null}
        omni={open ? null : cp.omni}
        note={open || props.nav.away ? null : { main: sw.main, side: sw.side, target: targetName, onMain: () => void toggleMain(document.querySelector<HTMLElement>('.reading-ai [data-testid="ai-note-main"]')), onSide: () => void toggleNoteSide(), onTarget: (at) => setMenuAt((x) => (x ? null : at)) }}
        running={running}
        sendDisabled={!input.trim() && !c.mats.length}
        own={own}
        onSend={() => send()}
        onStop={() => R.stop(pdf)}
        // 框着一块时只能排队（这块要跟着那一问发，插不进正在答的那一问）：顶上一行写「↵ 排队」
        queue={{ onQueue: () => void send(undefined, 'queue'), only: onlyQueue, ...(r.pending ? { queueOnly: true } : {}), noImages: !onlyQueue && !steerImages ? engineLabel : null }}
        onNotice={props.onNotice}
        // @ 候选用宿主那一份（同右栏 AI）；/ 菜单开着时没有
        at={sl.open ? null : undefined}
        list={list}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (sl.onKey(e)) return
          if (e.key === 'Enter' && !e.shiftKey && !e.metaKey) {
            e.preventDefault()
            send()
          } else if (isKey(e, 'ask-page')) cmdEnter(e)
          else if (e.key === 'Escape') {
            e.preventDefault()
            // 框着一块、输入框里只有预填的字或空着：连图一起取消（CN-97）；打了自己的字：先离开输入框（再按 esc 在 PDF 上取消这块）
            if (r.pending && !own) R.unstage(pdf)
            box.current?.blur()
          }
        }}
        children={sl.menu}
        // 输入框正上方：这份对话派出去的子 Agent（task-wejy8）；没有就不出。重新运行：照原来的话再问主 Agent 一次（答着时排队）
        agents={
          agents.length > 0 && !open ? (
            <SubAgentBar
              agents={agents}
              onStop={(id) => void window.cn.aiAgentStop(R.agentKey(pdf), id)}
              onRerun={(id) =>
                void window.cn.aiAgentRerun(R.agentKey(pdf), id).then((text) => {
                  if (text) void R.send(pdf, text)
                })
              }
              onOpen={props.onOpen}
              canOpen={(p) => !p.startsWith('/')}
              onClear={() => void window.cn.aiAgentsClear(R.agentKey(pdf))}
            />
          ) : null
        }
        above={
          // 框着一块时排在最前的那一问轮到时带上那块（store.sendQueued），和带图的一样只能排队、不给「立即发送」
          // 排着的几问自己占一整块（在那一排下面、字上面），附图再多也不挤它（第 3 轮美学）；和 AI 对话同一个（@cn/ai-chat queued.tsx）
          <QueuedAsks items={r.queued.map((q, i) => ({ text: q.text, ...(q.page ? { page: q.page } : {}), ...(!midSendable(q.mats ?? [], steerImages) || q.page || (i === 0 && r.pending) ? { fixed: true } : {}) }))} onCancel={(i) => R.cancelQueued(pdf, i)} onNow={running && !onlyQueue ? (i) => void R.sendQueuedNow(pdf, i) : null} testid="reading-queued" />
        }
      />
    </aside>
  )
}

function Msg(p: {
  m: ReadingMsg
  /** 这份 PDF（「已记住」撤销时改这条消息） */
  pdf: string
  /** 回答下面那排这一处（快捷回复按它排，存成快捷回复勾上它） */
  place: ReplyPlace
  /** 回答里认名字时「不是这篇」记在哪段对话上（task-3e53q） */
  conv: string
  /** 这段对话的键（插进文档那块链回这里、右键插进文档） */
  chatKey: string
  sep: string | null
  flash: boolean
  last: boolean
  /** 「打开」用实心的 */
  primary: boolean
  running: boolean
  quote?: string
  onAgain(text: string): void
  onRephrase(text: string): void
  onOpen(path: string): void
  onOpenDiff(src: DiffSource, title: string): void
  /** 这条回答问的是什么（出错时「再问一次」「换个问法」用） */
  ask?: string
  busy: boolean
  engine: { id: string; label?: string }
  onShowNote(): void
  /** 回答 ⋯ 里「在笔记里看」：笔记标签打开、滚到这一轮（读 PDF、HTML 有，网页没有） */
  onShowNotes?(): void
  /** 撤回这一问 AI 改的文件（反向提交） */
  onRevert(): void
  onViz(): void
  onOpenHtml(path: string): void
  /** 这条回答里问过的那几句（旁支）：虚线 + 小标 */
  marks?: Mark[]
  /** 记进笔记那一行（在记、记进了哪、没记成）；没记是 null */
  noted: NotedState | null
  onUndoNote?(): void
  onOpenNote?(): void
  /** ⋯ 最前面：记进《…》/ 从《…》拿掉 */
  noteItem: AbMenuItem | null
  /** 课件桥那一问：「记录到笔记」露在那排里 */
  noteAct?: AbAct | null
  /** 课件桥问的（读的是课件那一步，不是第几页） */
  bridged?: boolean
  /** 贴截图问的、没认出是哪一页（或照正看着的那页定的）：「放到第 N 页」挪到中间正看着的那页（0.5.9） */
  move?: { lost: boolean; pre?: boolean; from: number; page: number; onMove(): void }
}) {
  const { m } = p
  const cmd = isCmdTurn(m)
  // Claude Code 没登录、没装（首次问AI引导登录）：换成引导卡，登好接着问这一句
  const code = m.error && p.engine.id === 'claude' && p.ask ? aiErrorCode(m.error) : null
  const login = code === 'not-logged-in' ? 'login' : code === 'not-installed' ? 'install' : code === 'broken' ? 'repair' : null
  const proposal = useProposal(m.proposal ?? null)
  // 问过的那几句：答完以后在画好的字上划虚线、插小标（@cn/ai-chat 的 Marked）；字、认出来的链接一变先退再划，正文整块不换（task-s7umc）
  const citeWatch = useCiteWatch(p.conv)
  return (
    <>
      {p.sep && <div className="daysep">{p.sep}</div>}
      {m.role === 'user' ? (
        <UserTurn
          text={m.text}
          {...(m.mats ? { mats: m.mats } : {})}
          {...(m.mentions ? { mentions: m.mentions } : {})}
          // 框的那块（或整页）：放在这一问的气泡最上面
          image={m.image ? { src: vaultImg(m.image), alt: m.page ? `第 ${m.page} 页框的那块` : '框的那块' } : null}
          // 以前粘贴的图（没有材料那时候）照旧画在气泡上面；带材料的图在气泡里那一排列表里
          {...(m.pasted ? { pasted: m.pasted } : {})}
          {...(p.quote ? { quote: p.quote } : {})}
          tocLabel={tocLabel(m)}
          {...(p.sep ? { thread: m.thread } : {})}
          flash={p.flash}
          onContextMenu={(e) => onMessageMenu(e, m.text, { user: p.place })}
          // 你发的那句下面悬停出「拷贝 · 存成快捷回复」（task-eavzx）
          acts={<UserMsgActs text={m.text} place={p.place} />}
        />
      ) : (
        <AnswerTurn
          msg={m.id}
          src={m.page ? `AI 的回答 · 第 ${m.page} 页` : 'AI 的回答'}
          testId="reading-msg"
          onContextMenu={(e) => m.text && onMessageMenu(e, withoutVizMark(m.text).text, { ...(m.by ? { by: m.by } : {}), key: p.chatKey, msg: m.id, ask: (note) => R.insertLines(p.pdf, m.id, note) })}
          // 出错的那条不写「✓ 读了第几页」：没答出来，下面红字说为什么
          head={m.text && !m.error && m.read ? { read: m.read, ok: m.page !== 0 || !!p.bridged, ...(m.by ? { by: m.by } : {}) } : null}
          // 这一问带了自己的什么（「指令 N · 记忆 N」，点开看；以前存的单子也只留自己的，ownUsed）、AI 记下的（「已记住：…… 撤销 · 管理」）：和 AI 对话同一份（@cn/ai-chat used.tsx）
          used={m.text && !m.error && m.used ? ownUsed(m.used.rows) : null}
          onUsed={openUsed}
          remembered={m.remembered ?? null}
          onRememberedUndo={(rid) => void R.undoRemembered(p.pdf, m.id, rid)}
          onRememberedManage={() => openUsed('memory')}
          // AI 动手的每一步（DESIGN.v3 2.3）：在做转圈、做完绿勾、出错红叉跟原因；全能模式下它自己跑命令、写文件也写成人话
          {...(m.steps ? { steps: m.steps } : {})}
          {...(m.mids ? { mids: m.mids } : {})}
          thinking={!m.text && !m.error && !m.cant && !m.steps?.length ? '正在想…' : null}
          {...(m.text ? { text: m.text } : {})}
          conv={p.conv}
          marks={p.running ? null : p.marks}
          watch={[touchedOf(m.steps).join('\n'), ...citeWatch]}
        >
          {m.cant && <AiError raw={m.cant} own />}
          {m.error &&
            (login ? (
              <LoginCard mode={login} live={p.last} onSwitch={openEnginePick} onDone={() => p.ask && p.onAgain(p.ask)} />
            ) : (
              <AiError raw={m.error} engine={p.engine} {...(p.ask && !p.busy ? { onRetry: () => p.onAgain(p.ask!), onRephrase: () => p.onRephrase(p.ask!) } : {})} />
            ))}
          {/* / 命令的结果（task-69r0v，照 AI 对话里命令结果的样子）：写进去的那一篇「打开」、先给你看的「看改动 ……… 不要 · 收下」（收不收那一套，task-eavzx；
              中间对比标签底下已有实心的，这颗描边），下面是改动块和撤回 */}
          {cmd && proposal && (
            <ChangeBar
              testId="reading-change-bar"
              view={{ label: tNow('查看改动'), onClick: () => p.onOpenDiff({ kind: 'proposal', id: proposal.id }, `${proposal.title} · /${proposal.name} 改的`) }}
              reject={{ label: tNow('丢掉'), onClick: proposal.drop }}
              // 少了整节、命令没说要删（task-1l29q）：同中间底下那一条，叫「照样收下」
              accept={{ label: proposal.warn ? tNow('仍然收下') : tNow('收下'), onClick: () => void proposal.take() }}
            />
          )}
          {cmd && m.open && !m.change?.reverted && !m.error && !m.cant && (
            <div className="acts">
              <button className={'btn btn-sm' + (p.primary ? ' btn-primary' : '')} onClick={() => p.onOpen(m.open!.path)}>
                打开
              </button>
            </div>
          )}
          {/* 回答下面那排（task-eavzx）：左边拷贝 · 插进文档（中间是 PDF、网页时变淡）· ⋯（存进收件箱、在笔记里看、拷贝为 Markdown），
              右边快捷回复（默认还是不懂 · 换个方式讲，读 PDF 再加做个可视化：只在 AI 觉得适合画图、还没做时给）；
              最后一条一直露，之前的悬停才露（同 AI 对话）。快捷回复发出去和自己打字一样，后台记笔记照旧靠「还是不懂」「换个方式讲」认 */}
          {!cmd && m.text && !m.error && !p.running && (
            <AnswerRow
              md={withoutVizMark(m.text).text}
              {...(m.by ? { by: m.by } : {})}
              chatKey={p.chatKey}
              msg={m.id}
              ask={(note) => R.insertLines(p.pdf, m.id, note)}
              last={p.last}
              host={{
                place: p.place,
                busy: p.busy,
                send: p.onAgain,
                ...(m.vizOk && !m.viz ? { viz: p.onViz } : {}),
                vars: () => ({ question: p.ask ?? '', ...(m.page ? { page: String(m.page) } : {}) }),
              }}
              menu={p.onShowNotes ? [{ id: 'note', icon: 'note', label: tNow('在笔记中查看'), onClick: p.onShowNotes }] : []}
              noteItem={p.noteItem}
              {...(p.noteAct ? { noteAct: p.noteAct } : {})}
              testId="reading-ans-acts"
            />
          )}
          {p.noted && <NotedLine s={p.noted} {...(p.onUndoNote ? { onUndo: p.onUndoNote } : {})} {...(p.onOpenNote ? { onOpen: p.onOpenNote } : {})} />}
          {p.move && (
            <div className="noted move" data-testid="reading-move">
              <span>{p.move.pre ? tNow('记在「前置知识」里') : p.move.lost ? tNow('记在「没定位的问答」里') : tNow('照正看着的第 {n} 页记的', { n: p.move.from })}</span>
              <span className="go">
                <span aria-hidden="true">·</span>
                <button className="lnk" onClick={p.move.onMove}>
                  {tNow('移到第 {n} 页', { n: p.move.page })}
                </button>
              </span>
            </div>
          )}
          {m.change && <ChangeBlock change={m.change} onRevert={p.onRevert} onOpen={p.onOpen} />}
          {m.warn && <div className="noted err">{m.warn}</div>}
          {/* 这一问写进笔记的链接库里找不到（task-r79us）：和 AI 对话回答下面那一行同一个样子 */}
          {m.alert && (
            <div className="aiwarn" role="status" data-testid="ai-alert">
              <Codicon name="warning" size={12} className="ic" />
              <span>{m.alert}</span>
            </div>
          )}
          {m.viz?.state === 'making' && (
            <div className="vizpill" role="status">
              <Codicon name="loading" size={14} className="spin" />
              后台在做可视化 · 好了会挂进笔记，可以接着问
            </div>
          )}
          {m.viz?.state === 'done' && (
            <div className="vizpill done">
              <Codicon name="preview" size={14} />
              <span className="truncate">已生成可视化：{m.viz.path.split('/').pop()}</span>
              <button className="btn btn-xs btn-primary" onClick={() => p.onOpenHtml((m.viz as { path: string }).path)}>
                打开
              </button>
            </div>
          )}
          {m.viz?.state === 'error' && (
            <div className="noted err">
              没做成可视化：{m.viz.error}
              <button className="lnk" onClick={p.onViz}>
                再试一次
              </button>
            </div>
          )}
        </AnswerTurn>
      )}
    </>
  )
}
