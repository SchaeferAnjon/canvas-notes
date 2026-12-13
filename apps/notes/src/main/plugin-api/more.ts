/**
 * A 线加的几个公开接口在主进程这边的实现（task-ubzwo）：取字幕（存着的、右栏正放着的）、截某一秒的画面、配上 / 拆开网页配对、列模型、问 AI 带图选模型。
 * 都是软件已有的那一套（视频资料、视频那一层、网页配对、AI），PluginApi 的构造里调 addMore 接上；两种插件（单独运行、受信任）同一份。
 */
import type { AiImage } from '@cn/plugin-api'
import { readFile } from 'node:fs/promises'
import type { BridgeOp } from '../../shared/agent'
import { titleOf } from '../../shared/layout'
import { videoOf } from '../../shared/video'
import { aiModels, askWithImages, mainVideo, pickOfModel } from '../plugins/spec/main-host'
import { chatPick } from '../agent'
import { videoMaterial } from '../video/material'
import { videoCues, videoSessions } from '../video/index'

type Impl = (who: { id: string; name: string }, ...args: unknown[]) => Promise<unknown>

export interface MoreDeps {
  /** 问界面（和 AI 动手同一个桥） */
  bridge<T>(op: BridgeOp, arg?: unknown): Promise<T>
  filesChanged(): void
}

const str = (x: unknown, what: string): string => {
  if (typeof x !== 'string') throw new Error(`参数 ${what} 要是字符串`)
  return x
}

/** 交来的图一张张查：只收 PNG、JPEG 的 base64，最多 4 张、每张 8 MB */
function imagesOf(x: unknown): AiImage[] {
  if (x === undefined) return []
  if (!Array.isArray(x) || x.length > 4) throw new Error('images 要是数组，最多 4 张')
  return x.map((im) => {
    const i = (im ?? {}) as { type?: unknown; data?: unknown }
    if (i.type !== 'image/png' && i.type !== 'image/jpeg') throw new Error('images 只收 image/png、image/jpeg')
    const data = str(i.data, 'images.data')
    if (data.length > 11_000_000) throw new Error('一张图最大 8 MB')
    return { type: i.type, data }
  })
}

export function addMore(add: (name: string, fn: Impl) => void, d: MoreDeps) {
  // ---------------------------------------------------------------- AI：列模型（ai.ask 带了 images 或 model 时走下面的 askMore）
  add('ai.models', async () => aiModels())

  // ---------------------------------------------------------------- 视频资料：取字幕、截画面
  add('video.cues', async (_w, url) => {
    const ref = videoOf(str(url, 'url'))
    if (!ref) return null
    const mat = videoMaterial()
    const set = mat.cues(ref.key)
    if (set) return { title: mat.info(ref.key)?.title ?? '', cues: set.cues.map((c) => ({ start: c.start, end: c.end, text: c.text })), source: set.source }
    // 右栏正放着这个视频：用它读到的那一条（视频那一层读字幕时已经存进视频资料的不走到这里）
    const open = videoSessions().find((s) => s.key === ref.key)
    const live = open ? videoCues(open.wcId) : null
    if (!live?.cues.length) return null
    return { title: live.title, cues: live.cues.map(([start, end, text]) => ({ start, end, text })), source: 'site-ai' as const }
  })
  add('video.frame', async (_w, url, seconds) => {
    const u = str(url, 'url')
    const ref = videoOf(u)
    if (!ref) return null
    const t = Math.max(0, Number(seconds) || 0)
    const ac = new AbortController()
    let tab: Awaited<ReturnType<typeof mainVideo.open>> | null = null
    try {
      const file = await videoMaterial().frameOr(ref.key, t, async () => {
        tab = await mainVideo.open(u, AbortSignal.any([ac.signal, AbortSignal.timeout(60_000)]))
        await tab.duration()
        return tab.grab(t)
      })
      return file ? { jpeg: (await readFile(file)).toString('base64') } : null
    } finally {
      ;(tab as { close(): void } | null)?.close()
      ac.abort()
    }
  })

  // ---------------------------------------------------------------- 网页配对：配上、拆开（界面那边的配对那一套，同剪藏小窗里「选择笔记…」）
  add('pairing.pair', async (_w, url, path) => {
    const u = str(url, 'url')
    if (!/^https?:\/\//i.test(u)) throw new Error('只能配 http(s) 网页')
    const p = str(path, 'path')
    if (!/\.md$/i.test(p)) throw new Error(`不是笔记：${p}`)
    await d.bridge('pairSite', { url: u, path: p })
    d.filesChanged()
    return { path: p, hash: null, note: { path: p, title: titleOf(p) } }
  })
  add('pairing.unpair', async (_w, url) => {
    const u = str(url, 'url')
    const had = await d.bridge<string | null>('pairSite', { url: u, path: null })
    if (!had) return null
    d.filesChanged()
    return { path: had, hash: null }
  })
}

/** ai.ask 带了 images 或 model：照用户选的那个模型、带上图问（没带时 PluginApi 照旧用快模型问） */
export async function askMore(q: { system: string; prompt: string; images?: unknown; model?: unknown }, signal: AbortSignal, onText: (delta: string) => void): Promise<string> {
  const images = imagesOf(q.images)
  const p = typeof q.model === 'string' ? pickOfModel(q.model) : chatPick()
  return askWithImages(q.system, q.prompt, signal, onText, { engine: p.engine, ...(p.model ? { model: p.model } : {}) }, images)
}
