/**
 * 受信任的插件在窗口里另外拿到的几样（'@cn/plugin-api' 的 AppVideo、AppPairing、AppClip 和 keys、nav、plugins、vault、time、ui，task-ubzwo A 线）：
 * 都是软件已有的那一套（视频、网页配对、剪进配对的那篇、快捷键、设置的跳转），这里只接成插件看得懂的样子；trusted-app.ts 拼进 AppContext。
 * 插件只经这一层用，不引软件里面的代码。
 */
import type { AppClip, AppPairing, AppVideo, VideoPage } from '@cn/plugin-api'
import type { AppContext } from '@cn/plugin-api/app'
import { INBOX, mdUrl, titleOf } from '../../../shared/layout'
import { catName } from '../../../shared/categories'
import { onVaultLang } from '../../../shared/i18n/vault'
import { isWholeBook } from '../../../shared/read-along'
import { clock, dateText } from '../../../shared/when'
import { autoName, safeTitle, timeUrl, trackId, videoCardMd, videoOf, watchUrl } from '../../../shared/video'
import type { VideoState } from '../../../shared/video-api'
import { app } from '../../ctx/actions'
import { openAiSettings } from '../../ai-chat-host'
import { AiIcon } from '../../engine-logo'
import { headOf, pairOf, positionOf, usePairs, usePositions } from '../../read-along/store'
import { openSettingsAt, openSettingsPage } from '../../settings/jump'
import { useUpdateState } from '../../update'
import { vaultName } from '../../vault-name'
import { runVideoKey } from '../../video/keys'
import { setVideoSettings, useTick, useVideoSettings, useVideoState, videoHost, videoSettingsNow, videoStateOf } from '../../video/store'
import { pickSubTrack, setSubMode, setSubTarget } from '../../video/subs'
import { setSiteAuto, setTools, siteOfVideo, toggleTools, useToolsShown } from '../../video/tools'
import { EpisodeList } from '../../video/VideoStrip'
import { ClipMenu } from '../../web/ClipMenu'
import { clipBusy, clipThisPage, pageClipOf, shotPiece, useClipBusy, withClipBusy, anchorAt } from '../../web-notes/clip-page'
import { clipExternal, clipMdOf, clipPiece, noteForExternal, noticeErr, notesNow, openPaired, pageClipped, pageDestFor, peekNote, pickTarget, showWebNotes, targetNow } from '../../web-notes/flow'
import { lineMd } from '../../../shared/chrome-ext'
import { useSiteHistory } from '../../web-notes/site-history'
import { useTargets } from '../../web-notes/target'
import { onPlugins, pluginInfo, setPluginSettings, usePlugins, webHost } from '../host'
import { LANGS, langName } from '@cn/plugin-api/translate'
import { trSettings } from '../services'
import { closePluginSettings, openPluginSettings } from '../settings-page'

/** 插件看到的一页视频就是软件记着的那一份（多出来的几样插件不用） */
const asPage = (st: VideoState | null): VideoPage | null => st

const video: AppVideo = {
  of: (url) => videoOf(url),
  watchUrl: (v) => watchUrl(v),
  timeUrl: (v, t) => timeUrl(v, t),
  cardMd: (v, meta, cover, opts) => videoCardMd(v, meta, cover, opts),
  async meta(url) {
    const m = await window.cnVideo.meta(url)
    return m && { title: m.title, channel: m.channel, duration: m.duration, cover: m.cover ?? null }
  },
  state: async (wcId) => asPage(await window.cnVideo.state(wcId)),
  useState: (wcId) => asPage(useVideoState(wcId)),
  stateOf: (wcId) => asPage(videoStateOf(wcId)),
  useTick: (wcId) => useTick(wcId),
  siteOf: (st) => siteOfVideo(st as VideoState),
  useSettings: () => useVideoSettings(),
  settings: () => window.cnVideo.settings(),
  async setSettings(patch) {
    await setVideoSettings(patch)
    return videoSettingsNow()
  },
  strip: { useShown: (wcId) => useToolsShown(wcId), set: (wcId, on) => setTools(wcId, on), toggle: (wcId) => toggleTools(wcId), setSiteAuto: (site, on) => setSiteAuto(site, on) },
  subs: {
    setMode: (wcId, mode) => setSubMode(wcId, mode),
    setTarget: (code) => setSubTarget(code),
    pickTrack: (wcId, id, mode, off) => pickSubTrack(wcId, id, mode, off),
    retryTranslate: (wcId) => window.cnVideo.retryTranslate(wcId),
    transcribe: (wcId) => window.cnVideo.transcribe({ wcId }),
    stopTranscribe: (wcId) => window.cnVideo.stopTranscribe(wcId),
    target: () => trSettings().target,
    langs: LANGS,
    langName: (code) => langName(code),
  },
  run: (action, wcId) => runVideoKey(action, wcId),
  async momentTo(m, to) {
    const ref = videoOf(m.url)
    if (!ref) throw new Error('不是视频网页')
    const url = watchUrl(ref)
    const path = await noteForExternal(url, safeTitle(m.title), to, { 视频: url }) // 不翻：写进文件的属性名
    return window.cnVideo.externalMoment(m, path)
  },
  seek: (wcId, t) => videoHost()?.cmd(wcId, 'seek', t),
  autoName: (site) => autoName(site),
  trackId: (t) => trackId(t),
  EpisodeList: ({ st, onPick }) => <EpisodeList st={st as VideoState} onPick={onPick} />,
}

