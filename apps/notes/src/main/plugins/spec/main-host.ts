/**
 * 受信任的插件在主进程里另外拿到的几样（'@cn/plugin-api' 的 MainVideo、MainAi、MainTabs，task-ubzwo A 线）：
 * 都是软件已有的那一套（视频资料、AI、网页正文；库在 trusted-more.ts），这里只接成插件看得懂的样子；trusted.ts 拼进 MainContext。
 * 后台开一页视频截画面（VideoTab）原来写在课程笔记里，搬到这里给课程笔记、chrome.canvasNotes.video.frame 共用一份。
 */
import { type EngineId, isCli, pickLabel } from '@cn/ai-engines/shared'
import type { AiModel, MainAi, MainTabs, MainVideo, VideoTab } from '@cn/plugin-api'
import { app, BrowserWindow, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { atomicWrite } from '@cn/atomic'
import { unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { timeUrl, videoCardMd, watchUrl, webVideoRef } from '../../../shared/video'
import { askFast } from '../../ai'
import { askWith, chatPick, engineInfo, fastEngine } from '../../agent'
import { grabJpeg, videoMaterial } from '../../video/material'
import { pageFetch } from '../../video/page'
import { parseVtt } from '../../video/transcribe'
import { extractPage } from '../../web/page-clip'
import { loggedIn } from '../cli'
import { customFor, promptNow } from '../../personal'
import { customLine, type Feature, FEATURE_IDS } from '../../../shared/personal'

const WEB_PARTITION = 'persist:web'
const fakeAi = () => process.env.CN_AI_FAKE === '1'

// ---------------------------------------------------------------- 视频

/** 等网页里的 <video> 有了时长（最多 20 秒）：时长（秒），没有视频是 0 */
async function videoReady(wc: WebContents): Promise<number> {
  for (let i = 0; i < 80; i++) {
    const d = (await wc.executeJavaScript(`(() => { const v = document.querySelector('video'); if (!v) return -1; v.muted = true; return v.readyState >= 1 && isFinite(v.duration) ? v.duration : 0 })()`).catch(() => -1)) as number
    if (d > 0) return d
    await new Promise((r) => setTimeout(r, 250))
  }
  return 0
}

/** 跳到第 t 秒，等画面到了再截 */
async function grabAt(wc: WebContents, t: number): Promise<Buffer | null> {
  const ok = (await wc
    .executeJavaScript(
      `new Promise((r) => { const v = document.querySelector('video'); if (!v) return r(false); const done = () => setTimeout(() => r(true), 120); v.addEventListener('seeked', done, { once: true }); v.currentTime = ${Math.max(0, t)}; setTimeout(() => r(true), 4000) })`,
    )
    .catch(() => false)) as boolean
  if (!ok) return null
  return grabJpeg(wc, null).then(
    (f) => f.jpeg,
    () => null,
  )
}

/** 不显示的窗口打开这一页（网页栏的登录分区，带着用户在网页栏里登录的网站），静音 */
export async function openVideoTab(url: string, signal: AbortSignal): Promise<VideoTab> {
  const w = new BrowserWindow({ show: false, width: 1280, height: 800, paintWhenInitiallyHidden: true, webPreferences: { partition: WEB_PARTITION, backgroundThrottling: false, sandbox: true, contextIsolation: true } })
  w.webContents.setAudioMuted(true)
  signal.addEventListener('abort', () => !w.isDestroyed() && w.destroy())
  try {
    await w.loadURL(url)
  } catch (e) {
    if (!w.isDestroyed()) w.destroy()
    throw signal.aborted ? Object.assign(new Error('已停止'), { name: 'AbortError' }) : e
  }
  return {
    wc: w.webContents,
    duration: () => videoReady(w.webContents),
    grab: (t) => grabAt(w.webContents, t),
    close: () => void (!w.isDestroyed() && w.destroy()),
  }
}

export const mainVideo: MainVideo = {
  ref: (url) => webVideoRef(url),
  watchUrl: (v) => watchUrl(v),
  timeUrl: (v, t) => timeUrl(v, t),
  cardMd: (v, meta, cover, opts) => videoCardMd(v, meta, cover, opts),
  parseVtt: (text) => parseVtt(text),
  cuesOr: (key, track, fetch) => videoMaterial().cuesOr(key, track, fetch),
  info(key) {
    const i = videoMaterial().info(key)
    return i ? { title: i.title ?? '', duration: i.duration ?? 0 } : null
  },
  putInfo: (key, info) => videoMaterial().putInfo(key, info),
  frameOr: (key, t, grab) => videoMaterial().frameOr(key, t, grab),
  frames: (key) => videoMaterial().frames(key),
  copyFrame: (key, t, dest) => videoMaterial().copyFrame(key, t, dest),
  open: (url, signal) => openVideoTab(url, signal),
}

// ---------------------------------------------------------------- AI

/** 这台 Mac 上能用的模型：找到了的每一家，每个模型一行；本机命令行没登录的写 login */
export function aiModels(): AiModel[] {
  const out: AiModel[] = []
  for (const e of engineInfo()) {
    if (!e.path) continue
    const state = fakeAi() || !isCli(e.id) || loggedIn(e.id) ? 'ok' : 'login'
    for (const m of e.models.length ? e.models : [{ id: '', label: '' }]) out.push({ id: `${e.id}:${m.id}`, engine: e.id, model: m.id, label: pickLabel({ engine: e.id, ...(m.id ? { model: m.id } : {}) }, e.models), state })
  }
  return out
}

/** 「claude:sonnet」拆成哪一家、哪个模型；不认识的一家报错 */
export function pickOfModel(id: string): { engine: EngineId; model?: string } {
  const [engine, ...rest] = id.split(':')
  if (!engineInfo().some((e) => e.id === engine)) throw new Error(`不认识的模型：${id}`)
  return { engine: engine as EngineId, ...(rest.join(':') ? { model: rest.join(':') } : {}) }
}

/** 问一次，带图：图先写进临时文件（命令行那几家按文件读图），问完删掉 */
export async function askWithImages(system: string, prompt: string, signal: AbortSignal, onText: (d: string) => void, pick: { engine: EngineId; model?: string }, images: { type: string; data: string }[]): Promise<string> {
  const files: string[] = []
  try {
    const list = await Promise.all(
      images.map(async (im) => {
        const mime = im.type === 'image/png' ? 'image/png' : 'image/jpeg'
        const path = join(app.getPath('temp'), `cn-plugin-ai-${randomUUID()}.${mime === 'image/png' ? 'png' : 'jpg'}`)
        await atomicWrite(path, Buffer.from(im.data, 'base64'))
        files.push(path)
        return { mime, data: im.data, path } as const
      }),
    )
    return await askWith(system, prompt, signal, onText, pick, list)
  } finally {
    await Promise.all(files.map((f) => unlink(f).catch(() => undefined)))
  }
}

export const mainAi: MainAi = {
  chat() {
    const p = chatPick()
    const info = engineInfo().find((e) => e.id === p.engine)
    return { engine: p.engine, model: p.model ?? '', label: pickLabel({ engine: p.engine, ...(p.model ? { model: p.model } : {}) }, info?.models ?? []) }
  },
  label: () => fastEngine().label,
  models: () => aiModels(),
  ask(q, signal, onText) {
    const p = q.model ? pickOfModel(q.model) : chatPick()
    const pick = { engine: p.engine as EngineId, ...(p.model ? { model: p.model } : {}) }
    return askWithImages(q.system, q.prompt, signal, onText ?? (() => undefined), pick, q.images ?? [])
  },
  fast: (system, prompt, signal) => askFast(system, prompt, signal, () => undefined),
  prompt: (id) => promptNow(id),
  custom: (feature) => {
    if (!(FEATURE_IDS as string[]).includes(feature)) throw new Error(`没有这个功能：${feature}`)
    const c = customFor(feature as Feature)
    return c ? `\n\n${customLine(c)}` : ''
  },
}

// ---------------------------------------------------------------- 库、网页

export const mainTabs: MainTabs = {
  fetch: (wc, url) => pageFetch(wc, url),
  extract: (wc) => extractPage(wc),
}
