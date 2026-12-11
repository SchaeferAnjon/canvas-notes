/**
 * 大 GIF 提示转成视频，界面这一半（task-va5o6；主进程那一半、什么时候提示见 main/big-gif.ts）：
 * 主进程报来一张（gif:offer），先编开头一段估出转成视频约多大（gif-to-mp4.ts 的 estimateMp4），再用全软件共用的提示条问一句
 * 「这张图 47 MB，转成视频约 6 MB」，带「不用」「转换」。一次只问一张，问着、转着的时候来的排队，刚放进来的排最前。
 * 点「转换」：界面里转（WebCodecs），转好交给主进程换下 GIF（存 MP4、改链接、GIF 移到废纸篓、提交一次）；点「不用」主进程本机记下，不再问。
 * 设置 › Git 和同步「大文件」那一行点「转换」也走这里（GIF_CONVERT_EVENT），同一套提示。
 */
import { useEffect, useRef } from 'react'
import type { GifOffer } from '../../shared/big-gif'
import { t as tNow } from '../../shared/i18n'
import { ipcOn } from '../crash/ipc'

/** 设置里点「转换」：直接转这一张（不再问） */
export const GIF_CONVERT_EVENT = 'cn:gif-convert'
export const convertGifNow = (path: string) => window.dispatchEvent(new CustomEvent(GIF_CONVERT_EVENT, { detail: path }))

/** 提示条（App.tsx 接到全软件共用的那一条上） */
export interface GifToast {
  /** 带「不用」「转换」的一句：点了哪个；提示条被别的一句换掉、到时收起时是 null */
  ask(text: string): Promise<'yes' | 'no' | null>
  say(text: string, act?: { label: string; icon: 'search'; run(): void }): void
}

/** 「47 MB」「6.2 MB」「840 KB」：十 MB 以上不带小数 */
export function mbText(bytes: number): string {
  const mb = bytes / 1024 / 1024
  if (mb >= 10) return `${Math.round(mb)} MB`
  if (mb >= 1) return `${mb.toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const readGif = (path: string) => window.cnGif.read(path)

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export function useGifOffers(toast: GifToast) {
  const say = useRef(toast)
  say.current = toast
  useEffect(() => {
    let alive = true
    const queue: ({ kind: 'offer'; o: GifOffer } | { kind: 'convert'; path: string })[] = []
    let busy = false

    /** 转一张：界面里编码，主进程换下 GIF */
    const convert = async (path: string, gif?: Uint8Array) => {
      const name = nameOf(path)
      say.current.say(tNow('正在转换「{name}」', { name }))
      try {
        const bytes = gif ?? (await readGif(path))
        const { gifToMp4 } = await import('./gif-to-mp4')
        const r = await gifToMp4(bytes)
        const done = await window.cnGif.swap(path, r.mp4)
        say.current.say(tNow('已转换为视频：{name} · {size}', { name: nameOf(done.mp4), size: mbText(r.mp4.byteLength) }), {
          label: tNow('在访达中显示'),
          icon: 'search',
          run: () => void window.cnMenu.reveal(done.mp4),
        })
      } catch (e) {
        say.current.say(tNow('「{name}」转换失败：{err}', { name, err: errText(e) }))
      }
    }

    /** 问一张：先估大小，再问 */
    const offer = async (o: GifOffer) => {
      let gif: Uint8Array
      let est: number
      try {
        gif = await readGif(o.path)
        const { estimateMp4 } = await import('./gif-to-mp4')
        est = await estimateMp4(gif)
      } catch (e) {
        // 解不开、编不了的 GIF 不问（问了也转不成）；推送前的那一句照旧说
        console.warn('大 GIF 估不出转成视频多大', o.path, e)
        if (o.text) say.current.say(o.text)
        return
      }
      const size = mbText(o.bytes)
      const about = mbText(est)
      const text =
        o.why === 'push' && o.text
          ? tNow('{text} · 转成视频约 {est}', { text: o.text, est: about })
          : o.why === 'new'
            ? tNow('这张图 {size}，转成视频约 {est}', { size, est: about })
            : tNow('「{name}」{size}，转成视频约 {est}', { name: nameOf(o.path), size, est: about })
      const a = await say.current.ask(text)
      if (a === 'no') await window.cnGif.skip(o.path).catch((e) => say.current.say(errText(e)))
      else if (a === 'yes') await convert(o.path, gif)
    }

    const pump = async () => {
      if (busy || !alive) return
      const next = queue.shift()
      if (!next) return
      busy = true
      try {
        if (next.kind === 'offer') await offer(next.o)
        else await convert(next.path)
      } finally {
        busy = false
        void pump()
      }
    }
    const add = (o: GifOffer) => {
      if (queue.some((q) => q.kind === 'offer' && q.o.path === o.path)) return
      // 刚放进来的排最前
      if (o.why === 'new') queue.unshift({ kind: 'offer', o })
      else queue.push({ kind: 'offer', o })
      void pump()
    }
    const off = ipcOn(window.cnGif.onOffer, 'cnGif.onOffer')(add)
    void window.cnGif.offers().then((list) => list.forEach(add))
    const onConvert = (e: Event) => {
      queue.unshift({ kind: 'convert', path: (e as CustomEvent<string>).detail })
      void pump()
    }
    window.addEventListener(GIF_CONVERT_EVENT, onConvert)
    return () => {
      alive = false
      off()
      window.removeEventListener(GIF_CONVERT_EVENT, onConvert)
    }
  }, [])
}
