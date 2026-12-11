/**
 * 库里的大 GIF（task-va5o6，用户：「2 不用自动转, 你可以在软件上提示我」）：大于推送「大文件提醒」那道门槛（large-files.ts 的 LARGE_BYTES，20 MB）的 GIF，
 * 在软件里提示「这张图 47 MB，转成视频约 6 MB」，给「转换」「不用」，点了才转。什么时候提示：
 * - 新放进来的（粘贴、拖进来、剪藏下来的，都走 web/save-image.ts 的 saveImage）马上提示一次；
 * - 库里本来就有的：开库后在后台查一遍，一次提示一条，隔 10 分钟才提示下一张，不连着弹；
 * - 推送前的大文件提醒（large-files.ts）里有 GIF 时，那一条也带「转换」「不用」。
 * 每个文件只问一次：点「不用」记在本机设置目录的 big-gif.json（不进库、不同步、不提交），以后不再问；设置 › Git 和同步「大文件」那一行列着全部大文件，能再点「转换」。
 * 转换在界面做（Chromium 的 WebCodecs，renderer/media/gif-to-mp4.ts），这里接过 MP4：存在 GIF 旁边、同名 .mp4（重名加「 2」），
 * 库里所有链着这张 GIF 的笔记改成新文件（@cn/format 的 renameFileLinks，相对链接用的是改名、移动时那套 remapLinks），GIF 移到废纸篓，提交一次。
 * 中途哪一步不成：已经改了的笔记写回原样、新 MP4 拿掉，GIF 和链接都不动，报原因。
 */
import { decodeNote, encodeNote, isAppFile, renameFileLinks } from '@cn/format'
import { atomicWrite } from '@cn/atomic'
import { app, ipcMain, shell, type BrowserWindow } from 'electron'
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { commitPendingUnder, commitTouched, testTrash } from './folder-ops'
import { LARGE_BYTES } from './large-files'
import type { Vault } from './vault'
import type { BigFile, GifOffer, GifSwapped } from '../shared/big-gif'

const SKIP_DIRS = new Set(['.git', 'node_modules', '.trash'])
const isGif = (p: string) => /\.gif$/i.test(p)

/** 库里大于门槛的文件（相对库根目录），大的在前 */
export async function largeFiles(root: string): Promise<{ path: string; bytes: number }[]> {
  const out: { path: string; bytes: number }[] = []
  const walk = async (dir: string) => {
    let ents
    try {
      ents = await readdir(dir ? join(root, dir) : root, { withFileTypes: true })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return
      throw e
    }
    for (const ent of ents) {
      const rel = dir ? `${dir}/${ent.name}` : ent.name
      if (SKIP_DIRS.has(ent.name) || isAppFile(rel)) continue
      if (ent.isDirectory()) await walk(rel)
      else if (ent.isFile()) {
        const bytes = (await stat(join(root, rel)).catch(() => null))?.size ?? 0
        if (bytes > LARGE_BYTES) out.push({ path: rel, bytes })
      }
    }
  }
  await walk('')
  return out.sort((a, b) => b.bytes - a.bytes)
}

/** 本机记的「不用」：{ 库的路径: [库里的相对路径…] } */
class Skips {
  private data: Record<string, string[]> | null = null
  constructor(private readonly file: string) {}
  private async load(): Promise<Record<string, string[]>> {
    if (this.data) return this.data
    try {
      const v = JSON.parse(await readFile(this.file, 'utf8')) as unknown
      this.data = v && typeof v === 'object' ? (v as Record<string, string[]>) : {}
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      this.data = {}
    }
    return this.data
  }
  async has(root: string, path: string) {
    return (await this.load())[root]?.includes(path) ?? false
  }
  async add(root: string, path: string) {
    const d = await this.load()
    const list = d[root] ?? (d[root] = [])
    if (!list.includes(path)) list.push(path)
    await atomicWrite(this.file, JSON.stringify(d, null, 1))
  }
  async drop(root: string, path: string) {
    const d = await this.load()
    if (!d[root]?.includes(path)) return
    d[root] = d[root]!.filter((p) => p !== path)
    await atomicWrite(this.file, JSON.stringify(d, null, 1))
  }
}

