import { composing } from '../ime'
import { keyFor, useKeys } from '../keys'
/**
 * 网页栏顶上视频那一行（task-sta8n 方向 A「紧凑两档」，原型 /private/tmp/canvas-notes-webbar/proto.html#dir=a 的 .vr）：
 * 32 高，视频页上点了网页栏「视频」的图标（或按 ⌥V）才有（task-m73jf「点了才出现」，tools.ts）：
 * 字幕、记下这一刻 ⌥S、框一块问 ⌥D、时间轴（刻度、问过的空心圆、播放头，点哪跳哪）、「N 个时刻 ▾」，右端「⋯」（开「视频」的小窗）和 ×（收起，同 ⌥V）。
 * 原来右端的「剪藏到…」拿掉了，去剪藏的小窗（设计页「网页栏自己的插件」）。
 * 网页栏窄于 720 时快捷键提示收起；窄于 470 时只留图标。
 * 顶上收成一行时（WebPanel 的收起那一行）：记下这一刻、框一块问两颗图标和时刻数（VideoFoldTools），时间轴是那一行底边一根线（VideoHair），也是工具开着时才有。
 */
import { Codicon } from '@cn/design'
import { useDismiss } from '@cn/design/dismiss'
import { VIDEO_SUBS_EVENT } from '../settings/jump'
import { useEffect, useRef, useState } from 'react'
import { usePlaceIn } from '../pop-place'
import { LANGS, langName, primary, SHORT } from '../../shared/plugins/translate'
import { sttErrorView } from '../../shared/stt-errors'
import { autoName, fmtTime, trackId } from '../../shared/video'
import { type MomentMark, type SubMode, type SubPlace, type VideoState } from '../../shared/video-api'
import { openPluginPopup, webHost } from '../plugins/host'
import { settingsNow as trSettings } from '../plugins/translate/shared'
import { Toggle } from '../Settings'
import { destNow, saveMoment } from './actions'
import { startAsk } from './ask-card'
import { setVideoSettings, useCenter, useSavedToast, useTick, useVideoSettings, useVideoState, videoHost, videoStateOf } from './store'
import { setSubMode, setSubTarget } from './subs'
import { setTools, useToolsShown } from './tools'
import './video.css'

