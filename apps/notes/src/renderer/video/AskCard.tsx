/**
 * 框一块问的问框（task-sta8n 方向 A，原型 /private/tmp/canvas-notes-webbar/proto.html#dir=a 的 .ask；和旁支 A「就地展开」同一套：
 * 圆角 12、--pop 底、--shadow-up，回答左边 2px 强调色竖线）。2026-12-09 用户选设计页做法 1「放到视频左边吧」（task-h89x0，原型 relay-from-dage/问框和截图/问框设计/proto.html）：
 * 放在网页栏靠中间栏那一边、宽 480、上沿对齐视频上沿、尖角对着框的中间，不盖视频，问出去长到网页栏底；旁边放不下退回视频下面（ask-place.ts）。
 * 头：框住那块的小图 96 × 54（左下角时间小牌）、「问框住的这一块」（问过以后压成一行：小图 64 × 36、标题就是问的那句，第一问不再重复气泡）、「00:06 这一帧 ·」和默认勾上的「带上前后字幕」，右边「×」（以前还有一颗「重框」，图标和「占满」一样、当放大点了问框就没了，也和视频那一行的「框一块问」重复：2026-11-25 拿掉，重框用「框一块问」）；
 * 建议四颗（两颗固定、两颗小活现想）；多行输入（默认 3 行、最多 10 行再滚），底下谁来答 · 模型 · effort（ai-picker.tsx，看不了图的灰着写「看不了图」）、发送；
 * 最底下「记进《…》▾」能换（这个视频记住）、「esc 关掉」。问出去回答就在问框里长出来，下面是回答下面那排（task-eavzx）：
 * 拷贝 · 插进文档 · ⋯（到 AI 对话里接着聊、存进收件箱、拷贝为 Markdown）｜ 快捷回复（默认还是不懂 · 换个方式讲）；
 * 「接着问」去掉了（问框下面就是输入框）。没答出来是 再问一次 · 换个问法 · 换一家 那排。
 * 回答那块（.ak-an，data-side-host="video-ask"）留给旁支（task-4edsc）：选一句岔开问挂在那一段下面；开着旁支时旁支的输入框和「记到哪」
 * 钉在问框底部（主输入框那一行让给它，收起旁支再回来；task-5yp97 选法 2）。
 */
import { Codicon } from '@cn/design'
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EngineInfo } from '../../shared/agent'
import { fitPick, pickLabel, resolvePick } from '@cn/ai-engines/shared'
import { titleOf as titleOfPath } from '../../shared/layout'
import { fmtTime, watchUrl } from '../../shared/video'
import { AiPicker, engineFamily, type Family } from '@cn/ai-chat/ai-picker'
import { RunBar, useAt, useComposer } from '@cn/ai-chat/composer'
import { QueuedAsks } from '@cn/ai-chat/queued'
import { AiIcon } from '../engine-logo'
import { composing } from '../ime'
import { useKeys } from '../keys'
import { Markdown } from '../md-render'
import { closeFileSide, SideText, type Spot, useFileSideHost, useFileText } from '../side/file-side'
import { useDismiss } from '@cn/design/dismiss'
import { destNow } from './actions'
import { ClipMenu } from '../web/ClipMenu'
import { useTargets } from '../web-notes/target'
import { askCardNow, askCardQuestion, canAsk, type AskCardState, findAskBlock, chatInAiTab, closeAskCard, dropFailedTurn, goToSaved, setAskCtx, stopAskCard, useAskCard, type VisionPick } from './ask-card'
import { AnswerRow } from '../answer-row'
import { FigNote } from '../ai-fig'
import { videoParentNow } from './note-parent'
import { askPlace, type Place } from './ask-place'
import { AiError } from '@cn/ai-chat/ai-error'
import { t as tNow } from '../../shared/i18n'
import { centerNow, useTick, videoHost, videoStateOf } from './store'
import { useNoteSwitch } from '../ai-note-switch'
import { hideToolMarkup } from '../../shared/tool-markup'
import './ask-card.css'
import { ipcOn } from '../crash/ipc'
import { focusSoon, handKeys } from '../focus-hold'