/** GIF 旁边一个还没有的名字：同名 .mp4，有了就「 2」「 3」 */
async function freeMp4(v: Vault, gif: string): Promise<string> {
  const stem = gif.replace(/\.gif$/i, '')
  for (let n = 1; ; n++) {
    const p = `${stem}${n > 1 ? ` ${n}` : ''}.mp4`
    if (!(await stat(v.abs(p)).catch(() => null))) return p
  }
}

/** 库里所有文件（找只写名字的 ![[x.gif]] 指的是哪个） */
async function allFiles(root: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (dir: string) => {
    for (const ent of await readdir(dir ? join(root, dir) : root, { withFileTypes: true })) {
      if (SKIP_DIRS.has(ent.name) || ent.name.startsWith('.')) continue
      const rel = dir ? `${dir}/${ent.name}` : ent.name
      if (ent.isDirectory()) await walk(rel)
      else if (ent.isFile()) out.push(rel)
    }
  }
  await walk('')
  return out
}

/**
 * 转好的 MP4 换下这张 GIF：存 MP4、改链接、GIF 移到废纸篓、提交一次。trash 是移到废纸篓的那一步（测试换成临时文件夹）
 */
export async function swapGif(v: Vault, gif: string, mp4Bytes: Uint8Array, trash: (abs: string) => Promise<void>): Promise<GifSwapped> {
  if (!isGif(gif) || gif.split('/').includes('..')) throw new Error(`不是库里的 GIF：${gif}`)
  if (!(await stat(v.abs(gif)).catch(() => null))?.isFile()) throw new Error(`「${gif}」不在了`)
  const head = String.fromCharCode(...mp4Bytes.subarray(4, 8))
  if (head !== 'ftyp') throw new Error('转出来的不是 MP4')
  const files = await allFiles(v.root)
  const name = gif.slice(gif.lastIndexOf('/') + 1)
  const mentions = (t: string) => t.includes(name) || t.includes(encodeURI(name)) || t.includes(name.replace(/ /g, '%20'))
  // 会改到的笔记：上面没提交的字先单独提交，这次的提交里只有换视频这一步
  const notes: string[] = []
  for (const f of await v.list()) if (mentions((await v.peek(f.path)) ?? '')) notes.push(f.path)
  const touched = new Set([gif, ...notes])
  await commitPendingUnder(v.root, (p) => touched.has(p))
  const mp4 = await freeMp4(v, gif)
  await atomicWrite(v.abs(mp4), mp4Bytes, { exclusive: true })
  // 改链接照改名时那套（Vault.relink）：原子写、记成软件自己写的、马上对账，开着的那几篇当场合进来
  const done: { path: string; before: Uint8Array }[] = []
  try {
    for (const rel of notes) {
      const abs = v.abs(rel)
      const bytes = await readFile(abs)
      const { text, meta } = decodeNote(bytes)
      if (meta.readOnly) continue
      const next = renameFileLinks(text, rel, gif, mp4, files)
      if (next === text) continue
      await atomicWrite(abs, encodeNote(next, meta))
      v.onOwnWrite?.(rel)
      done.push({ path: rel, before: bytes })
    }
    await v.recheck(done.map((d) => d.path))
    await trash(v.abs(gif))
  } catch (e) {
    // 写回原样（原来的字节）、拿掉新 MP4：GIF 和链接都不动
    for (const d of done.reverse()) {
      await atomicWrite(v.abs(d.path), d.before)
      v.onOwnWrite?.(d.path)
    }
    await v.recheck(done.map((d) => d.path))
    await rm(v.abs(mp4), { force: true })
    throw e
  }
  const commit = await commitTouched(v.root, (p) => p === gif || p === mp4 || done.some((d) => d.path === p), `转换为视频：${gif} → ${mp4}`)
  return { mp4, notes: done.map((d) => d.path), commit }
}