const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** 语言的简称：英、中、日…；认不得的用名字的头两个字 */
function short(code: string | null): string {
  if (!code) return ''
  const c = code.replace(/^ai-/, '').replace(/#(auto|stt)$/, '')
  const p = primary(c)
  const m: Record<string, string> = { en: '英', zh: '中', ja: '日', ko: '韩', fr: '法', de: '德', es: '西', ru: '俄', it: '意', pt: '葡', vi: '越' }
  return m[p] ?? SHORT[c] ?? (/^[a-z]/i.test(c) ? c.slice(0, 2) : c.slice(0, 1))
}

type Pop = null | 'subs' | 'moments' | 'episodes'

/** 弹层开着时：点外面、点进网页（视频）、按 esc 收起（公共的 useDismiss） */
const useOutside = (ref: React.RefObject<HTMLElement | null>, pop: Pop, close: () => void) => useDismiss(!!pop, [ref], close, { esc: 'late' })

/** 「视频」插件的 id（task-0cdg7 从「视频和翻译」拆出来） */
const PLUGIN = 'video'

/** 记下这一刻：按钮不留焦点，点完焦点回到视频，按空格是暂停 / 播放，不会再记一刻（CN-70） */
const momentNow = (wcId: number) => {
  // 还没配对要先问（小菜单、选择框）：焦点先留在软件里，不然网页一拿焦点窗口失焦、问的弹层跟着收起；问完 saveMoment 再把焦点交回视频
  const st = videoStateOf(wcId)
  if (st && destNow(st)) videoHost()?.focus(wcId)
  void saveMoment(wcId)
}

/** 网页栏 720、470 两档：窄了先收快捷键和记到哪的名字，再窄只留图标（原型 .mid、.narrow） */
export type WebWidth = 'wide' | 'mid' | 'narrow'

export function VideoRow({ wcId, width }: { wcId: number; width: WebWidth }) {
  const on = useToolsShown(wcId)
  return on ? <Row wcId={wcId} width={width} /> : null
}

function Row({ wcId, width }: { wcId: number; width: WebWidth }) {
  const st = useVideoState(wcId)
  const set = useVideoSettings()
  /** 记下这一刻、框一块问的键照命令表（设置 › 快捷键里改了跟着变） */
  const K = useKeys()
  const center = useCenter()
  const [pop, setPop] = useState<Pop>(null)
  // 设置 › 网页和视频「字幕怎么显示、记到哪 · 在视频条里改 ›」：打开字幕菜单（接住了就 preventDefault）
  useEffect(() => {
    const on = (e: Event) => {
      e.preventDefault()
      setPop('subs')
    }
    window.addEventListener(VIDEO_SUBS_EVENT, on)
    return () => window.removeEventListener(VIDEO_SUBS_EVENT, on)
  }, [])
  const ref = useRef<HTMLDivElement>(null)
  useOutside(ref, pop, () => setPop(null))

  if (!st) return null
  const on = set.mode !== 'off' && !st.off && st.subs === 'ready'
  const lab = subLabel(st, set.mode)
  const failed = trFailed(st)
  const keys = width === 'wide'
  return (
    <div className="vrow" ref={ref} role="region" aria-label="视频条" data-testid="web-row2">
      <button type="button" className={'vchip vsub' + (on ? ' on' : '') + (failed ? ' warn' : '')} aria-label="字幕" aria-haspopup="dialog" aria-expanded={pop === 'subs'} title={failed ? `${st.trFailed}句没翻成${st.trError ? `：${st.trError}` : ''}。点开再试一次` : '字幕：双语、翻成什么、放在哪'} onClick={() => setPop(pop === 'subs' ? null : 'subs')}>
        {st.stt && !st.stt.error ? <Codicon name="loading" size={13} className="spin" /> : <i className="vdot" />}
        <span className="truncate">
          {lab.lead && <span className="lbl">{lab.lead}</span>}
          {lab.rest}
        </span>
        <Codicon name="chevron-down" size={10} />
      </button>
      <button
        type="button"
        className={'vchip vsave' + (center?.aiOpen ? '' : ' solid')}
        aria-label="记下这一刻"
        data-tip={!keys ? `记下这一刻 ${K('video-moment')}` : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => momentNow(wcId)}
      >
        <Codicon name="device-camera" size={13} />
        <span className="lbl">记下这一刻</span>
        <kbd>{K('video-moment')}</kbd>
      </button>
      <button type="button" className="vchip vask" aria-label="框一块问" data-tip={!keys ? `框一块问 ${K('video-ask')}` : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => startAsk(wcId)}>
        <Codicon name="screen-full" size={13} />
        <span className="lbl">框一块问</span>
        <kbd>{K('video-ask')}</kbd>
      </button>
      <Track st={st} wcId={wcId} />
      {/* 选集（task-9cgge）：在合集、分 P、播放列表里时才有。网页栏窄于 720 时这一行已经排满（多这一颗字幕那颗就挤成一个点），
          收进「⋯」开的视频小窗里换 */}
      {st.episodes && width === 'wide' && (
        <button type="button" className="vchip veps" aria-label={`选集 ${st.episodes.current}/${st.episodes.items.length}`} aria-haspopup="dialog" aria-expanded={pop === 'episodes'} onClick={() => setPop(pop === 'episodes' ? null : 'episodes')}>
          <Codicon name="list-ordered" size={13} />
          <span className="lbl">选集</span>
          <span className="mono">{`${st.episodes.current || '–'}/${st.episodes.items.length}`}</span>
          <Codicon name="chevron-down" size={10} />
        </button>
      )}
      <button type="button" className="vchip vcount" aria-label={`${st.moments.length} 个时刻`} aria-haspopup="dialog" aria-expanded={pop === 'moments'} onClick={() => setPop(pop === 'moments' ? null : 'moments')}>
        <span>{st.moments.length}</span>
        <span className="lbl">个时刻</span>
        <Codicon name="chevron-down" size={10} />
      </button>
      {/* 右端：「⋯」开「视频」的小窗（视频页上点网页栏的图标是开关这一条，小窗只从这里开；原型窄于 470 不摆，这里一直摆，不然右栏默认 380 宽时开不了），
          × 收起这一条（同 ⌥V） */}
      <button type="button" className="wib vend" aria-label="视频" data-tip="视频" data-side="below" onClick={() => openPluginPopup(PLUGIN)}>
        <Codicon name="ellipsis" size={14} />
      </button>
      <button type="button" className="wib vend" aria-label="隐藏视频条" data-tip={`隐藏视频条 ${K('video-tools') ?? ''}`.trim()} data-side="below" onClick={() => setTools(wcId, false)}>
        <Codicon name="close" size={14} />
      </button>
      {pop === 'subs' && <SubMenu st={st} anchor={() => ref.current?.querySelector('.vsub') ?? null} onClose={() => setPop(null)} />}
      {pop === 'episodes' && st.episodes && <EpisodesMenu st={st} anchor={() => ref.current?.querySelector('.veps') ?? null} onClose={() => setPop(null)} />}
      {pop === 'moments' && <MomentsMenu st={st} wcId={wcId} anchor={() => ref.current?.querySelector('.vcount') ?? null} onClose={() => setPop(null)} />}
    </div>
  )
}

/** 收起那一行右边：记下这一刻、框一块问两颗图标（它们的键照样能按）和时刻数（点开是时刻弹层） */
export function VideoFoldTools({ wcId }: { wcId: number }) {
  return useToolsShown(wcId) ? <FoldTools wcId={wcId} /> : null
}

function FoldTools({ wcId }: { wcId: number }) {
  const st = useVideoState(wcId)
  const K = useKeys()
  const [pop, setPop] = useState<Pop>(null)
  const ref = useRef<HTMLDivElement>(null)
  useOutside(ref, pop, () => setPop(null))
  if (!st) return null
  return (
    <div className="vfold" ref={ref} role="group" aria-label="视频（收起）">
      <button type="button" className="wib" aria-label="记下这一刻" data-tip={`记下这一刻 ${K('video-moment')}`} data-side="below" onMouseDown={(e) => e.preventDefault()} onClick={() => momentNow(wcId)}>
        <Codicon name="device-camera" size={14} />
      </button>
      <button type="button" className="wib" aria-label="框一块问" data-tip={`框一块问 ${K('video-ask')}`} data-side="below" onMouseDown={(e) => e.preventDefault()} onClick={() => startAsk(wcId)}>
        <Codicon name="screen-full" size={14} />
      </button>
      <button type="button" className="vchip vcount" aria-label={`${st.moments.length} 个时刻`} data-tip="记下的时刻" data-side="below" aria-haspopup="dialog" aria-expanded={pop === 'moments'} onClick={() => setPop(pop === 'moments' ? null : 'moments')}>
        <span>{st.moments.length}</span>
        <Codicon name="chevron-down" size={10} />
      </button>
      {pop === 'moments' && <MomentsMenu st={st} wcId={wcId} anchor={() => ref.current?.querySelector('.vcount') ?? null} onClose={() => setPop(null)} />}
    </div>
  )
}

const STAGES = ['download', 'listen', 'translate'] as const

/** 这一轮翻完了还有几句没翻成（在翻的时候不算） */
const trFailed = (st: VideoState) => (st.target && !st.translating && st.trFailed > 0 ? st.trFailed : 0)

/** 字幕那一颗的字：开头的「字幕」（lead）在网页栏窄于 470 时藏起来（原型 .narrow .lbl），后面是语言对、进度、状态 */
function subLabel(st: VideoState, mode: SubMode): { lead: string; rest: string } {
  if (st.stt && !st.stt.error) return { lead: '', rest: `生成字幕${STAGES.indexOf(st.stt.stage) + 1}/3` }
  if (st.subs === 'loading') return { lead: '字幕 ', rest: '读取中' }
  if (st.subs === 'none') return { lead: '', rest: '没有字幕' }
  if (st.subs === 'login') return { lead: '', rest: '字幕需要登录 B站' }
  if (st.subs === 'error') return { lead: '', rest: '字幕没拿到' }
  if (mode === 'off' || st.off) return { lead: '', rest: '字幕关' }
  const src = short(st.track)
  // 没翻成时省掉语言对（菜单里看得到），按钮不加宽也放得下「N句没翻成」
  if (trFailed(st)) return { lead: '字幕 · ', rest: `${st.trFailed}句没翻成` }
  const tr = st.target && st.translated < st.total ? ` · ${Math.round((st.translated / Math.max(1, st.total)) * 100)}%` : ''
  return { lead: '字幕 ', rest: st.target ? `${src}→${short(st.target)}${tr}` : src }
}

// ---------------------------------------------------------------- 时间轴

/** 刻度、播放到哪的那几样：秒 → 百分比、刚记的那根、悬停说什么 */
function useMarks(st: VideoState, wcId: number) {
  const tick = useTick(wcId)
  /** 设置 › 视频 › 视频工具「时间轴上的时刻」：只画刻度时问过的也画成刻度 */
  const marks = useVideoSettings().marks
  const dur = st.duration || tick?.duration || 0
  // 刚记的那根亮一下：底部提示还在时它对着的那一秒
  const saved = useSavedToast()
  const fresh = saved && !saved.undone && saved.mark.wcId === wcId ? saved.mark.t : null
  const pct = (t: number) => `${dur ? Math.min(100, (t / dur) * 100) : 0}%`
  const isNew = (m: MomentMark) => fresh !== null && Math.abs(m.t - fresh) < 0.05
  /** 点在哪跳到哪 */
  const seekAt = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    if (dur && r.width) videoHost()?.cmd(wcId, 'seek', Math.max(0, Math.min(dur, ((e.clientX - r.left) / r.width) * dur)))
  }
  return { t: tick?.t ?? 0, pct, isNew, seekAt, asked: (m: MomentMark) => !!m.asked && marks === 'all' }
}

