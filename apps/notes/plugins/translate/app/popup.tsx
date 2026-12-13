/**
 * 「翻译」的小窗中间（外壳是插件框架的 PopupShell；照 Fable 那份翻译设计 #pop，入口照它推荐的方向 1：网页栏这颗只管网页，笔记、PDF 的翻译在它们自己那里）：
 * 翻译对象（网页这一格：名字、网站，开着翻译时一个绿点）→ 原文语言 → 翻成什么、对照 / 只看译文 → 一颗大按钮（翻译网页 / 显示原文 / 重试，右边 ⌥A）
 * → 子功能：译文样式（点开七格带预览）、阅读视图、剪藏时带上译文、总是翻译这个网站。底下左边「设置」（外壳），右边用哪家翻译服务（TrFoot）。
 * 右上状态（useTrStatus）：正在翻译 3 / 4、已翻译 · 4 段（绿点）、4 段未翻译（红点）。点大按钮小窗不收，翻的进度就在右上看。
 * 视频页上大按钮照旧网页和字幕一起翻（toggleTranslate 交给视频那颗的 toggleVideoTranslate），翻译对象那一格写「网页和字幕」。
 */
import type { PluginPopupProps, PluginStatus, WebPage } from '@cn/plugin-api/app'
import { Codicon, Toggle } from '@cn/plugin-api/ui'
import { LANGS, langName, primary, STATE_TEXT, type TrPageState } from '@cn/plugin-api/translate'
import { useState } from 'react'
import { ctx } from './ctx'
import { EngineLogo, FailBox, ID, settingsNow, StyleTiles, styleLabel, toggleTranslate, useEngines } from './shared'

/** 网页的网站（去掉 www.）：「总是翻译 deeplearn.example」 */
function toolSite(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) && u.hostname ? u.hostname.replace(/^www\./, '') : null
  } catch {
    return null
  }
}

/** 剪藏那颗的彩色图标（「剪藏时带上译文」那一行） */
function ClipLogo() {
  const L = ctx().logoOf('clip')
  return L ? <L size={16} /> : null
}

/** 这一页没翻成的原因：一开就不能用的（blocked），或者最近一段没翻成的 */
const failureOf = (tr: TrPageState | undefined) => (tr?.on ? (tr.blocked ?? (tr.failed && tr.error ? tr.error : undefined)) : undefined)