/** 最近一次进出全屏的时间（网页全屏是宿主的 <webview> 全屏，宿主也收得到 fullscreenchange） */
let lastFullscreenChange = -Infinity
document.addEventListener('fullscreenchange', () => (lastFullscreenChange = performance.now()))

/** 两颗固定的建议（另两颗小活看那一帧和字幕现想，排在它俩中间，同原型） */
const FIXED = ['讲解这一块', '换个说法讲'] as const

const PICK_KEY = 'cn.videoAskPick'

/** 问框底下选的模型、effort：记在本机；没选过用设置 › AI「看图问」那一行（看图问只有 Claude Code） */
function useVisionPick(): { engines: EngineInfo[]; pick: VisionPick | null; set(p: VisionPick): void } {
  const [engines, setEngines] = useState<EngineInfo[]>([])
  const [base, setBase] = useState<VisionPick | null>(null)
  const [own, setOwn] = useState<VisionPick | null>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? 'null') as VisionPick | null
      return v && typeof v.model === 'string' ? v : null
    } catch {
      return null
    }
  })
  useEffect(() => {
    let live = true
    const load = () =>
      void window.cn.aiPrefs().then((v) => {
        if (!live) return
        setEngines(v.engines)
        const p = resolvePick(v.prefs, 'vision')
        setBase({ model: p.model ?? '', ...(p.effort ? { effort: p.effort } : {}) })
      })
    load()
    const off = ipcOn(window.cn.onAiPrefsChanged, 'cn.onAiPrefsChanged')(load)
    return () => {
      live = false
      off()
    }
  }, [])
  const want = own ?? base
  const models = engines.find((e) => e.id === 'claude')?.models ?? []
  const fit = want ? fitPick('claude', models, want) : null
  const pick = fit ? { model: fit.model ?? '', ...(fit.effort ? { effort: fit.effort } : {}) } : null
  return {
    engines,
    pick,
    set(p) {
      setOwn(p)
      try {
        localStorage.setItem(PICK_KEY, JSON.stringify(p))
      } catch {
        // 存不下只是下次不记得
      }
    },
  }
}

export function AskCard({ wcId, pageUrl }: { wcId: number; pageUrl: string }) {
  const c = useAskCard()
  if (!c || c.wcId !== wcId) return null
  return <Card key={c.seq} c={c} pageUrl={pageUrl} />
}