/** 悬停说的（原型）：「00:48 记下的」「02:27 问过：…」 */
const tipOf = (m: MomentMark) => (m.asked ? `${fmtTime(m.t)} 问过：${m.text ?? ''}` : `${fmtTime(m.t)} 记下的`)

/** 视频那一行中间的时间轴：一根线、播过的那段、每个时刻一根刻度（问过的是空心圆）、播放头；点哪跳哪，点刻度跳回那一秒 */
function Track({ st, wcId }: { st: VideoState; wcId: number }) {
  const { t, pct, isNew, seekAt, asked } = useMarks(st, wcId)
  const [hover, setHover] = useState<MomentMark | null>(null)
  return (
    <div className="vtrack" data-testid="vtrack" aria-label="时刻刻度" onClick={seekAt}>
      <div className="vplayed" style={{ width: pct(t) }} />
      {st.moments.map((m, i) => (
        <button
          key={`${m.t}-${i}`}
          type="button"
          className={'vmark' + (asked(m) ? ' asked' : '') + (isNew(m) ? ' new' : '')}
          style={{ left: pct(m.t) }}
          aria-label={tipOf(m)}
          onMouseEnter={() => setHover(m)}
          onMouseLeave={() => setHover(null)}
          onClick={(e) => {
            e.stopPropagation()
            videoHost()?.cmd(wcId, 'seek', m.t)
          }}
        />
      ))}
      <div className="vhead" style={{ left: pct(t) }} />
      {hover && (
        <div className="vtip" style={{ left: pct(hover.t) }}>
          {tipOf(hover)}
        </div>
      )}
    </div>
  )
}

