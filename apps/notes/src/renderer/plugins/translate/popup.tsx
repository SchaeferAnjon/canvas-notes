/**
 * 「视频和翻译」的小窗中间（设计页「网页栏自己的插件」#v-pop，外壳是插件框架的 PopupShell）：
 * - 视频页（从视频那一条右端的「⋯」打开；视频页上点图标是直接开关视频工具）：视频一段（显示 / 隐藏视频工具 ⌥V、在这个网站上自动显示、字幕四段），
 *   翻译一段（翻成什么、对照 / 只看译文、翻译这一页 ⌥A 开关、译文样式、剪藏时带上译文）。
 * - 别的网页：只有翻译一段，大按钮「翻译这一页 ⌥A」，多一行「总是翻译 <网站>」。
 * 字幕、翻译的设置和设置整页、视频那一条里的字幕菜单是同一份（改哪里都一样）。
 */
import { Codicon } from '@cn/design'
import { useKeys } from '../../keys'
import { openWebRead } from '../../reading/web-bridge'
import { Toggle } from '../../Settings'
import { LANGS, langName, primary, STATE_TEXT, STYLES, type TrPageState, type TrStyle } from '../../../shared/plugins/translate'
import { toolSite, type SubMode } from '../../../shared/video-api'
import { setVideoSettings, useVideoSettings, useVideoState } from '../../video/store'
import { setSiteAuto, setTools, siteOfVideo, useToolsShown } from '../../video/tools'
import { ClipLogo } from '../logos'
import { errText, setPluginSettings, usePageState, usePlugins, webHost } from '../host'
import type { PluginPopupProps, PluginStatus, WebPage } from '../types'
import { EngineLogo, FailBox, ID, settingsNow, toggleTranslate, useEngines } from './shared'

const SUB_MODES: readonly (readonly [SubMode, string])[] = [
  ['bi', '双语'],
  ['tr', '译文'],
  ['orig', '原文'],
  ['off', '关'],
]

/** 小窗中间：视频页先视频一段，再翻译一段 */
export function VtPopup({ page, onClose, onNotice }: PluginPopupProps) {
  const st = useVideoState(page?.wcId)
  return (
    <div className="vtp">
      {st && page && <VideoSection page={page} />}
      {st && <div className="ps-hr" />}
      <TranslateSection page={page} video={!!st} onClose={onClose} onNotice={onNotice} />
    </div>
  )
}

function VideoSection({ page }: { page: WebPage }) {
  const K = useKeys()
  const st = useVideoState(page.wcId)
  const on = useToolsShown(page.wcId)
  const set = useVideoSettings()
  if (!st) return null
  const site = siteOfVideo(st)
  const mode = async (m: SubMode) => {
    await setVideoSettings({ mode: m }).catch((e) => webHost()?.notice(errText(e)))
    void window.cnVideo.useTrack(st.wcId, m === 'off' ? '__off' : '__on')
  }
  return (
    <div className="ps-sec" role="group" aria-label="视频">
      <div className="ps-lab">视频</div>
      <button type="button" className="ps-big vtp-first" onClick={() => setTools(page.wcId, !on)}>
        {on ? '隐藏视频工具' : '显示视频工具'}
        {K('video-tools') && <span className="k">{K('video-tools')}</span>}
      </button>
      {site && (
        <div className="ps-row vtp-gap">
          <Codicon name="globe" size={16} />
          <span className="truncate">{`在 ${site} 上自动显示`}</span>
          <span className="r">
            <Toggle on={set.tools === 'last' && set.toolSites.includes(site)} label={`在 ${site} 上自动显示视频工具`} onChange={(v) => void setSiteAuto(site, v).catch((e) => webHost()?.notice(errText(e)))} />
          </span>
        </div>
      )}
      <div className="ps-row">
        <Codicon name="comment" size={16} />
        <span>字幕</span>
        <span className="r">
          <span className="seg vtp-seg" role="radiogroup" aria-label="字幕怎么显示">
            {SUB_MODES.map(([id, name]) => (
              <button key={id} type="button" role="radio" aria-checked={set.mode === id} className={set.mode === id ? 'on' : ''} onClick={() => void mode(id)}>
                {name}
              </button>
            ))}
          </span>
        </span>
      </div>
    </div>
  )
}

