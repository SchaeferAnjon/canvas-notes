/**
 * 「视频」的小窗中间（外壳是插件框架的 PopupShell；task-0cdg7，设计页「自带插件六个」视频一节）。点网页栏的图标先出这个小窗，视频条从这里开：
 * - 这一页的视频：标题、播到哪 / 多长、大按钮「显示视频条 ⌥V」（开着时「隐藏视频条」）、「在 <网站> 上自动显示」（同一网站照上次）；
 *   在合集、分 P、播放列表里时多一行「选集 · 第几 / 共几」，点开就地列出每一集（task-9cgge；视频条窄于 470 时选集收在这里）。
 * - 字幕：字幕语言（这个视频有的几条字幕，能换，最后一项「关」）、字幕翻译开关、开着时翻成什么和「双语 / 只看译文」；
 *   没有字幕时写「这个视频没有字幕」和「生成字幕」，生成中写到了哪一步；没翻成时写几句没翻成和「再试一次」。
 * - 时刻：这个视频记下的时刻，点一条跳到那一秒；下面「记下这一刻 ⌥S」「框一块问 ⌥D」。
 * 不是视频页：只写「这一页没有视频」，底下「设置」照旧。
 * 字幕怎么显示、翻成什么和视频条上的字幕菜单同一套（renderer/video/subs.ts），翻成什么是「翻译」插件的设置（网页、字幕共用）。
 */
import { fmtTime, type VideoPage } from '@cn/plugin-api'
import type { PluginPopupProps, PluginStatus, WebPage } from '@cn/plugin-api/app'
import { Codicon, Toggle } from '@cn/plugin-api/ui'
import { useLayoutEffect, useRef, useState } from 'react'
import { ctx } from './ctx'

type VideoState = VideoPage

const STAGES = ['download', 'listen', 'translate'] as const

/** 这一轮翻完了还有几句没翻成（在翻的时候不算；同视频条） */
const trFailed = (st: VideoState) => (st.target && !st.translating && st.trFailed > 0 ? st.trFailed : 0)

export function VideoPopup({ page, onClose }: PluginPopupProps) {
  const st = ctx().video.useState(page?.wcId)
  if (!page || !st)
    return (
      <div className="ps-sec vdp-none" role="status">
        <Codicon name="device-camera-video" size={20} />
        <span>这一页没有视频</span>
      </div>
    )
  return (
    <div className="vtp vdp">
      <NowSection page={page} st={st} />
      <div className="ps-hr" />
      <SubsSection st={st} />
      <div className="ps-hr" />
      <MomentsSection st={st} onClose={onClose} />
    </div>
  )
}

/** 这一页的视频：标题、播到哪、开关视频条、这个网站自动显示 */
function NowSection({ page, st }: { page: WebPage; st: VideoState }) {
  const V = ctx().video
  const K = ctx().commands.useKeys()
  const on = V.strip.useShown(page.wcId)
  const set = V.useSettings()
  const tick = V.useTick(page.wcId)
  const site = V.siteOf(st)
  const dur = st.duration || tick?.duration || 0
  const meta = [dur ? `${fmtTime(tick?.t ?? 0)} / ${fmtTime(dur)}` : '', st.channel].filter(Boolean).join(' · ')
  return (
    <div className="ps-sec" role="group" aria-label="这一页的视频">
      <div className="vdp-now">
        <span className="vdp-title truncate">{st.title || '视频'}</span>
        {/* 视频的说明（多长、频道）和字幕轨一起读来：在读时先留着这一行的高，读好了不往下推（task-99etn） */}
        {(meta || (st.subs === 'loading' && !st.tracks.length)) && <span className="vdp-meta truncate">{meta || '\u00a0'}</span>}
      </div>
      <button type="button" className="ps-big" aria-pressed={on} onClick={() => V.strip.set(page.wcId, !on)}>
        {on ? '隐藏视频条' : '显示视频条'}
        {K('video-tools') && <span className="k">{K('video-tools')}</span>}
      </button>
      {st.episodes && <EpisodesRow st={st} />}
      {site && (
        <div className="ps-row vtp-gap">
          <Codicon name="globe" size={16} />
          <span className="truncate">{`在 ${site} 上自动显示`}</span>
          <span className="r">
            <Toggle on={set.tools === 'last' && set.toolSites.includes(site)} label={`在 ${site} 上自动显示视频条`} onChange={(v) => void V.strip.setSiteAuto(site, v).catch((e) => ctx().notice(ctx().errText(e)))} />
          </span>
        </div>
      )}
    </div>
  )
}