const pairing: AppPairing = {
  use() {
    useTargets()
    usePositions()
    usePairs()
  },
  target: (url) => targetNow(url),
  usePairs: () => [...usePairs()],
  book: (note) => pairOf(note) ?? null,
  wholeSite: (book) => isWholeBook(book),
  readAt(book) {
    const pos = positionOf(book)
    return pos && pos.url.startsWith(book.replace(/\/$/, '')) ? headOf(pos) : null
  },
  pick: (url, title, fresh) => pickTarget(url, title, fresh),
  open: (path) => openPaired(path),
  showNotes: (path) => showWebNotes(path),
  peek: (path, md) => peekNote(path, md),
  notes: () => notesNow(),
  useSiteHistory: (page, note) => useSiteHistory(page, note, notesNow),
  Menu: (p) => <ClipMenu {...p} />,
}

const clip: AppClip = {
  page: (page, at) => clipThisPage(page, at),
  piece: async (p, at) => void (await clipPiece(p, anchorAt(at))),
  pieceTo: (p, to) => clipExternal(p, to),
  async pageTo(page, to) {
    const dest = await pageDestFor(page.url, page.title, to)
    const { path } = await window.cn.clipExtracted(page, dest)
    pageClipped(path, dest, { say: true })
    return path
  },
  textPiece(c) {
    const md = lineMd(clipMdOf(c), c.note)
    return { url: c.url, title: c.title, text: md, md: async () => md }
  },
  shotPiece: (page, bytes, type) => shotPiece(page, bytes, type),
  busy: () => clipBusy(),
  useBusy: () => useClipBusy(),
  withBusy: (kind, fn) => withClipBusy(kind, fn),
  clippedAt: (url) => pageClipOf(url),
  saveImage: (src, name, opts) => window.cnWeb.saveImage(src, name, opts),
  capture: (wcId, rect) => window.cnReading.capture(wcId, rect),
  error: (e) => noticeErr(e),
}

/** 拼进 AppContext 的那几样（各插件同一份，插件编号不用） */
export type AppExtras = Pick<AppContext, 'video' | 'pairing' | 'clip' | 'nav' | 'plugins' | 'vault' | 'time' | 'ui'>
export const appExtras: AppExtras = {
  video,
  pairing,
  clip,
  nav: {
    openAiSettings: () => openAiSettings(),
    openSettingsAt: (row) => openSettingsAt(row),
    openSettingsPage: (page) => openSettingsPage(page as Parameters<typeof openSettingsPage>[0]),
    openPluginSettings: (id, page) => openPluginSettings(id, page),
    closePluginSettings: () => closePluginSettings(),
    closeSettings: () => app().closeSettingsDialog(),
  },
  plugins: {
    info(id) {
      const p = pluginInfo(id)
      return p ? { enabled: p.enabled, settings: p.settings } : undefined
    },
    use: () => void usePlugins(),
    onChanged: (cb) => onPlugins(cb),
    setSettings: (id, patch) => setPluginSettings(id, patch),
  },
  vault: { name: () => vaultName(), folders: () => app().allFolders(), inbox: () => INBOX, title: (path) => titleOf(path), mdUrl: (path) => mdUrl(path), folder: (cat) => catName(cat), onLangChanged: (cb) => onVaultLang(cb) },
  time: { clock: (ms) => clock(ms), date: (ms) => dateText(ms) },
  ui: {
    useVersion: () => useUpdateState()?.current ?? '',
    AiIcon: ({ job, size = 14 }) => <AiIcon job={job} size={size} />,
  },
}