export function TrPopup({ page, onClose, onNotice }: PluginPopupProps) {
  const c = ctx()
  c.useInfo()
  const s = settingsNow()
  const tr = c.web.usePageState<TrPageState>(page?.wcId)
  const vst = c.useVideoPage(page?.wcId)
  const video = !!vst
  const [engines] = useEngines(false, [s.engineMode, s.pick, s.engineOrder.join()])
  const [styles, setStyles] = useState(false)
  const set = (patch: Record<string, unknown>) => void c.setSettings(patch).catch((e) => onNotice(c.errText(e)))
  const on = !!tr?.on
  const failure = failureOf(tr)
  const site = toolSite(page?.url)
  // 原文是什么：视频看字幕的语言，网页看网页报上来的
  const src = video && vst?.track ? vst.track.replace(/^ai-/, '').replace(/#(auto|stt)$/, '') : tr?.pageLang
  const srcName = src ? (LANGS.find((l) => primary(l.code) === primary(src))?.name ?? langName(src)) : null
  const k = c.commands.useKey('translate')
  const off = !s.scope.web
  const big = failure ? '重试' : on ? '显示原文' : '翻译网页'
  const run = () => {
    if (!page) return
    if (failure) c.web.command(page.wcId, 'retryAll')
    else toggleTranslate(page)
  }
  return (
    <div className="vtp trp">
      <div className="ps-sec">
        <div className={'trp-card' + (on ? ' on' : '')} role="group" aria-label="翻译对象">
          <span className="k">
            <Codicon name="globe" size={13} />
            {video ? '网页和字幕' : '网页'}
            {on && !failure && <i className="trp-dot" aria-label="已开启翻译" />}
          </span>
          <b className="truncate">{page?.title || site || page?.url}</b>
          {site && <span className="u truncate">{site}</span>}
        </div>
        <div className="vtp-lang trp-lang">
          {srcName && (
            <>
              <span className="src truncate">{srcName}</span>
              <Codicon name="arrow-right" size={14} />
            </>
          )}
          <span className="vtp-sel">
            <select aria-label="翻译成" value={LANGS.some((l) => l.code === s.target) ? s.target : ''} onChange={(e) => set({ target: e.currentTarget.value })}>
              {!LANGS.some((l) => l.code === s.target) && <option value="">{s.target}</option>}
              {LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
            <Codicon name="chevron-down" size={12} className="cv" />
          </span>
          <span className="seg vtp-seg vtp-disp" role="radiogroup" aria-label="显示方式">
            {(
              [
                ['below', '对照'],
                ['only', '只看译文'],
              ] as const
            ).map(([id, name]) => (
              <button key={id} type="button" role="radio" aria-checked={s.display === id} className={s.display === id ? 'on' : ''} onClick={() => set({ display: id })}>
                {name}
              </button>
            ))}
          </span>
        </div>
        {failure && (
          <div className="vtp-fail trp-fail">
            <FailBox error={failure} failed={tr?.failed ?? 0} engines={engines} page={page} retryAt={tr?.retryAt} onNotice={onNotice} />
          </div>
        )}
        <button type="button" className={'ps-big trp-big' + (on && !failure ? ' soft' : '')} disabled={!page?.url || tr?.pdf || off} onClick={run}>
          {big}
          {k && <span className="k">{k}</span>}
        </button>
        {off && <div className="ps-dest">网页翻译已关闭</div>}
      </div>
      <div className="trp-subs">
        <button type="button" className="ps-row trp-row" aria-expanded={styles} disabled={s.display === 'only'} onClick={() => setStyles(!styles)}>
          <Codicon name="symbol-color" size={16} />
          <span>译文样式</span>
          <span className="r">
            {s.display === 'only' ? '只看译文' : styleLabel(s.style)}
            <Codicon name={styles ? 'chevron-up' : 'chevron-down'} size={12} />
          </span>
        </button>
        {styles && s.display !== 'only' && <StyleTiles value={s.style} onChange={(x) => set({ style: x })} />}
        {page?.url && !tr?.pdf && !video && (
          <button
            type="button"
            className="ps-row trp-row"
            onClick={() => {
              // 阅读视图开在中间栏：小窗收起
              const opening = c.webPanel.openReader()
              onClose()
              opening.catch((e) => onNotice(c.errText(e)))
            }}
          >
            <Codicon name="book" size={16} />
            <span>阅读视图</span>
            <span className="r">
              原文和译文并排
              <Codicon name="chevron-right" size={12} />
            </span>
          </button>
        )}
        <div className="ps-row trp-row">
          <span className="ci vtp-logo">
            <ClipLogo />
          </span>
          <span>剪藏时带上译文</span>
          <span className="r">
            <Toggle on={s.clipWithTranslation} label="剪藏时带上译文" onChange={(v) => set({ clipWithTranslation: v })} />
          </span>
        </div>
        {site && (
          <div className="ps-row trp-row">
            <Codicon name="globe" size={16} />
            <span className="truncate">{`总是翻译 ${site}`}</span>
            <span className="r">
              <Toggle on={s.sites.includes(site)} label={`总是翻译 ${site}`} onChange={(v) => set({ sites: v ? [...s.sites, site] : s.sites.filter((x) => x !== site) })} />
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

/** 小窗右上：正在翻译 3 / 4（灰点）、已翻译 · 4 段（绿点）、4 段未翻译（红点）；没开翻译不写字 */
export function useTrStatus(page: WebPage | null): PluginStatus | null {
  const tr = ctx().web.usePageState<TrPageState>(page?.wcId)
  if (!tr?.on) return null
  if (tr.blocked) return { text: '未翻译', tone: 'err' }
  if (tr.busy) return { text: `正在翻译 ${tr.done} / ${tr.done + tr.busy + tr.failed}`, tone: 'off' }
  if (tr.failed) return { text: `${tr.failed} 段未翻译`, tone: 'err' }
  if (tr.done) return { text: `已翻译 · ${tr.done} 段`, tone: 'ok' }
  return null
}

/** 小窗底下右边：现在用哪家翻（标志 + 名字） */
export function TrFoot() {
  ctx().useInfo()
  const s = settingsNow()
  const [engines] = useEngines(false, [s.engineMode, s.pick, s.engineOrder.join()])
  if (!engines) return null
  const used = (engines.lastUsed && engines.list.find((e) => e.id === engines.lastUsed && e.state === 'ok')?.id) || engines.current
  const e = used ? engines.list.find((x) => x.id === used) : null
  if (!e) {
    // 指定了一家、它用不了：写指定的那家和为什么
    const pick = s.engineMode === 'pick' ? engines.list.find((x) => x.id === s.pick) : null
    return <span className="truncate">{pick ? `${pick.name}（${STATE_TEXT[pick.state]}）` : '没有可用的翻译服务'}</span>
  }
  const label = used === engines.current && engines.label ? engines.label : e.kind === 'api' ? `${e.name} API` : e.name
  return (
    <>
      <EngineLogo id={e.id} size={14} />
      <span className="truncate">{label}</span>
    </>
  )
}