/** 收起时视频那一行变成收起那一行底边的一根线：刻度还在，指着变粗，点哪跳哪 */
export function VideoHair({ wcId }: { wcId: number }) {
  const st = useVideoState(wcId)
  const on = useToolsShown(wcId)
  if (!st || !on) return null
  return <HairLine st={st} wcId={wcId} />
}

function HairLine({ st, wcId }: { st: VideoState; wcId: number }) {
  const { t, pct, isNew, seekAt, asked } = useMarks(st, wcId)
  return (
    <div className="vhair" data-testid="vhair" aria-label="时刻刻度（收起）" onClick={seekAt}>
      <div className="vplayed" style={{ width: pct(t) }} />
      {st.moments.map((m, i) => (
        <i key={`${m.t}-${i}`} className={'vmark' + (asked(m) ? ' asked' : '') + (isNew(m) ? ' new' : '')} style={{ left: pct(m.t) }} title={tipOf(m)} />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- 字幕菜单

/** 视频条上的弹层按弹层定位那一套放（pop-place 的 usePlaceIn）：贴着触发的那一颗，整块在网页那一格里，不压在竖排标签条上 */
function SubMenu({ st, anchor, onClose }: { st: VideoState; anchor(): Element | null; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null)
  usePlaceIn(box, anchor, { gap: 2 })
  const set = useVideoSettings()
  const [q, setQ] = useState('')
  const tr = trSettings()
  const notice = (t: string) => webHost()?.notice(t)
  const mode = (m: SubMode) => setSubMode(st.wcId, m)
  const place = (p: SubPlace) => void setVideoSettings({ place: p }).catch((e) => notice(errText(e)))
  const target = setSubTarget
  const found = LANGS.filter((l) => !q.trim() || l.name.toLowerCase().includes(q.trim().toLowerCase()) || l.code.toLowerCase().startsWith(q.trim().toLowerCase()))
  const cur = st.target ?? tr.target
  return (
    <div ref={box} className="trm vmenu vsubmenu" role="dialog" aria-label="字幕">
      <div className="trm-sec">
        <div className="seg vseg" role="radiogroup" aria-label="字幕怎么显示">
          {(
            [
              ['bi', '双语'],
              ['tr', '只看译文'],
              ['orig', '只看原文'],
              ['off', '关'],
            ] as const
          ).map(([id, name]) => (
            <button key={id} type="button" role="radio" aria-checked={set.mode === id} className={set.mode === id ? 'on' : ''} onClick={() => void mode(id)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="trm-sec">
        <div className="trm-lab">原文用哪条字幕</div>
        {st.tracks.length ? (
          <div className="vlist" role="radiogroup" aria-label="原文用哪条字幕">
            {st.tracks.slice(0, 8).map((t) => (
              <button key={trackId(t)} type="button" role="radio" aria-checked={st.track === trackId(t)} onClick={() => void window.cnVideo.useTrack(st.wcId, trackId(t)).catch((e) => notice(errText(e)))}>
                <span className="ck">{st.track === trackId(t) && <Codicon name="check" size={12} />}</span>
                {t.name}
                {t.auto && <span className="t3"> · {autoName(st.site)}</span>}
              </button>
            ))}
            {st.tracks.length > 8 && <span className="vmore">{`还有 ${st.tracks.length - 8} 条`}</span>}
          </div>
        ) : st.subs === 'login' || st.subs === 'loading' ? (
          <p className="vnote">{st.subs === 'login' ? '登录 B站后可用 B站 AI 字幕' : '在读这个视频的字幕…'}</p>
        ) : null}
        {/* 有这条字幕、没取到（B站登录了但字幕服务器没给、YouTube 暂时不给）：原因和「再试一次」，和没有字幕、要登录分开说 */}
        {st.subs === 'error' && st.error && st.track && (
          <div className="aierr vtr-err" data-testid="sub-error">
            <div className="t">
              <Codicon name="error" size={12} className="ic" />
              <span>{st.error}</span>
            </div>
            <div className="acts">
              <button type="button" className="btn btn-sm" onClick={() => void window.cnVideo.useTrack(st.wcId, st.track!).catch((e) => notice(errText(e)))}>
                <Codicon name="refresh" size={13} />
                再试一次
              </button>
            </div>
          </div>
        )}
        {/* B 站没登录时看不到它的字幕、有字幕没取到时：照样能自己生成（下载公开的音频听写） */}
        {(st.stt || st.subs === 'error' || (!st.tracks.length && (st.subs === 'none' || st.subs === 'login'))) && <SttBox st={st} target={cur} />}
      </div>
      <div className="trm-sec">
        <div className="trm-lab">
          翻成<span className="sp" />
          {st.target && st.translated < st.total && !trFailed(st) && (
            <span>
              {`已翻译 ${st.translated}/${st.total} 句`}
            </span>
          )}
        </div>
        {trFailed(st) > 0 && (
          <div className="aierr vtr-err" data-testid="tr-error">
            <div className="t">
              <Codicon name="error" size={12} className="ic" />
              <span>{`有${st.trFailed}句没翻成${st.trError ? `：${st.trError}` : ''}`}</span>
            </div>
            <div className="acts">
              <button type="button" className="btn btn-sm" onClick={() => void window.cnVideo.retryTranslate(st.wcId).catch((e) => notice(errText(e)))}>
                <Codicon name="refresh" size={13} />
                再试一次
              </button>
            </div>
            {st.trRaw && <RawWords raw={st.trRaw} />}
          </div>
        )}
        <label className="vsearch">
          <Codicon name="search" size={13} />
          <input aria-label="翻成什么语言" placeholder="搜任何语言，比如 越南语、Deutsch" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => !composing(e) && e.key === 'Enter' && q.trim() && void target(found[0]?.code ?? q.trim())} />
        </label>
        <div className="trm-langs vlangs" role="radiogroup" aria-label="翻成">
          {found.map((l) => (
            <button key={l.code} type="button" role="radio" aria-checked={cur === l.code} className={cur === l.code ? 'on' : ''} onClick={() => void target(l.code)}>
              <span className="ck">{cur === l.code && <Codicon name="check" size={12} />}</span>
              {l.name}
            </button>
          ))}
          {!found.length && q.trim() && (
            <button type="button" role="radio" aria-checked={false} onClick={() => void target(q.trim())}>
              <span className="ck" />
              翻成「{q.trim()}」
            </button>
          )}
        </div>
      </div>
      <div className="trm-sec">
        <div className="trm-lab">放在哪</div>
        <div className="seg vseg" role="radiogroup" aria-label="字幕放在哪">
          {(
            [
              ['over', '盖在画面上'],
              ['below', '放在画面下面'],
            ] as const
          ).map(([id, name]) => (
            <button key={id} type="button" role="radio" aria-checked={set.place === id} className={set.place === id ? 'on' : ''} onClick={() => place(id)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        className="trm-row link"
        onClick={() => {
          onClose()
          const h = webHost()
          h?.openPopup('translate')
        }}
      >
        <Codicon name="symbol-color" size={14} />
        <span>译文样式…</span>
        <span className="sp" />
        <span className="t3">和网页翻译同一套</span>
      </button>
      <div className="trm-row">
        <span>打开视频就开字幕</span>
        <span className="sp" />
        <Toggle on={set.autoSubs} label="打开视频就开字幕" onChange={(v) => void setVideoSettings({ autoSubs: v })} />
      </div>
      <div className="trm-row">
        <span>保存字幕全文时附带译文</span>
        <span className="sp" />
        <Toggle on={set.withTranslation} label="保存字幕全文时附带译文" onChange={(v) => void setVideoSettings({ withTranslation: v })} />
      </div>
      <p className="vfoot">{`和网页翻译同一个引擎、同一份缓存；地址栏的翻译图标${keyFor('translate') ? `和 ${keyFor('translate')} ` : ''}在视频页上翻网页（标题、简介、评论）并打开双语字幕。`}</p>
    </div>
  )
}

// ---------------------------------------------------------------- 生成字幕（CN-69 方向 A）

/**
 * 没字幕的视频：一句话说三步和大概用时、花费 +「生成字幕」；生成时写到了哪一步、能停下；出错写原因和「再试一次」。
 * 下面一个方角开关「以后没字幕的视频打开就自动生成」，开一次就记住（设好就收起来）。
 */
function SttBox({ st, target }: { st: VideoState; target: string | null }) {
  const set = useVideoSettings()
  const center = useCenter()
  const notice = (t: string) => webHost()?.notice(t)
  const go = () => void window.cnVideo.transcribe({ wcId: st.wcId }).catch((e) => notice(errText(e)))
  const run = st.stt && !st.stt.error ? st.stt : null
  if (run) {
    const at = STAGES.indexOf(run.stage)
    // 三步的名字和字幕轨一致：听写那一步叫「听写 · Soniox」，正在做写「听写中 · Soniox」，做好的轨叫「English（听写 · Soniox）」
    const names = ['下载音频', '听写 · Soniox', '翻译']
    const doing = ['下载音频中', '听写中 · Soniox', '翻译中']
    return (
      <div className="vstt" data-testid="stt-box">
        <b>正在生成</b>
        {/* 一行放下三步，步与步之间的箭头挂在前一步末尾，放不下整行省略，不会有一行以分隔符开头 */}
        <div className="vstt-steps" data-testid="stt-steps">
          {names.map((n, i) => (
            <span key={n} className={i < at ? 'done' : i === at ? 'cur' : ''}>
              {i < at && <Codicon name="check" size={12} />}
              {i === at ? doing[i] : n}
            </span>
          ))}
        </div>
        <div className="vstt-bar" role="progressbar" aria-valuemin={0} aria-valuemax={3} aria-valuenow={at + 1}>
          <i style={{ width: `${((at + 0.5) / 3) * 100}%` }} />
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void window.cnVideo.stopTranscribe(st.wcId)}>
          <Codicon name="debug-stop" size={13} />
          停止
        </button>
        <p className="vstt-foot">生成后上方新增一条「听出的语言（听写 · Soniox）」，自动选中；保存在库中，换一台 Mac 无需再听写</p>
      </div>
    )
  }
  const min = Math.max(1, Math.round((st.duration || 0) / 540))
  const yuan = ((st.duration || 0) / 3600) * 0.1 * 7.2
  const dur = st.duration ? `${Math.floor(st.duration / 60)} 分 ${Math.round(st.duration % 60)} 秒的视频约 ${min} 分钟，Soniox ${yuan < 0.1 ? '不到 ¥0.1' : `约 ¥${yuan.toFixed(1)}`}。` : ''
  const err = st.stt?.error ? sttErrorView(st.stt.error, st.site) : null
  return (
    <div className="vstt" data-testid="stt-box">
      {/* 要登录 B站、B站字幕没取到时上面已经说了原因，这里不再说「没带字幕」 */}
      {(err || st.subs === 'none') && <b>{err ? '字幕没生成成' : '这个视频没带字幕'}</b>}
      {err ? (
        <div className="aierr vstt-err" data-testid="stt-error">
          <div className="t">
            <Codicon name="error" size={12} className="ic" />
            <span>{err.title}</span>
          </div>
        </div>
      ) : (
        <p>{`下载音频 → Soniox 听写成原文 → 用你设置的 AI 翻译成${langName(target ?? 'zh-CN')}。${dur}`}</p>
      )}
      <div className="vstt-go">
        <button type="button" className="btn btn-sm btn-primary vstt-btn" disabled={!st.sttKey} onClick={go}>
          <Codicon name="mic" size={13} />
          {st.stt?.error ? '再试一次' : '生成字幕'}
        </button>
        {!st.sttKey && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => center?.openAiSettings()}>
            先在设置中填写 Soniox 密钥
            <Codicon name="arrow-right" size={12} />
          </button>
        )}
      </div>
      {err?.raw && <RawWords raw={err.raw} />}
      <label className="vstt-auto">
        <span>以后没字幕的视频打开就自动生成</span>
        <Toggle on={set.autoStt} label="以后没字幕的视频打开就自动生成" onChange={(v) => void setVideoSettings({ autoStt: v }).catch((e) => notice(errText(e)))} />
      </label>
    </div>
  )
}

/** 「看原话 ›」：点开才是英文原话（等宽、能拷），和 AI 出错同一个样子 */
function RawWords({ raw }: { raw: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="aierr">
      <button type="button" className="raw-tg" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? '收起原话' : '查看原始输出'}
        <Codicon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
      </button>
      {open && <pre className="raw">{raw}</pre>}
    </div>
  )
}

// ---------------------------------------------------------------- N 个时刻

/** 选集的名字：合集、分 P、播放列表 */
const EPISODES_KIND = { season: '合集', parts: '分 P', playlist: '播放列表' } as const

/**
 * 选集弹层：头一行合集名（分 P 是视频标题、YouTube 是播放列表名）和「第几集 / 共几集」，下面每集一行：序号、标题、时长，
 * 现在这一集打勾、底色深一点；点一行换过去（网页自己换，不整页打开）。开着时滚到现在这一集
 */
function EpisodesMenu({ st, anchor, onClose }: { st: VideoState; anchor(): Element | null; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null)
  usePlaceIn(box, anchor, { align: 'end', gap: 2 })
  const eps = st.episodes!
  return (
    <div ref={box} className="trm vmenu veplist" role="dialog" aria-label="选集">
      <div className="vephead">
        <span className="truncate" title={eps.title}>
          {eps.title || EPISODES_KIND[eps.kind]}
        </span>
        <span className="t3 mono">{`${eps.current || '–'} / ${eps.items.length}`}</span>
      </div>
      <EpisodeList st={st} onPick={onClose} />
    </div>
  )
}

/** 一集一行（视频条的选集弹层、视频小窗里的选集同一份）；开着时滚到现在这一集 */
export function EpisodeList({ st, onPick }: { st: VideoState; onPick(): void }) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = list.current
    const cur = el?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (el && cur) el.scrollTop = cur.offsetTop - el.clientHeight / 2 + cur.offsetHeight / 2
  }, [])
  const eps = st.episodes
  if (!eps) return null
  return (
    <div ref={list} className="veprows" role="listbox" aria-label={EPISODES_KIND[eps.kind]}>
      {eps.items.map((e) => (
        <button
          key={e.id}
          type="button"
          role="option"
          aria-selected={e.current}
          className={'veprow' + (e.current ? ' on' : '')}
          onClick={() => {
            onPick()
            if (!e.current) void window.cnVideo.episode(st.wcId, e.id).catch((err) => webHost()?.notice(errText(err)))
          }}
        >
          <span className="n mono">{e.current ? <Codicon name="check" size={12} /> : e.index}</span>
          <span className="truncate">{e.title}</span>
          {e.duration > 0 && <span className="d mono">{fmtTime(e.duration)}</span>}
        </button>
      ))}
    </div>
  )
}

function MomentsMenu({ st, wcId, anchor, onClose }: { st: VideoState; wcId: number; anchor(): Element | null; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null)
  usePlaceIn(box, anchor, { align: 'end', gap: 2 })
  const [q, setQ] = useState('')
  /** 设置 › 视频 › 视频工具「时刻列表」：按时间（从前往后）/ 按时间倒序 */
  const latest = useVideoSettings().order === 'latest'
  const chapters = st.chapters.length ? st.chapters : [{ start: 0, title: '' }]
  const list = st.moments.filter((m) => !q.trim() || `${m.text ?? ''} ${m.note}`.toLowerCase().includes(q.trim().toLowerCase()))
  const groups = chapters
    .map((c, i) => {
      const end = chapters[i + 1]?.start ?? Infinity
      const items = list.filter((m) => m.t >= c.start && m.t < end).sort((a, b) => (latest ? b.t - a.t : a.t - b.t))
      return { c, items }
    })
    .filter((g) => g.items.length)
  if (latest) groups.reverse()
  return (
    <div ref={box} className="trm vmenu vmoments" role="dialog" aria-label="时刻">
      <label className="vsearch">
        <Codicon name="search" size={13} />
        <input aria-label="在时刻中搜索" placeholder={`在此视频的 ${st.moments.length} 个时刻中搜索`} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {!st.moments.length && <p className="vnote">{`还没有。按 ${keyFor('video-moment')} 记下这一刻，按 ${keyFor('video-ask')} 框一块问。`}</p>}
      {groups.map(({ c, items }) => (
        <div key={c.start} className="vgroup">
          {c.title && (
            <div className="trm-lab">
              <span className="mono">{fmtTime(c.start)}</span> {c.title}
            </div>
          )}
          {items.slice(0, 3).map((m) => (
            <button
              key={`${m.t}-${m.note}`}
              type="button"
              className="vmrow"
              onClick={() => {
                videoHost()?.cmd(wcId, 'seek', m.t)
                onClose()
              }}
            >
              {m.image ? <img src={`cn-file://vault/${m.image.split('/').map(encodeURIComponent).join('/')}`} alt="" /> : <span className="vth" />}
              <span className="vmt">
                <span className="truncate">{m.text || (m.asked ? '问过 AI' : '记下的时刻')}</span>
                <span className="t3">
                  <span className="mono">{fmtTime(m.t)}</span> · 在《{m.note}》
                </span>
              </span>
            </button>
          ))}
          {items.length > 3 && <span className="vmore">{`还有 ${items.length - 3} 个`}</span>}
        </div>
      ))}
      {st.material && <p className="vfoot">全部的在素材那篇「记下的时刻」里。</p>}
    </div>
  )
}