/** 选集一行：合集名、第几 / 共几；点了就地展开每一集（和视频条的选集弹层同一份列表） */
function EpisodesRow({ st }: { st: VideoState }) {
  const [open, setOpen] = useState(false)
  const { EpisodeList } = ctx().video
  const eps = st.episodes!
  return (
    <>
      <button type="button" className="ps-row vdp-eps" aria-expanded={open} aria-label={`选集 ${eps.current}/${eps.items.length}`} onClick={() => setOpen(!open)}>
        <Codicon name="list-ordered" size={16} />
        <span className="truncate">{eps.title || '选集'}</span>
        <span className="r t3 mono">
          {`${eps.current || '–'} / ${eps.items.length}`}
          <Codicon name={open ? 'chevron-up' : 'chevron-down'} size={12} />
        </span>
      </button>
      {open && <EpisodeList st={st} onPick={() => setOpen(false)} />}
    </>
  )
}

/**
 * 字幕：语言、字幕翻译、翻成什么、双语还是只看译文；没有字幕、生成中、没翻成各写一句。
 * 在读字幕时照读好以后的那几行排（第一行写「读取字幕」，后面几行灰着不能点），读好了这一段不变高，底下「时刻」和「视频 设置」不挪；
 * 读完发现没有字幕时，这一段留着读的时候的高（只在这一次打开小窗里），一样不挪。以前读完这一段变高 66 像素，刚开小窗就去点「设置」的会点空（task-99etn）
 */