export function registerBigGifs(o: { vault(): Vault; win(): BrowserWindow | null; changed(): void; trashed?(rel: string): void }) {
  const skips = new Skips(join(app.getPath('userData'), 'big-gif.json'))
  /** 这次打开软件后台已经提示过的（每个库各记各的） */
  const offered = new Set<string>()
  /** 界面还没听上时先排着（同 app:notices） */
  const pending: GifOffer[] = []
  let ready = false
  const send = (offer: GifOffer) => {
    offered.add(`${o.vault().root}\0${offer.path}`)
    const w = o.win()
    if (ready && w && !w.isDestroyed()) w.webContents.send('gif:offer', offer)
    else pending.push(offer)
  }

  /**
   * 库里本来就有的：开库后过一会儿（CN_GIF_FIRST_MS，默认 15 秒）在后台查一遍，提示一张还没问过、没点过「不用」的大 GIF；
   * 隔 CN_GIF_GAP_MS（默认 10 分钟）再提示下一张，一次一条，不连着弹
   */
  let timer: NodeJS.Timeout | null = null
  const first = Number(process.env.CN_GIF_FIRST_MS) || 15_000
  const gap = Number(process.env.CN_GIF_GAP_MS) || 10 * 60_000
  const tick = async () => {
    timer = null
    const root = o.vault().root
    for (const f of await largeFiles(root)) {
      if (!isGif(f.path) || offered.has(`${root}\0${f.path}`) || (await skips.has(root, f.path))) continue
      send({ path: f.path, bytes: f.bytes, why: 'old' })
      timer = setTimeout(() => void tick().catch((e) => console.error('查大 GIF 没成', e)), gap)
      return
    }
  }
  // 界面听上了（开库、换库后各一次）：取走排着的，排上后台那一遍
  ipcMain.handle('gif:offers', () => {
    ready = true
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void tick().catch((e) => console.error('查大 GIF 没成', e)), first)
    return pending.splice(0)
  })
  /** 设置 › Git 和同步「大文件」：库里所有大于门槛的文件 */
  ipcMain.handle('gif:large', async (): Promise<BigFile[]> => {
    const root = o.vault().root
    return Promise.all((await largeFiles(root)).map(async (f) => ({ ...f, gif: isGif(f.path), skipped: isGif(f.path) && (await skips.has(root, f.path)) })))
  })
  ipcMain.handle('gif:read', async (_e, path: unknown) => {
    if (typeof path !== 'string' || !isGif(path)) throw new Error('参数不对')
    try {
      return new Uint8Array(await readFile(o.vault().abs(path)))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`「${path.slice(path.lastIndexOf('/') + 1)}」不在了`)
      throw e
    }
  })
  ipcMain.handle('gif:skip', async (_e, path: unknown) => {
    if (typeof path !== 'string' || !isGif(path)) throw new Error('参数不对')
    await skips.add(o.vault().root, path)
  })
  ipcMain.handle('gif:swap', async (_e, path: unknown, bytes: unknown) => {
    if (typeof path !== 'string' || !(bytes instanceof Uint8Array)) throw new Error('参数不对')
    const v = o.vault()
    // 测试把「废纸篓」换成临时文件夹，不往用户真的废纸篓里放东西
    const dir = process.env.CN_TRASH_DIR
    const toTrash = dir ? testTrash(dir) : (abs: string) => shell.trashItem(abs)
    try {
      const r = await swapGif(v, path, bytes, async (abs) => {
        o.trashed?.(path)
        await toTrash(abs)
      })
      await skips.drop(v.root, path)
      return r
    } finally {
      o.changed()
    }
  })

  return {
    /** 刚存进库的文件（粘贴、拖进来、剪藏下来的图）：是大 GIF、没点过「不用」就马上提示一次 */
    async added(root: string, path: string, bytes: number) {
      if (!isGif(path) || bytes <= LARGE_BYTES || root !== o.vault().root || (await skips.has(root, path))) return
      send({ path, bytes, why: 'new' })
    },
    /** 推送前的大文件提醒：这一批里有没点过「不用」的大 GIF 时，提醒那一句带「转换」「不用」（返回 true）；没有就照旧只说一句 */
    async pushWarn(root: string, files: { path: string; bytes: number }[], text: string): Promise<boolean> {
      for (const f of files) {
        if (!isGif(f.path) || root !== o.vault().root || (await skips.has(root, f.path))) continue
        send({ path: f.path, bytes: f.bytes, why: 'push', text })
        return true
      }
      return false
    },
  }
}