function Card({ c, pageUrl }: { c: AskCardState; pageUrl: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  // 输入框的字和 @ 点名的文档：和 AI 输入框同一套（@cn/ai-chat 的 useComposer、useAt），打 @ 弹同一份笔记列表
  const box = useComposer((text) => centerNow()?.notice(text))
  const input = box.ta
  const q = box.text
  const setQ = (v: string | ((x: string) => string)) => box.setText(v)
  const inBox = useRef<HTMLDivElement>(null)
  const at = useAt(box, undefined, inBox)
  const [destOpen, setDestOpen] = useState(false)
  const vision = useVisionPick()
  /** 写在问框里的键照命令表（esc、回车、换行这类固定的也从那里取） */
  const K = useKeys()
  const st = videoStateOf(c.wcId)
  const destBtn = useRef<HTMLButtonElement>(null)
  useTargets()
  const answered = c.turns.length > 0
  const pos = usePlace(ref, c, answered)
  const asking = c.turns.some((t) => t.state === 'wait')
  const time = fmtTime(c.t ?? 0)

  // 打开时光标进输入框（打字就是问这一块）：摆好位置（看得见）的那一下就给，问框一露出来就能打字、回车
  const focused = useRef(false)
  useLayoutEffect(() => {
    if (!pos || focused.current) return
    focused.current = true
    handKeys(input.current)
  }, [pos])
  // 回答长出来时跟着往下走，这一问（问的那句）顶到上沿就停住：长回答从头读得到；答的时候自己滚过就不再跟，下一问再跟
  const follow = useRef({ n: -1, off: false, set: 0 })
  useLayoutEffect(() => {
    const b = body.current
    const last = b?.lastElementChild
    if (!b || !last) return
    const f = follow.current
    if (f.n !== c.turns.length) Object.assign(f, { n: c.turns.length, off: false })
    if (f.off) return
    b.scrollTop = last.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - 4
    f.set = b.scrollTop
  }, [c.turns])
  // 回答区下面还有字：下沿渐隐 28（原型「读不完时下沿渐隐」），滚到底就不隐
  const more = () => {
    const b = body.current
    b?.classList.toggle('more', b.scrollTop + b.clientHeight < b.scrollHeight - 2)
  }
  useLayoutEffect(more)
  // 公共的弹层关闭（偏好「弹框点外面就关」）：点外面、点进视频、窗口失焦：答完了才关，在答时不关（问出去焦点回到视频、点视频播放暂停，
  // 不能把答到一半的停掉）；在网页里按 esc：在答就停下，答完关掉。焦点在问框里的 esc 归下面的 onKey（旁支开着时先收旁支）。
  // 看问框现在的状态，不看这一帧画的：问出去那一下先记上「在答」、再把焦点交给视频（窗口跟着失焦），这时还没重画
  const answering = () => !!askCardNow()?.turns.some((t) => t.state === 'wait')
  // 放大、占满、网页全屏和退出都不算点外面（用户原 bug「视频 ai 放大之后消失」）：占满 / 还原那两颗（data-layout-act）算里面；
  // 网页里的那一下（target 是 null）可能是点播放器的全屏键、双击视频：等一会儿再关，这期间进出了全屏就不关；
  // 全屏中、占满中在网页里按 Esc 是退出全屏 / 占满，不关
  const fsNow = () => !!document.fullscreenElement || performance.now() - lastFullscreenChange < 1000
  const fsBusy = () => fsNow() || !!document.querySelector('[data-testid="max-hint"]')
  useDismiss(
    true,
    [ref],
    (why, target) => {
      const remote = target === null
      if (why === 'esc') {
        if (remote && fsBusy()) return
        return answering() ? stop() : closeAskCard()
      }
      if (answering()) return
      if (why === 'blur' || remote) {
        // 点进网页（窗口失焦、网页报来的按下）：等 0.6 秒，没进出全屏、还是这一个问框才关
        if (fsNow()) return
        const at = lastFullscreenChange
        const seq = c.seq
        setTimeout(() => {
          if (lastFullscreenChange !== at || fsNow() || askCardNow()?.seq !== seq || answering()) return
          closeAskCard()
        }, 600)
        return
      }
      closeAskCard()
    },
    { esc: false, keep: '[data-layout-act]' },
  )

  /**
   * 在答时又问的几句（task-irkps）：识图是一次答完、没有步骤，插不进去，只能排队：问框顶上写「↵ 排队」，这一问答完依次问；
   * 撤销、停止退回输入框（同 AI 对话的排队条）
   */
  const [queued, setQueued] = useState<string[]>([])
  useEffect(() => {
    if (asking || !queued.length || !vision.pick || !canAsk()) return
    const [next, ...rest] = queued
    setQueued(rest)
    // 自己轮到的：输入框里正打着的下一句、光标都不动（以前清掉输入框、焦点交给视频，打到一半的那句就丢了，task-v48ke）
    void askCardQuestion(next!, vision.pick, pageUrl, [], false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking, queued.length])
  const giveBack = (items: string[]) => {
    if (!items.length) return
    setQ((v) => [...items, ...(v.trim() ? [v] : [])].join('\n\n'))
  }
  const stop = () => {
    // 排着几句：问框留着、它们退回输入框；没排的照旧连问框一起收起
    const keep = queued.length > 0
    giveBack(queued)
    setQueued([])
    stopAskCard(keep)
  }
  const ask = (text: string) => {
    if (!vision.pick) return
    // 输入框里打的这一句才带 @ 点名的、发出去才清掉输入框（点建议、再问一次问的是别的话，打着的字留着）
    const typed = text === q
    if (asking) {
      if (!text.trim()) return
      if (typed) box.clear()
      return setQueued((x) => [...x, text.trim()])
    }
    // 发不出去（视频那一页换走了）：字留在输入框
    if (!canAsk()) return
    const named = typed ? box.mentions : []
    if (typed) box.clear()
    input.current?.blur()
    void askCardQuestion(text, vision.pick, pageUrl, named)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || composing(e)) return
    e.preventDefault()
    e.stopPropagation()
    if (destOpen) return setDestOpen(false)
    if (asking) stop()
    else closeAskCard()
  }

  const families: Family[] = vision.engines.map((e) => (e.id === 'claude' ? { ...engineFamily(e), note: '能看图' } : { ...engineFamily(e), note: '看不了图', off: true, title: '识图只有 Claude Code 能看图' }))
  const by = vision.pick ? pickLabel({ engine: 'claude', model: vision.pick.model, ...(vision.pick.effort ? { effort: vision.pick.effort } : {}) }) : ''
  const sugg = c.sugg.length ? [FIXED[0], ...c.sugg, FIXED[1]] : [...FIXED]
  // 写进「记到哪」那篇本身（2026-11-24 偏好「剪藏和AI笔记同一篇」）；视频的「记笔记」关着就不记
  const sw = useNoteSwitch('video')
  // 记进这个网站配对的那篇（剪藏去处重新设计第 9 节：问 AI 记的和剪藏同一篇）；没配对第一问发出去以前先问一次
  const dest = st && sw.main ? destNow(st) : null
  const saved = c.saved
  const last = c.turns.length - 1
  // 开着的旁支是不是这个问框里的（看全软件那一份，不靠各问回报）
  const sideOpen = (useFileSideHost() ?? '').startsWith(`ask:${c.seq}:`)
  const sideText = useFileText(c.saved && c.saved !== 'none' ? c.saved.path : null)
  // 收起旁支回到问框（×、esc、引用、换个问法）：输入框回来了就把光标放进去（以前靠「接着问」，task-eavzx 拿掉了）
  const wasSide = useRef(sideOpen)
  useLayoutEffect(() => {
    const was = wasSide.current
    wasSide.current = sideOpen
    if (sideOpen || !was) return
    input.current?.focus()
  }, [sideOpen])
  const wake = () => closeFileSide()
  /** 开着旁支时钉旁支输入框的那一格（问框底部） */
  const [dock, setDock] = useState<HTMLDivElement | null>(null)
  /** 旁支小框「引用」：那句进问框的输入框 */
  const quoteIn = (quote: string) => {
    setQ((x) => `「${quote}」${x}`)
    if (sideOpen) wake()
    else focusSoon(() => input.current)
  }

  return (
    // 回答里的图「保存到库」「在中间打开」存在记到的那篇旁边（task-009pm）
    <FigNote.Provider value={videoParentNow(c.url)}>
    <div
      ref={ref}
      className={'ak' + (answered ? ' answered' : '') + (pos ? ` tip-${pos.tip}` : '') + (pos?.grow ? ' grow' : '')}
      role="dialog"
      aria-label="问 AI"
      data-part="框一块问的问框"
      onKeyDown={onKey}
      style={(pos ? { left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight, ...(pos.grow ? { height: pos.maxHeight } : {}), ['--at' as string]: `${pos.at}px` } : { visibility: 'hidden' }) as CSSProperties}
    >
      {/* 问过以后头压成一行：小图 64 × 36，标题就是问的那句（下面第一问不再重复一个气泡；task-h89x0 用户定「头上只留一句」） */}
      <div className={'ak-head' + (answered ? ' compact' : '')}>
        <div className="ak-thumb">
          {c.thumb && <img src={c.thumb} alt="框住的那块" draggable={false} />}
          <b>{time}</b>
        </div>
        <div className="ak-ht">
          {/* × 和标题同一行、对着标题的中线（只剩一颗以后「这一帧 · 带上前后字幕」不再折行，标题往下挪，× 留在顶上就低了一截） */}
          <div className="ak-tr">
            <div className="ak-t truncate" data-testid="ak-title">{answered ? c.turns[0]!.q : '问框住的这一块'}</div>
            <div className="ak-x">
              <button type="button" className="ak-ib" aria-label="关闭" data-tip="关闭" data-key={K('escape') ?? undefined} data-side="below" onClick={closeAskCard}>
                <Codicon name="close" size={14} />
              </button>
            </div>
          </div>
          <div className="ak-s">
            <span>{`${time} 这一帧 ·`}</span>
            <button type="button" role="checkbox" aria-checked={c.ctx} aria-label="带上前后字幕" className={'ak-ctx' + (c.ctx ? ' on' : '')} title="把这一帧前后 30 秒的字幕一起给 AI" onMouseDown={(e) => e.preventDefault()} onClick={() => setAskCtx(!c.ctx)}>
              <span className="bx">{c.ctx && <Codicon name="check" size={10} />}</span>
              带上前后字幕
            </button>
          </div>
        </div>
      </div>
      {c.error && <div className="ak-err">{c.error}</div>}
      {answered && (
        <div
          className="ak-body"
          ref={body}
          role="log"
          aria-label="回答"
          onScroll={(e) => {
            if (Math.abs(e.currentTarget.scrollTop - follow.current.set) > 2) follow.current.off = true
            more()
          }}
        >
          {c.turns.map((t, i) => (
            <div key={i} className="ak-turn">
              {i > 0 && (
                <div className="ak-q">
                  <span>{t.q}</span>
                </div>
              )}
              <div className="ak-an" data-side-host="video-ask" data-turn={i}>
                <div className="ak-meta" data-testid="ak-meta">
                  <Codicon name="check" size={12} />
                  <span className="truncate">{`看了 ${time} 这一帧 · ${t.by || by}`}</span>
                </div>
                {t.state === 'wait' && !t.a && (
                  <div className="ak-wait" data-testid="ak-wait">
                    <i className="ak-breath" />
                    <span>{`AI 正在看 ${time} 这一帧…`}</span>
                    <button type="button" className="ak-stop" onMouseDown={(e) => e.preventDefault()} onClick={stop}>
                      停止 <kbd>{K('escape')}</kbd>
                    </button>
                  </div>
                )}
                {t.a &&
                  (t.state === 'done' ? (
                    // 答好的回答里选一句能开旁支（task-p90ra）：就地长在这一段下面，问答写进那篇讲解块下面的 `> [!side]`
                    <SideText spot={turnSpot(c, i, sideText, pageUrl, quoteIn, sideOpen ? dock : null)} md={hideToolMarkup(t.a)} className="ak-tx" testid="ak-answer" />
                  ) : (
                    <div className="ak-tx md" data-testid="ak-answer">
                      <Markdown text={hideToolMarkup(t.a)} cites={{ conv: `video:${pageUrl}` }} />
                    </div>
                  ))}
                {t.state === 'error' && (
                  <div className="ak-aierr">
                    <AiError
                      raw={t.error ?? ''}
                      engine={{ id: 'claude', label: 'Claude Code' }}
                      {...(i === last && !asking
                        ? {
                            onRetry: () => {
                              dropFailedTurn()
                              ask(t.q)
                            },
                            onRephrase: () => {
                              setQ(t.q)
                              if (sideOpen) wake()
                              else focusSoon(() => input.current)
                            },
                          }
                        : {})}
                    />
                  </div>
                )}
                {t.state === 'done' && i === last && (
                  <AnswerRow
                    md={hideToolMarkup(t.a)}
                    {...(t.by || by ? { by: t.by || by } : {})}
                    last
                    keepLabels
                    host={{ place: 'video', busy: asking, send: ask, vars: () => ({ question: t.q }) }}
                    menu={[{ id: 'to-chat', icon: <AiIcon job="chat" size={14} />, label: tNow('到 AI 对话里接着聊'), tip: tNow('将这些问答带到右栏 AI 对话，AI 可读取此帧'), onClick: () => void chatInAiTab(pageUrl) }]}
                    testId="ak-ans-acts"
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {!answered && (
        <div className="ak-sug" data-testid="ak-sug">
          {sugg.map((s) => (
            <button key={s} type="button" className="ak-sg" onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {sideOpen ? (
        // 开着旁支：旁支的输入框和「记到哪」那一行钉在这里（主输入框那一行让给它，收起旁支再回来；task-5yp97 选法 2）。
        // 旁支多长、回答区滚到哪都看得见输入框，问框也不往上长、不挡视频；上面一条细线和滚着的问答分开
        <div className="ak-dock side-dock" ref={setDock} data-testid="ak-side-dock" />
      ) : (
      <div className="ak-in" data-testid="ak-in" ref={inBox}>
        {at.menu}
        {asking && <RunBar queueOnly />}
        <QueuedAsks items={queued.map((text) => ({ text }))} onCancel={(i) => (giveBack([queued[i]!]), setQueued((x) => x.filter((_, j) => j !== i)))} testid="ak-queued" />
        <div className={'ak-tx ment-host' + (at.layers ? ' ment' : '')}>
        {at.layers}
        <textarea
          ref={input}
          rows={3}
          aria-label="想问什么"
          placeholder={answered ? '接着问这一块…' : `问这一块…（空着 ${K('enter')} 就是「讲解这一块」）`}
          value={q}
          onChange={(e) => {
            box.setText(e.target.value)
            at.onChange(e.target)
          }}
          {...at.events}
          onKeyDown={(e) => {
            // @ 候选开着：↑↓ 选、Tab / ↵ 选上、esc 收起（不关问框）；退格整颗删胶囊
            if (at.onKeyDown(e)) return
            if (composing(e) || e.key !== 'Enter' || e.shiftKey) return
            e.preventDefault()
            ask(q)
          }}
        />
        </div>
        <div className={'ak-row' + (answered ? ' answered' : '')}>
          {vision.pick && (
            <AiPicker
              look="bar"
              ids={{ family: 'ai-engine', model: 'ai-model', effort: 'ai-effort' }}
              familyMenu={tNow('AI 引擎')}
              familyHead="谁来看这一帧"
              families={families}
              value={{ family: 'claude', model: vision.pick.model, ...(vision.pick.effort ? { effort: vision.pick.effort } : {}) }}
              unsetEffort={null}
              effortFoot="只管识图；默认在设置 › AI「识图」那一行。"
              hideFamily={answered}
              onFamily={() => undefined}
              onModel={(id) => vision.set({ model: id, ...(vision.pick?.effort ? { effort: vision.pick.effort } : {}) })}
              onEffort={(id) => vision.set({ model: vision.pick!.model, ...(id ? { effort: id } : {}) })}
            />
          )}
          {/* 放得下才出（放不下整句折到第二行被藏起来），选 AI 那几颗不让它挤 */}
          <span className="ak-hintbox">
            <span className="ak-hint">{`${K('enter')} 问 · ${K('newline')} 换行`}</span>
          </span>
          <button type="button" className={'ak-send' + (asking && !q.trim() ? ' off' : '')} aria-label={asking ? tNow('排队', { ctx: '发送' }) : '问'} title={asking ? tNow('排队', { ctx: '发送' }) : '问'} disabled={asking && !q.trim()} onClick={() => ask(q)}>
            <Codicon name="arrow-up" size={14} />
          </button>
        </div>
      </div>
      )}
      <div className="ak-foot">
        {saved && saved !== 'none' ? (
          <button
            type="button"
            className="ak-dst saved"
            onClick={() => {
              goToSaved()
              // 问框开在中间栏上面（做法 1）时盖着那篇：点「已记进」是要看那篇，答完了就收起问框（问答已经在那篇里）
              if (pos && pos.tip !== 'up' && !asking) closeAskCard()
            }}
          >
            <Codicon name="check" size={12} />
            <span className="truncate">{`已记进《${saved.dest.title}》`}</span>
            <Codicon name="chevron-right" size={10} />
          </button>
        ) : saved === 'none' ? (
          <span className="ak-dst">
            <Codicon name="note" size={13} />
            <span className="truncate">没记进笔记（只问不记）</span>
          </span>
        ) : (
          <button ref={destBtn} type="button" className="ak-dst" aria-haspopup="menu" aria-expanded={destOpen} disabled={answered || !sw.main} onClick={() => setDestOpen((o) => !o)}>
            <Codicon name="go-to-file" size={13} />
            <span className="truncate">{dest ? tNow('剪藏到《{name}》', { name: titleOfPath(dest.path) }) : sw.main ? tNow('剪藏到…') : tNow('不记笔记')}</span>
            <Codicon name="chevron-down" size={10} />
          </button>
        )}
        <span className="ak-esc">{`${K('escape')} 关闭`}</span>
        {destOpen && st && destBtn.current && <ClipMenu anchor={destBtn.current} url={watchUrl(st)} title={st.title} note={dest?.path ?? null} onClose={() => setDestOpen(false)} />}
      </div>
    </div>
    </FigNote.Provider>
  )
}

/**
 * 问框里第 i 问的回答上挂旁支的那一处（task-p90ra）：问答写进记进的那一篇、这一问那块讲解（[!ai]）下面；
 * 「只问不记」的只留在问框里；第一问还在写进文档时先不让开
 */
function turnSpot(c: AskCardState, i: number, text: string, pageUrl: string, onQuote: (q: string) => void, dock: HTMLElement | null): Spot {
  const t = c.turns[i]!
  const saved = c.saved && c.saved !== 'none' ? c.saved : null
  const title = saved ? (saved.dest.kind === 'inbox' ? titleOfPath(saved.path) : saved.dest.title) : c.title
  const time = fmtTime(c.t ?? 0)
  return {
    host: `ask:${c.seq}:${i}`,
    path: saved?.path ?? null,
    title,
    text,
    find: (x) => findAskBlock(x, t.id),
    where: `看视频《${c.title}》${time} 这一帧时问框里 AI 的回答`,
    lead: `他当时问的：${t.q}`,
    body: t.a,
    record: saved ? { icon: 'file', text: `写在《${title}》里，挂在这段回答下面` } : { icon: 'comment-discussion', text: '只在这个问框里，没记进笔记' },
    onQuote,
    place: saved ? `file:${saved.path}` : `web:${pageUrl}`,
    readOnly: c.saved === null,
    dock,
    replies: 'video',
  }
}

/**
 * 问框摆在哪（ask-place.ts，task-h89x0 做法 1）：网页栏靠中间栏那一边外 8、宽 480、上沿对齐视频上沿、尖角对着框的中间，问出去长到网页栏底；
 * 旁边放不下退回视频下面（宽 = 栏宽减 24，最多 640）。问框是 position: fixed（窗口坐标），不被右栏那一格截掉。
 * 网页要滚的（视频下面放不下、退路里问出去让视频顶贴网页顶）：没问时滚一次、问出去再滚一次
 */
function usePlace(ref: React.RefObject<HTMLDivElement | null>, c: AskCardState, answered: boolean): Place | null {
  const tick = useTick(c.wcId)
  const rect = tick?.rect ?? c.rect
  const [size, setSize] = useState(0)
  const scrolled = useRef({ ask: false, answer: false })
  const [pos, setPos] = useState<Place | null>(null)
  useEffect(() => {
    const panel = ref.current?.closest('.right.web')
    if (!panel) return
    const bump = () => setSize((n) => n + 1)
    const ro = new ResizeObserver(bump)
    ro.observe(panel)
    const center = document.querySelector('main.center')
    if (center) ro.observe(center)
    window.addEventListener('resize', bump)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', bump)
    }
  }, [ref])
  useLayoutEffect(() => {
    const panel = ref.current?.closest('.right.web')?.getBoundingClientRect()
    const wv = videoHost()?.webviewRect(c.wcId)
    if (!panel || !wv) return
    const center = document.querySelector('main.center')?.getBoundingClientRect()
    const r = (b: DOMRect) => ({ left: b.left, top: b.top, width: b.width, height: b.height })
    const p = askPlace({
      panel: r(panel),
      center: center && center.width > 0 ? r(center) : null,
      webview: r(wv),
      video: rect,
      box: c.box,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      answered,
    })
    const phase = answered ? 'answer' : 'ask'
    if (p.scrollBy > 4 && !scrolled.current[phase]) {
      scrolled.current[phase] = true
      videoHost()?.cmd(c.wcId, 'scrollBy', p.scrollBy)
    }
    setPos(p)
  }, [rect.x, rect.y, rect.w, rect.h, size, c.box, c.wcId, answered])
  return pos
}