function SubsSection({ st }: { st: VideoState }) {
  const V = ctx().video
  ctx().plugins.use()
  const set = V.useSettings()
  const off = set.mode === 'off' || st.off
  const trOn = !off && (set.mode === 'bi' || set.mode === 'tr')
  const target = st.target ?? V.subs.target()
  const { langs: LANGS, langName } = V.subs
  const progress = trOn && st.target && st.translating && st.total ? `已翻译 ${st.translated}/${st.total} 句` : ''
  const loading = !st.tracks.length && st.subs === 'loading' && !(st.stt && !st.stt.error)
  const box = useRef<HTMLDivElement>(null)
  const [keep, setKeep] = useState(0)
  useLayoutEffect(() => {
    if (loading && box.current) setKeep(box.current.offsetHeight)
  }, [loading, trOn])
  return (
    <div className="ps-sec" role="group" aria-label="字幕" ref={box} style={!loading && !st.tracks.length && keep ? { minHeight: keep } : undefined}>
      <div className="ps-lab">
        字幕
        {progress && <span className="r">{progress}</span>}
      </div>
      {st.tracks.length || loading ? (
        <>
          {loading ? (
            <div className="ps-row">
              <Codicon name="loading" size={16} className="spin" />
              <span>读取字幕</span>
            </div>
          ) : (
            <div className="ps-row">
              <Codicon name="comment" size={16} />
              <span>字幕语言</span>
              <span className="r vtp-sel plain">
                {/* YouTube 自动生成的那条名字里自己带「(auto-generated)」，不再加；B 站的 AI 字幕名字里没写，补一句 */}
                <select aria-label="字幕语言" value={off ? '__off' : (st.track ?? '')} onChange={(e) => (e.currentTarget.value === '__off' ? void V.subs.setMode(st.wcId, 'off') : void V.subs.pickTrack(st.wcId, e.currentTarget.value, set.mode, st.off))}>
                  {st.tracks.map((t) => (
                    <option key={V.trackId(t)} value={V.trackId(t)}>
                      {t.name + (t.auto && st.site === 'bilibili' ? ` · ${V.autoName('bilibili')}` : '')}
                    </option>
                  ))}
                  <option value="__off">关</option>
                </select>
                <Codicon name="chevron-down" size={12} className="cv" />
              </span>
            </div>
          )}
          <div className="ps-row">
            <Codicon name="whole-word" size={16} />
            <span>字幕翻译</span>
            <span className="r">
              <Toggle on={trOn} disabled={off || loading} label="字幕翻译" onChange={(v) => void V.subs.setMode(st.wcId, v ? 'bi' : 'orig')} />
            </span>
          </div>
          {trOn && (
            <div className="vtp-lang vdp-lang">
              <span className="vtp-sel">
                <select aria-label="字幕翻成" disabled={loading} value={LANGS.some((l) => l.code === target) ? target : ''} onChange={(e) => void V.subs.setTarget(e.currentTarget.value)}>
                  {!LANGS.some((l) => l.code === target) && <option value="">{langName(target)}</option>}
                  {LANGS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <Codicon name="chevron-down" size={12} className="cv" />
              </span>
              <span className="seg vtp-seg vtp-disp" role="radiogroup" aria-label="字幕怎么显示">
                {(
                  [
                    ['bi', '双语'],
                    ['tr', '只看译文'],
                  ] as const
                ).map(([id, name]) => (
                  <button key={id} type="button" role="radio" aria-checked={set.mode === id} disabled={loading} className={set.mode === id ? 'on' : ''} onClick={() => void V.subs.setMode(st.wcId, id)}>
                    {name}
                  </button>
                ))}
              </span>
            </div>
          )}
          {trOn && trFailed(st) > 0 && (
            <div className="ps-row vdp-warn" role="alert">
              <Codicon name="warning" size={16} />
              <span className="truncate">{`${st.trFailed} 句没翻成`}</span>
              <span className="r">
                <button type="button" className="sa-btn" onClick={() => void V.subs.retryTranslate(st.wcId).catch((e) => ctx().notice(ctx().errText(e)))}>
                  再试一次
                </button>
              </span>
            </div>
          )}
        </>
      ) : (
        <NoSubs st={st} />
      )}
    </div>
  )
}

/** 没有字幕（或在读、要登录、生成中）：一行字，右边能做的那一颗 */
function NoSubs({ st }: { st: VideoState }) {
  const V = ctx().video
  const run = st.stt && !st.stt.error ? st.stt : null
  if (run) {
    const at = STAGES.indexOf(run.stage)
    return (
      <div className="ps-row">
        <Codicon name="loading" size={16} className="spin" />
        <span className="truncate">{`生成字幕 ${at + 1}/3 · ${['下载音频', '听写', '翻译'][at]}`}</span>
        <span className="r">
          <button type="button" className="sa-btn" onClick={() => void V.subs.stopTranscribe(st.wcId)}>
            停止
          </button>
        </span>
      </div>
    )
  }
  const text = st.subs === 'login' ? `登录 B站后可用 ${V.autoName('bilibili')}` : st.stt?.error ? '字幕没生成成' : '这个视频没有字幕'
  return (
    <div className="ps-row">
      <Codicon name="comment" size={16} />
      <span className="truncate">{text}</span>
      <span className="r">
        {st.sttKey ? (
          <button type="button" className="sa-btn" onClick={() => void V.subs.transcribe(st.wcId).catch((e) => ctx().notice(ctx().errText(e)))}>
            {st.stt?.error ? '再试一次' : '生成字幕'}
          </button>
        ) : (
          <button type="button" className="sa-btn" onClick={() => ctx().nav.openAiSettings()}>
            填写 Soniox 密钥
          </button>
        )}
      </span>
    </div>
  )
}

/** 时刻：这个视频记下的，点一条跳到那一秒；下面记下这一刻、框一块问 */
function MomentsSection({ st, onClose }: { st: VideoState; onClose(): void }) {
  const K = ctx().commands.useKeys()
  const latest = ctx().video.useSettings().order === 'latest'
  const list = [...st.moments].sort((a, b) => (latest ? b.t - a.t : a.t - b.t))
  const act = (a: 'moment' | 'ask') => {
    onClose()
    ctx().video.run(a, st.wcId)
  }
  return (
    <div className="ps-sec" role="group" aria-label="时刻">
      <div className="ps-lab">
        时刻
        {list.length > 0 && <span className="r">{`${list.length} 个`}</span>}
      </div>
      {list.length ? (
        <div className="vdp-moments" role="list" aria-label="记下的时刻">
          {list.map((m, i) => (
            <button
              key={`${m.t}-${i}`}
              type="button"
              role="listitem"
              className="vdp-m"
              onClick={() => {
                ctx().video.seek(st.wcId, m.t)
                onClose()
              }}
            >
              <span className="vdp-t">{fmtTime(m.t)}</span>
              <span className="truncate">{m.text || (m.asked ? '问过 AI' : '记下的时刻')}</span>
              {m.asked && <Codicon name="comment-discussion" size={14} className="vdp-asked" />}
            </button>
          ))}
        </div>
      ) : (
        <p className="ps-dest vdp-empty">没有时刻</p>
      )}
      <div className="vdp-acts">
        <button type="button" className="vdp-act" onClick={() => act('moment')}>
          <Codicon name="device-camera" size={14} />
          <span className="truncate">记下这一刻</span>
          {K('video-moment') && <kbd>{K('video-moment')}</kbd>}
        </button>
        <button type="button" className="vdp-act" onClick={() => act('ask')}>
          <Codicon name="screen-full" size={14} />
          <span className="truncate">框一块问</span>
          {K('video-ask') && <kbd>{K('video-ask')}</kbd>}
        </button>
      </div>
    </div>
  )
}

/** 小窗右上：生成字幕到哪一步、字幕翻到百分之几、几句没翻成（黄点）；平时不写字 */
export function useVideoStatus(page: WebPage | null): PluginStatus | null {
  const st = ctx().video.useState(page?.wcId)
  if (!st) return null
  if (st.stt && !st.stt.error) return { text: `生成字幕 ${STAGES.indexOf(st.stt.stage) + 1}/3` }
  if (trFailed(st)) return { text: `${st.trFailed} 句没翻成`, tone: 'warn' }
  if (st.subs === 'loading') return { text: '读取字幕' }
  return null
}