function TranslateSection({ page, video, onClose, onNotice }: { page: WebPage | null; video: boolean; onClose(): void; onNotice(t: string): void }) {
  const K = useKeys()
  usePlugins()
  const s = settingsNow()
  const tr = usePageState<TrPageState>(page?.wcId, ID)
  const vst = useVideoState(page?.wcId)
  const [engines] = useEngines(false, [s.engineMode, s.pick, s.engineOrder.join()])
  const set = (patch: Record<string, unknown>) => void setPluginSettings(ID, patch).catch((e) => onNotice(errText(e)))
  const on = !!tr?.on
  const failure = on ? (tr.blocked ?? (tr.failed && tr.error ? tr.error : undefined)) : undefined
  const site = toolSite(page?.url)
  // 原文是什么：视频看字幕的语言，网页看网页报上来的
  const src = video && vst?.track ? vst.track.replace(/^ai-/, '').replace(/#(auto|stt)$/, '') : tr?.pageLang
  const srcName = src ? (LANGS.find((l) => primary(l.code) === primary(src))?.name ?? langName(src)) : null
  const k = K('translate')
  const off = !s.scope.web
  return (
    <div className="ps-sec" role="group" aria-label="翻译">
      <div className="ps-lab">
        翻译
        {video && <span className="r">网页和字幕</span>}
      </div>
      {failure && (
        <div className="vtp-fail">
          <FailBox error={failure} failed={tr?.failed ?? 0} engines={engines} page={page} retryAt={tr?.retryAt} onDone={onClose} onNotice={onNotice} />
        </div>
      )}
      <div className="vtp-lang">
        {srcName && (
          <>
            <span className="src truncate">{srcName}</span>
            <Codicon name="arrow-right" size={14} />
          </>
        )}
        <span className="vtp-sel">
          <select aria-label="翻成" value={LANGS.some((l) => l.code === s.target) ? s.target : ''} onChange={(e) => set({ target: e.currentTarget.value })}>
            {!LANGS.some((l) => l.code === s.target) && <option value="">{s.target}</option>}
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
          <Codicon name="chevron-down" size={12} className="cv" />
        </span>
        <span className="seg vtp-seg vtp-disp" role="radiogroup" aria-label="译文怎么显示">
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
      {video ? (
        <div className="ps-row vtp-gap">
          <Codicon name="whole-word" size={16} />
          <span>翻译这一页</span>
          <span className="r">
            {k && <span className="vtp-kbd">{k}</span>}
            <Toggle on={on} label="翻译这一页" disabled={off} onChange={() => toggleTranslate(page)} />
          </span>
        </div>
      ) : (
        <button
          type="button"
          className="ps-big"
          disabled={!page?.url || tr?.pdf || off}
          onClick={() => {
            toggleTranslate(page)
            onClose()
          }}
        >
          {on ? '恢复原文' : '翻译这一页'}
          {k && <span className="k">{k}</span>}
        </button>
      )}
      <div className={'ps-row' + (video ? '' : ' vtp-gap')}>
        <Codicon name="symbol-color" size={16} />
        <span>译文样式</span>
        <span className="r vtp-sel plain">
          <select aria-label="译文样式" value={s.style} disabled={s.display === 'only'} onChange={(e) => set({ style: e.currentTarget.value as TrStyle })}>
            {STYLES.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <Codicon name="chevron-down" size={12} className="cv" />
        </span>
      </div>
      {!video && site && (
        <div className="ps-row">
          <Codicon name="globe" size={16} />
          <span className="truncate">{`总是翻译 ${site}`}</span>
          <span className="r">
            <Toggle on={s.sites.includes(site)} label={`总是翻译 ${site}`} onChange={(v) => set({ sites: v ? [...s.sites, site] : s.sites.filter((x) => x !== site) })} />
          </span>
        </div>
      )}
      <div className="ps-row">
        <span className="ci vtp-logo">
          <ClipLogo size={16} />
        </span>
        <span>剪藏时带上译文</span>
        <span className="r">
          <Toggle on={s.clipWithTranslation} label="剪藏时带上译文" onChange={(v) => set({ clipWithTranslation: v })} />
        </span>
      </div>
      {!video && page?.url && !tr?.pdf && (
        <button
          type="button"
          className="ps-row vtp-link"
          onClick={() => {
            const el = webHost()?.view()
            onClose()
            if (el) openWebRead(el).catch((e) => onNotice(errText(e)))
          }}
        >
          <Codicon name="book" size={16} />
          <span>在中间栏左右对照读</span>
        </button>
      )}
    </div>
  )
}

/** 小窗右上：这一页没翻成时写几段没翻成（黄点）；默认不写字 */
export function useVtStatus(page: WebPage | null): PluginStatus | null {
  const tr = usePageState<TrPageState>(page?.wcId, ID)
  if (!tr?.on) return null
  if (tr.blocked) return { text: '没翻成', tone: 'warn' }
  if (tr.failed) return { text: `${tr.failed} 段没翻成`, tone: 'warn' }
  return null
}

/** 小窗底下右边：现在用哪家翻（标志 + 名字） */
export function VtFoot() {
  usePlugins()
  const s = settingsNow()
  const [engines] = useEngines(false, [s.engineMode, s.pick, s.engineOrder.join()])
  if (!engines) return null
  const used = (engines.lastUsed && engines.list.find((e) => e.id === engines.lastUsed && e.state === 'ok')?.id) || engines.current
  const e = used ? engines.list.find((x) => x.id === used) : null
  if (!e) {
    // 指定了一家、它用不了：写指定的那家和为什么（原来菜单底下那句）
    const pick = s.engineMode === 'pick' ? engines.list.find((x) => x.id === s.pick) : null
    return <span className="truncate">{pick ? `指定用 ${pick.name}（${STATE_TEXT[pick.state]}）` : '没有能用的翻译引擎'}</span>
  }
  const label = used === engines.current && engines.label ? engines.label : e.kind === 'api' ? `${e.name} API` : e.name
  return (
    <>
      <EngineLogo id={e.id} size={14} />
      <span className="truncate">{label}</span>
    </>
  )
}
