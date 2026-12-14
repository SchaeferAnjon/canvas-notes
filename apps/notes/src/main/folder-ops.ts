/**
 * 库里的文件夹：新建（放一个看不见的 .gitkeep，Git 才记得住空文件夹）、改名（库里写着旧路径的链接、置顶一起改）、
 * 移到废纸篓。每样做完就是一次提交，历史里能撤回。
 *
 * 空文件夹为什么能在目录树里看到：主进程列文件时本来就把文件夹也列出来（main/files.ts），
 * .gitkeep 只是给 Git 的：没有它，空文件夹不进提交，换台电脑就没了。
 */
import * as git from '@cn/git'
import { ATTACHMENTS_DIR, attachmentDir, baseFoldersIn, decodeNote, encodeNote, folderMap, followWikiLinks, notePathFor, parseReadAt, parseReadingNote, READ_AT_FILE, type ReadAtMap, remapLinks, withPdfReadAt } from '@cn/format'
import { mkdir, readdir, readFile, rename, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { checkFolderName, type FolderTrashed } from '../shared/folder-home'
import { baseOwner, fixedFolder } from '../shared/files'
import { figEmbeds } from '../shared/ai-fig'
import { PINS_FILE } from '../shared/sidebar'
import { LEFT_FILE } from '../shared/left'
import { relookAll } from './left'
import { inReadAtTurn, ReadAtUnreadable, readReadAtFile } from './read-at-file'
import { folderAttachments, putAttachments } from './note-attach'
import { repin, repinAll } from './pins'
import type { Vault } from './vault'
import { atomicWrite } from '@cn/atomic'

export { fixedFolder }
export const GITKEEP = '.gitkeep'
const SKIP = new Set(['.git', 'node_modules', '.trash', '.obsidian'])

const exists = (p: string) => stat(p).then(() => true, () => false)
const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const join2 = (dir: string, name: string) => (dir ? `${dir}/${name}` : name)

function needFolder(folder: unknown): string {
  if (typeof folder !== 'string' || !folder || folder.split('/').some((s) => !s || s === '.' || s === '..')) throw new Error(`文件夹不对：${String(folder)}`)
  return folder
}

/** 文件夹里的文件（不算 . 开头的），给确认框数个数 */
export async function countFiles(v: Vault, folder: string): Promise<number> {
  let n = 0
  const walk = async (dir: string) => {
    for (const e of await readdir(v.abs(dir), { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue
      if (e.isDirectory()) await walk(`${dir}/${e.name}`)
      else n++
    }
  }
  await walk(folder)
  return n
}

/** 这几处用户还没提交的字先单独提交，后面那次提交里只有这一步的改动（撤回才不带走用户的字） */
export async function commitPendingUnder(root: string, inside: (p: string) => boolean) {
  const pending = (await git.status(root)).filter((s) => inside(s.path))
  if (pending.length) await git.commitPaths(root, pending.map((s) => s.path), git.describeChanges(pending))
}

/** 提交这一步碰过的路径（用 status 里真有的路径，删掉的、新建的都在） */
export async function commitTouched(root: string, inside: (p: string) => boolean, message: string): Promise<string | null> {
  const paths = (await git.status(root)).filter((s) => inside(s.path)).map((s) => s.path)
  return git.commitPaths(root, paths, message)
}

/** 在 parent 里新建文件夹（名字重了加「 2」），放 .gitkeep，提交；返回新文件夹 */
export async function makeFolder(v: Vault, parent: string, name: string): Promise<string> {
  if (parent) needFolder(parent)
  const bad = checkFolderName(name)
  if (bad) throw new Error(bad)
  const base = join2(parent, name.trim())
  let f = base
  for (let n = 2; await exists(v.abs(f)); n++) f = `${base} ${n}`
  await mkdir(v.abs(f), { recursive: true })
  await atomicWrite(v.abs(`${f}/${GITKEEP}`), '')
  await git.commitPaths(v.root, [`${f}/${GITKEEP}`], `新建文件夹：${f}`)
  return f
}

/** 库里所有 md（含 .canvas-notes 里的完整对话），相对路径 */
async function allMd(v: Vault): Promise<string[]> {
  const out: string[] = []
  const walk = async (dir: string) => {
    for (const e of await readdir(dir ? v.abs(dir) : v.root, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue
      const rel = join2(dir, e.name)
      if (e.isDirectory()) await walk(rel)
      else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(rel)
    }
  }
  await walk('')
  return out
}

export interface RenameResult {
  to: string
  /** 改了链接的笔记（新路径） */
  relinked: string[]
  commit: string | null
}

/**
 * 文件夹改名：挪过去，库里写着旧路径的相对链接、带路径的双链、置顶、左栏都换成新路径，一次提交。
 * moved：里面每个文件挪了（读 PDF 记在本机的进度和会话跟着换）。
 */
export async function renameFolder(v: Vault, folder: unknown, name: unknown, moved?: (from: string, to: string) => void): Promise<RenameResult> {
  const from = needFolder(folder)
  if (typeof name !== 'string') throw new Error('名字不对')
  if (fixedFolder(from)) throw new Error(`「${from}」是固定的文件夹，不能重命名`)
  const bad = checkFolderName(name)
  if (bad) throw new Error(bad)
  const to = join2(parentOf(from), name.trim())
  if (to === from) return { to, relinked: [], commit: null }
  // 只改大小写（ecp → ECP）在 Mac 上是同一个文件夹，不算重名
  if (to.toLowerCase() !== from.toLowerCase() && (await exists(v.abs(to)))) throw new Error(`已经有「${name.trim()}」了`)
  return relocate(v, from, to, `文件夹重命名：${from} → ${to}`, moved)
}

/** 文件夹挪进另一个文件夹（右键「移到 ›」、拖；parent 是 '' 挪到最外层）：和挪文件同一套（moveMany），链接、置顶、左栏一起换，一次提交 */
export async function moveFolder(v: Vault, folder: unknown, parent: unknown, moved?: (from: string, to: string) => void): Promise<RenameResult> {
  const from = needFolder(folder)
  if (typeof parent !== 'string') throw new Error('文件夹不对')
  if (parent) needFolder(parent)
  if (fixedFolder(from)) throw new Error(`「${from}」是固定的文件夹，不能移动`)
  if (parent === from || parent.startsWith(from + '/')) throw new Error('不能移到它自己里面')
  const to = join2(parent, from.split('/').pop()!)
  if (to === from) return { to, relinked: [], commit: null }
  if (await exists(v.abs(to))) throw new Error(`「${parent || v.name}」里已经有「${from.split('/').pop()}」了`)
  const r = await moveMany(v, [from], parent, moved)
  return { to, relinked: r.relinked, commit: r.commit }
}

async function relocate(v: Vault, from: string, to: string, message: string, moved?: (from: string, to: string) => void): Promise<RenameResult> {
  const plan = await planRelocate(v, from, to)
  // 先把会碰到的笔记里没提交的字提交掉：提到旧文件夹名的、文件夹里的、置顶
  await commitPendingUnder(v.root, plan.touches)
  const relinked = await relocateNow(v, plan, moved)
  const touched = new Set(relinked)
  const commit = await commitTouched(v.root, (p) => plan.inFolder(p) || touched.has(p) || p === PINS_FILE || p === LEFT_FILE, message)
  return { to, relinked, commit }
}

/** 挪一个文件夹要碰到哪些：文件夹里的、它的附件文件夹、提到它名字的笔记、置顶、左栏 */
export interface RelocatePlan {
  from: string
  to: string
  inFolder(p: string): boolean
  /** 会被改到的路径（挪之前先把这些上面没提交的字提交掉） */
  touches(p: string): boolean
  candidates: Set<string>
}

export async function planRelocate(v: Vault, from: string, to: string): Promise<RelocatePlan> {
  if (!(await stat(v.abs(from)).catch(() => null))?.isDirectory()) throw new Error(`没有这个文件夹：${from}`)
  const attFrom = `${ATTACHMENTS_DIR}/${from}`
  const attTo = `${ATTACHMENTS_DIR}/${to}`
  const seg = from.split('/').pop()!
  const mentions = (t: string) => t.includes(seg) || t.includes(seg.replace(/ /g, '%20')) || t.includes(encodeURI(seg))
  const under = (p: string, d: string) => p === d || p.startsWith(d + '/')
  const inFolder = (p: string) => [from, to, attFrom, attTo].some((d) => under(p, d))
  const candidates = new Set<string>()
  for (const p of await allMd(v)) if (inFolder(p) || mentions(decodeNote(await readFile(v.abs(p))).text)) candidates.add(p)
  return { from, to, inFolder, candidates, touches: (p) => inFolder(p) || candidates.has(p) || p === PINS_FILE || p === LEFT_FILE }
}

/**
 * 挪过去：文件夹和它的附件文件夹（附件/<文件夹>/…）一起挪，库里写着旧路径的相对链接、带路径的双链、置顶、左栏跟着换。
 * 不提交（调的人自己提交）；返回改了链接的笔记（新路径）
 */
export async function relocateNow(v: Vault, plan: RelocatePlan, moved?: (from: string, to: string) => void): Promise<string[]> {
  const { from, to, candidates } = plan
  const attFrom = `${ATTACHMENTS_DIR}/${from}`
  const attTo = `${ATTACHMENTS_DIR}/${to}`
  const inner = folderMap(from, to)
  const att = folderMap(attFrom, attTo)
  let attOk = false
  const map = (p: string) => inner(p) ?? (attOk ? att(p) : null)

  const files: string[] = []
  const walk = async (dir: string) => {
    for (const e of await readdir(v.abs(dir), { withFileTypes: true })) {
      if (e.isDirectory()) await walk(`${dir}/${e.name}`)
      else files.push(`${dir}/${e.name}`)
    }
  }
  await walk(from)
  await rename(v.abs(from), v.abs(to))
  const attMoved = (await stat(v.abs(attFrom)).catch(() => null))?.isDirectory() && !(await exists(v.abs(attTo)))
  if (attMoved) {
    attOk = true
    await mkdir(v.abs(parentOf(attTo) || ATTACHMENTS_DIR), { recursive: true })
    await rename(v.abs(attFrom), v.abs(attTo))
  }
  v.movedFolder(from, to)
  for (const f of files) moved?.(f, map(f)!)

  const relinked: string[] = []
  for (const oldPath of candidates) {
    const newPath = map(oldPath) ?? oldPath
    const bytes = await readFile(v.abs(newPath))
    const { text, meta } = decodeNote(bytes)
    if (meta.readOnly) continue
    const next = remapLinks(text, oldPath, newPath, map)
    if (next === text) continue
    await atomicWrite(v.abs(newPath), encodeNote(next, meta))
    relinked.push(newPath)
  }
  await repinAll(v, (p) => map(p) ?? undefined)
  await relookAll(v, (p) => inner(p) ?? undefined)
  return relinked
}

/** 删文件夹的提交说明（界面、AI 删文件夹同一句） */
export const folderTrashMessage = (f: string, files: number, att: number) => `移到废纸篓：${f}（${files} 个文件${att ? `，连同 ${att} 个附件` : ''}）`

/**
 * 文件夹移到废纸篓（put：真的挪进废纸篓，测试换成临时文件夹），里面笔记的附件一起（附件/<文件夹>/ 和文中用到的 附件/ 别处的，
 * 文件夹外面的笔记也在用的留下，note-attach 的 folderAttachments），里面的置顶拿掉，一次提交（历史里撤回、「最近删掉的」里放回时附件一起回来）。
 * 返回挪走了几个文件、几个附件、留下几个附件。
 */
export async function trashFolder(v: Vault, folder: unknown, put: (abs: string) => Promise<void>): Promise<FolderTrashed> {
  const f = needFolder(folder)
  if (fixedFolder(f)) throw new Error(`「${f}」是固定的文件夹，不能删除`)
  const n = await countFiles(v, f)
  const att = await folderAttachments(v, f)
  const goes = new Set(att.go)
  const inside = (p: string) => p === f || p.startsWith(f + '/') || goes.has(p)
  await commitPendingUnder(v.root, (p) => inside(p) || p === PINS_FILE || p === LEFT_FILE)
  await put(v.abs(f))
  await putAttachments(v, att.go, put, `${ATTACHMENTS_DIR}/${f}`)
  await repinAll(v, (p) => (inside(p) ? null : undefined))
  await relookAll(v, (p) => (inside(p) ? null : undefined))
  await commitTouched(v.root, (p) => inside(p) || p === PINS_FILE || p === LEFT_FILE, folderTrashMessage(f, n, att.go.length))
  return { files: n, attachments: att.go.length, kept: att.kept }
}

/**
 * PDF、HTML、图片这些（不是笔记、不是文件夹）移到废纸篓，当场单独一次提交（「删除 N 个文件：…」，历史里能撤回）。
 * 不当场提交的话，删除挂在工作区里，会被下一次随便什么提交顺带进去（0.4.4 被扫进了 AI 那次提交，task-1df7j）。
 * 删之前这几个文件上没提交的（刚粘进来还没提交的图）先提交，历史里放回来的是删之前的样子。
 * 返回删除那次的提交号；都没进过 Git 时没有
 */
export async function trashFiles(v: Vault, paths: unknown, put: (abs: string) => Promise<void>): Promise<string | null> {
  if (!Array.isArray(paths) || !paths.length || paths.some((p) => typeof p !== 'string' || /\.md$/i.test(p))) throw new Error('要删除的项无效')
  // 已经不在了的（界面上那一行是旧的：导入停下删掉了、撤回了、在访达里删了）：当已经删了，不再报 ENOENT
  const list: string[] = []
  for (const p of new Set(paths as string[])) {
    const st = await stat(v.abs(p)).catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : Promise.reject(e)))
    if (!st) continue
    if (!st.isFile()) throw new Error(`不是文件：${p}`)
    list.push(p)
  }
  if (!list.length) return null
  const these = new Set(list)
  const touched = (p: string) => these.has(p) || p === PINS_FILE
  await commitPendingUnder(v.root, touched)
  for (const p of list) {
    await put(v.abs(p))
    await repin(v, p, null)
  }
  const gone = (await git.status(v.root)).filter((s) => touched(s.path))
  return git.commitPaths(v.root, gone.map((s) => s.path), git.describeChanges(gone))
}

/** 测试用的「废纸篓」：挪进那个文件夹，不往用户真的废纸篓里放（同名的几个一起删不互相盖掉） */
export const testTrash = (dir: string) => async (abs: string) => {
  await rename(abs, join(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${abs.split('/').pop()}`))
}

/**
 * 挪进一个文件夹，库里任何东西都走这一套（2026-12-13 task-6uzxt 合成一套：文件树拖、右键「移到…」、选好几个一起挪、首页卡拖走一份、
 * 挪文件夹、AI 的 note_move）：
 * - 笔记（md）连它的附件文件夹、挂在它下面的数据库记录文件夹；文件夹连它里面的和附件文件夹；
 * - PDF、HTML 连挂着的读 PDF 笔记和笔记里的可视化整组走（hungGroup），普通笔记连挂在它下面的图（AI 回答里的图，task-009pm）整组走，图片和别的附件一个个挪；
 * 库里别的笔记里指向它们的相对链接、带路径的双链、只写名字的双链和嵌入（认不出了才改）、置顶、左栏、读到哪.json 跟着改，一次提交。
 * 选了的东西在另一个选了的文件夹里面时只挪外面那个；已经在那里的不挪。返回每个挪了的（旧 → 新）和链接跟着改了的笔记
 */
export async function moveMany(v: Vault, paths: unknown, folder: unknown, moved?: (from: string, to: string) => void): Promise<{ moves: Moved[]; relinked: string[]; commit: string | null }> {
  const plan = await planMoveMany(v, paths, folder)
  if (!planned(plan)) return { moves: [], relinked: [], commit: null }
  // 会被改到的：挪的这些（和它们的附件文件夹）、提到它们名字的笔记、置顶、左栏、读到哪；先把上面没提交的字提交掉
  await commitPendingUnder(v.root, plan.touches)
  const { moves, relinked, touched } = await moveManyNow(v, plan, moved)
  const commit = await commitTouched(v.root, touched, moveMessage(v, plan, moves))
  return { moves, relinked, commit }
}

/** 这次打算里有要挪的 */
export const planned = (p: MovePlan) => p.dirs.length + p.notes.length + p.groups.length > 0

/** 挪完那次提交的说明：一个文件夹「移动文件夹：a → b」，一份 PDF「移动：x.pdf → 课程/ml（连同笔记、1 个可视化）」，好几样「移动 N 个：…」 */
function moveMessage(v: Vault, plan: MovePlan, moves: Moved[]): string {
  const own = moves.filter((m) => !m.with && !m.hung)
  const where = plan.folder || v.name
  if (own.length === 1 && plan.dirs.length === 1) return `移动文件夹：${own[0]!.from} → ${own[0]!.to}`
  if (own.length === 1 && plan.groups.length === 1) {
    const rest = moves.filter((m) => m.hung)
    const viz = rest.filter((m) => !/\.md$/i.test(m.from)).length
    const carried = [rest.some((m) => /\.md$/i.test(m.from)) ? '笔记' : '', viz ? `${viz} 个可视化` : ''].filter(Boolean).join('、')
    return `移动：${own[0]!.from.split('/').pop()} → ${where}${carried ? `（连同${carried}）` : ''}`
  }
  const names = own.map((m) => m.from.split('/').pop()!.replace(/\.md$/i, ''))
  const carried = moves.filter((m) => m.with).map((m) => m.from.split('/').pop()!)
  return `移动 ${own.length} 个：${names.slice(0, 5).join('、')}${names.length > 5 ? ' 等' : ''} → ${where}${carried.length ? `（${own.length > 1 ? '它们' : '它'}的数据库随之移动：${carried.join('、')}）` : ''}`
}

/**
 * 文件夹首页卡里拖走的一份、缩略图右键「移到…」、文件树里 PDF / HTML 那一行（task-r00en）：一份文件挪进 folder，和 moveMany 同一套
 * （PDF / HTML 连挂着的笔记、可视化整组走；拖的是挂着的那篇笔记也整组走；普通笔记同名存成「X 2」）
 */
export async function moveItem(v: Vault, path: unknown, folder: unknown, moved?: (from: string, to: string) => void): Promise<{ moves: Moved[]; commit: string | null }> {
  if (typeof path !== 'string' || !path || typeof folder !== 'string') throw new Error('参数不对')
  if (folder) needFolder(folder)
  v.abs(path)
  if (!(await stat(v.abs(path)).catch(() => null))?.isFile()) throw new Error(`没有这个文件：${path}`)
  const r = await moveMany(v, [path], folder, moved)
  return { moves: r.moves, commit: r.commit }
}

/**
 * 拖走一份时整组走的：PDF / HTML、旁边那篇读 PDF 笔记、笔记里的可视化（同一个文件夹里的，目录树里就挂在它下面）。
 * 拖的是「<名字> 笔记.md」、旁边有那份 PDF（HTML）时，照拖 PDF 算。第一个是主的那份
 */
async function hungGroup(v: Vault, path: string): Promise<string[]> {
  const dir = parentOf(path)
  let host: string | null = /\.(pdf|html?)$/i.test(path) ? path : null
  const m = /^(.*) 笔记\.md$/i.exec(path.split('/').pop()!)
  if (!host && m) {
    for (const ext of ['.pdf', '.html']) {
      const h = join2(dir, m[1] + ext)
      if (notePathFor(h) === path && (await exists(v.abs(h)))) host = h
      if (host) break
    }
  }
  if (!host) return /\.md$/i.test(path) ? [path, ...(await noteFigs(v, path))] : [path]
  const note = notePathFor(host)
  if (!(await exists(v.abs(note)))) return [host]
  const viz = parseReadingNote(decodeNote(await readFile(v.abs(note))).text, note).flatMap((s) => (s.viz ? [s.viz.path] : []))
  const out = [host, note]
  for (const p of viz) if (!out.includes(p) && parentOf(p) === dir && /\.html?$/i.test(p) && (await exists(v.abs(p)))) out.push(p)
  return out
}

/**
 * 普通笔记下面挂着的图（task-009pm，和目录树同一个认法 main/files.ts）：这篇嵌着的、同一个文件夹里的 .html（figEmbeds），
 * 不是读 PDF 的那种（旁边没有它的「<名字> 笔记.md」），旁边别的笔记先嵌了它的（按名字排在前面，树里挂在那篇下面）不算
 */
async function noteFigs(v: Vault, note: string): Promise<string[]> {
  const dir = parentOf(note)
  const figs: string[] = []
  for (const p of figEmbeds(decodeNote(await readFile(v.abs(note))).text, note)) if ((await exists(v.abs(p))) && !(await exists(v.abs(notePathFor(p))))) figs.push(p)
  if (!figs.length) return []
  const before = (await readdir(dir ? v.abs(dir) : v.root, { withFileTypes: true })).filter((e) => e.isFile() && /\.md$/i.test(e.name) && join2(dir, e.name) < note).map((e) => join2(dir, e.name))
  const taken = new Set<string>()
  for (const p of before) for (const f of figEmbeds(decodeNote(await readFile(v.abs(p))).text, p)) taken.add(f)
  return figs.filter((f) => !taken.has(f))
}

/** 挪了的一样：from → to；with 是跟着哪篇（挪到的新路径）一起挪的数据库记录文件夹；hung 是挂在哪一份 PDF / HTML（挪到的新路径）下面一起挪的笔记、可视化 */
export interface Moved {
  from: string
  to: string
  with?: string
  hung?: string
}

/**
 * 挂在这篇下面的数据库记录文件夹（task-5yp97「藏之后」）：挪这篇时跟着挪。照目录树的规矩（shared/files 的 baseOwner）：
 * 这篇的 ```base 用它、它就在这篇旁边、旁边用它的几篇里这篇名字排最前；最外层固定的分类不算。读磁盘上现在的字（刚改过名的也认得）
 */
export async function hungFolders(v: Vault, note: string): Promise<string[]> {
  const dir = parentOf(note)
  const ok = (f: string) => parentOf(f) === dir && f.split('/').every((s) => s && s !== '.' && s !== '..') && !fixedFolder(f)
  const mine = baseFoldersIn(decodeNote(await readFile(v.abs(note))).text).filter(ok)
  if (!mine.length) return []
  const users = new Map<string, string[]>()
  for (const e of await readdir(dir ? v.abs(dir) : v.root, { withFileTypes: true })) {
    if (!e.isFile() || !/\.md$/i.test(e.name)) continue
    const p = join2(dir, e.name)
    const text = decodeNote(await readFile(v.abs(p))).text
    if (!text.includes('```base')) continue
    for (const f of baseFoldersIn(text)) if (mine.includes(f)) users.set(f, [...(users.get(f) ?? []), p])
  }
  const out: string[] = []
  for (const f of mine) if (baseOwner(f, users.get(f) ?? []) === note && (await stat(v.abs(f)).catch(() => null))?.isDirectory()) out.push(f)
  return out
}

/** 好几个一起挪的打算：挪哪些文件夹、哪几篇笔记、哪几组文件，会碰到哪些路径（挪之前先提交这些上面没提交的字） */
export interface MovePlan {
  /** 挪进哪个文件夹（清单里每一样不一样时是第一样的，提交说明用） */
  folder: string
  /** 这一样挪进哪个文件夹 */
  into(p: string): string
  dirs: string[]
  notes: string[]
  /** 不是普通笔记的文件，一组一起挪：PDF / HTML 连挂着的笔记、可视化（第一个是主的那份），图片和别的附件一个一组 */
  groups: string[][]
  /** 挂在挪的笔记下面的数据库记录文件夹：跟着那篇挪（那里有同名的换成「库 2」） */
  carry: { from: string; to: string; note: string }[]
  candidates: Set<string>
  /** 挪之前库里的文件（只写名字的双链挪完还认不认得出，followWikiLinks） */
  files: string[]
  /** 读到哪.json 里有挪走的 PDF / HTML：跟着换路径（只改文件不提交：它平时就跟着下一次提交带上，放进这一次提交的话撤回时和读 PDF 刚写的那几条撞上） */
  readAt: boolean
  /** 挂着图的笔记那一组撞了名、存成「X 2」的：旧路径 → 新路径（没撞名的不在里面） */
  renamed: Map<string, string>
  touches(p: string): boolean
}

export async function planMoveMany(v: Vault, paths: unknown, folder: unknown): Promise<MovePlan> {
  if (!Array.isArray(paths) || !paths.length || paths.some((p) => typeof p !== 'string')) throw new Error('要移动的项无效')
  if (typeof folder !== 'string') throw new Error('文件夹不对')
  return planMoves(v, (paths as string[]).map((path) => ({ path, folder })))
}

/**
 * 一张清单的打算：每一样挪进各自的文件夹（AI 整理时一次传进来的整张；文件树里是同一个文件夹）。
 * 选了的东西在另一个选了的文件夹里面时只挪外面那个；已经在那里的不挪
 */
export async function planMoves(v: Vault, list: { path: string; folder: string }[]): Promise<MovePlan> {
  if (!list.length) throw new Error('要移动的项无效')
  for (const { path, folder } of list) {
    if (folder) needFolder(folder)
    v.abs(path)
  }
  const into = new Map<string, string>()
  for (const { path, folder } of list) if (!into.has(path)) into.set(path, folder)
  const paths = [...into.keys()]
  const inside = (p: string, d: string) => p.startsWith(d + '/')
  const top = paths.filter((p) => !paths.some((d) => d !== p && inside(p, d)))
  const dirs: string[] = []
  const notes: string[] = []
  const groups: string[][] = []
  const claimed = new Set<string>()
  for (const p of top) {
    const folder = into.get(p)!
    const st = await stat(v.abs(p)).catch(() => null)
    if (!st || claimed.has(p)) continue
    if (st.isDirectory()) {
      if (fixedFolder(p)) throw new Error(`「${p}」是固定的文件夹，不能移动`)
      if (folder === p || inside(folder, p)) throw new Error(`不能把「${p.split('/').pop()}」移到它自己里面`)
      if (parentOf(p) !== folder) dirs.push(p)
      continue
    }
    const group = await hungGroup(v, p)
    for (const x of group) {
      claimed.add(x)
      into.set(x, folder)
    }
    if (parentOf(group[0]!) === folder) continue
    if (group.length === 1 && /\.md$/i.test(p)) notes.push(p)
    else groups.push(group)
  }
  const nameOf = (p: string) => p.split('/').pop()!
  const destOf = (p: string) => join2(into.get(p)!, nameOf(p))
  const taken = new Set<string>()
  const claim = async (p: string) => {
    const to = destOf(p)
    if (taken.has(to) || (await exists(v.abs(to)))) throw new Error(`「${into.get(p) || v.name}」里已经有「${nameOf(p)}」了`)
    taken.add(to)
  }
  /**
   * 挂着图的普通笔记那一组（task-009pm）去处有同名的：和单篇笔记一样存成「X 2」，挂着的图各自也找一个空名字（「图 2.html」），
   * 链接跟着改（moveManyNow 照新路径改）；没撞名的照原名
   */
  const renamed = new Map<string, string>()
  const free = async (p: string) => {
    const [, stem, ext = ''] = /^(.*?)(\.[^.]+)?$/.exec(nameOf(p))!
    for (let n = 1; ; n++) {
      const to = join2(into.get(p)!, `${stem}${n > 1 ? ` ${n}` : ''}${ext}`)
      if (taken.has(to) || (await exists(v.abs(to)))) continue
      taken.add(to)
      if (n > 1) renamed.set(p, to)
      return
    }
  }
  for (const d of dirs) await claim(d)
  // PDF、HTML 那一组的去处有同名的：报错，一个都不挪（PDF 和笔记靠名字配对，不能各自改名）
  for (const g of groups) for (const p of g) await (/\.md$/i.test(g[0]!) ? free(p) : claim(p))
  // 挂在笔记下面的数据库记录文件夹跟着那篇走（目录树里它就在那篇下面）：自己也选了的照文件夹挪
  // 挂着图的笔记（task-009pm）整组挪，它的记录文件夹照样跟着
  const carry = await carryTargets(v, [...notes, ...groups.flatMap((g) => (/\.md$/i.test(g[0]!) ? [g[0]!] : []))], (n) => into.get(n)!, (f) => dirs.some((d) => f === d || inside(f, d)), taken)
  const flat = groups.flat()
  const stems = [...notes.map((p) => fileStem(p)), ...[...dirs, ...carry.map((c) => c.from)].map(nameOf), ...flat.flatMap((p) => [nameOf(p), fileStem(p)])]
  const mentions = (t: string) => stems.some((s) => t.includes(s) || t.includes(s.replace(/ /g, '%20')) || t.includes(encodeURI(s)))
  const under = (p: string, d: string) => p === d || p.startsWith(d + '/')
  const olds = oldPaths(notes, dirs, carry, flat)
  const candidates = new Set<string>()
  const any = dirs.length + notes.length + groups.length > 0
  const files = any ? await allFiles(v) : []
  for (const p of files) if (/\.md$/i.test(p) && (olds.some((d) => under(p, d)) || mentions(decodeNote(await readFile(v.abs(p))).text))) candidates.add(p)
  const readAt = any && Object.keys(parseReadAt(await readFile(v.abs(READ_AT_FILE), 'utf8').catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : Promise.reject(e))))).some((k) => olds.some((d) => under(k, d)))
  return {
    folder: list[0]!.folder,
    into: (p) => into.get(p)!,
    dirs,
    notes,
    groups,
    carry,
    candidates,
    files,
    readAt,
    renamed,
    touches: (p) => olds.some((d) => under(p, d)) || candidates.has(p) || p === PINS_FILE || p === LEFT_FILE,
  }
}

/** 库里所有文件（含 .canvas-notes 里的完整对话；不进 .git 这些），相对路径 */
async function allFiles(v: Vault): Promise<string[]> {
  const out: string[] = []
  const walk = async (dir: string) => {
    for (const e of await readdir(dir ? v.abs(dir) : v.root, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue
      const rel = join2(dir, e.name)
      if (e.isDirectory()) await walk(rel)
      else if (e.isFile()) out.push(rel)
    }
  }
  await walk('')
  return out
}

/**
 * 挂在这几篇下面的记录文件夹要挪去哪（folderOf：那篇要挪进的文件夹）。挪进它自己里面的不带（那篇成了其中一条）；skip 的不带（自己也选了，照文件夹挪）；
 * 那里已经有同名的不报错，换成「库 2」（不因为重名挪不了那篇）；taken 是这一次里别的已经要用的名字
 */
async function carryTargets(v: Vault, notes: string[], folderOf: (note: string) => string, skip: (f: string) => boolean, taken: Set<string>): Promise<MovePlan['carry']> {
  const out: MovePlan['carry'] = []
  for (const note of notes) {
    const folder = folderOf(note)
    for (const f of await hungFolders(v, note)) {
      if (skip(f) || folder === f || folder.startsWith(f + '/')) continue
      const name = f.split('/').pop()!
      let to = join2(folder, name)
      for (let n = 2; taken.has(to) || (await exists(v.abs(to))); n++) to = join2(folder, `${name} ${n}`)
      taken.add(to)
      out.push({ from: f, to, note })
    }
  }
  return out
}

/** 跟着那篇挪的记录文件夹挪过去（那篇已经挪好了，这时再查谁提到它）：附件文件夹跟着，数据库块里的路径、指向里面的链接改好；不提交 */
async function relocateCarried(v: Vault, c: { from: string; to: string }, moved?: (from: string, to: string) => void): Promise<{ relinked: string[]; inFolder(p: string): boolean }> {
  const plan = await planRelocate(v, c.from, c.to)
  return { relinked: await relocateNow(v, plan, moved), inFolder: plan.inFolder }
}

/** 挪之前的路径：笔记和它们的附件文件夹、文件夹（连跟着挪的记录文件夹）和它们的附件文件夹、整组挪的文件（其中笔记的附件文件夹） */
const oldPaths = (notes: string[], dirs: string[], carry: MovePlan['carry'], flat: string[] = []) => {
  const ds = [...dirs, ...carry.map((c) => c.from)]
  const mds = [...notes, ...flat.filter((p) => /\.md$/i.test(p))]
  return [...notes, ...flat, ...mds.map(attachmentDir), ...ds, ...ds.map((d) => `${ATTACHMENTS_DIR}/${d}`)]
}

/**
 * 照打算挪（不提交）：文件夹整个挪（附件文件夹跟着），笔记用 vault.move（附件文件夹、它自己的链接跟着），整组的文件照原名挪过去
 * （其中笔记的附件文件夹跟着、它自己的链接改好；读 PDF 的截图在 附件/<PDF 名字>/，只看名字，不用挪），
 * 别的笔记里指向它们的相对链接、只写名字认不出了的双链改好，置顶、读到哪.json 换路径。返回挪了哪些、链接跟着改了的笔记、这一步碰过哪些路径（提交用）
 */
export async function moveManyNow(v: Vault, plan: MovePlan, moved?: (from: string, to: string) => void): Promise<{ moves: Moved[]; relinked: string[]; touched(p: string): boolean }> {
  const { into, dirs, notes, groups, carry, candidates } = plan
  const under = (p: string, d: string) => p === d || p.startsWith(d + '/')
  const olds = oldPaths(notes, dirs, carry, groups.flat())
  const moves: Moved[] = []
  const touched = new Set<string>()
  for (const d of dirs) {
    const plan = await planRelocate(v, d, join2(into(d), d.split('/').pop()!))
    for (const r of await relocateNow(v, plan, moved)) touched.add(r)
    moves.push({ from: d, to: plan.to })
  }
  // 挪过的文件夹里的笔记现在在新地方：后面按新路径读
  const remap = (p: string) => {
    for (const m of moves) if (under(p, m.from)) return m.to + p.slice(m.from.length)
    return p
  }
  for (const p of notes) {
    const to = await v.move(remap(p), into(p))
    await repin(v, remap(p), to)
    moved?.(p, to)
    moves.push({ from: p, to })
  }
  // 整组的文件：照原名挪过去（去处没有同名的，打算时查过；挂着图的笔记撞名的照 renamed 存成「X 2」）；其中笔记的附件文件夹跟着
  const fileMoves: { from: string; to: string }[] = []
  for (const g of groups) {
    const folder = into(g[0]!)
    const dest = g.map((p) => ({ from: p, to: plan.renamed.get(p) ?? join2(folder, p.split('/').pop()!) }))
    const atts: { from: string; to: string }[] = []
    for (const m of dest.filter((x) => /\.md$/i.test(x.from))) {
      const a = { from: attachmentDir(m.from), to: attachmentDir(m.to) }
      if ((await stat(v.abs(a.from)).catch(() => null))?.isDirectory() && !(await exists(v.abs(a.to)))) atts.push(a)
    }
    // 和写笔记排同一个队：挪的时候编辑器要存的字等着，挪完登记好新路径再写，不写回旧路径
    await v.exclusive(async () => {
      await mkdir(folder ? v.abs(folder) : v.root, { recursive: true })
      for (const m of dest) await rename(v.abs(m.from), v.abs(m.to))
      for (const a of atts) {
        await mkdir(v.abs(parentOf(a.to)), { recursive: true })
        await rename(v.abs(a.from), v.abs(a.to))
      }
      for (const m of dest) if (/\.md$/i.test(m.from)) await v.followOwnMove(m.from, m.to)
    })
    for (const m of dest) {
      moved?.(m.from, m.to)
      await repin(v, m.from, m.to)
    }
    const main = dest[0]!.to
    moves.push(...dest.map((m, i) => (i ? { ...m, hung: main } : m)))
    fileMoves.push(...dest, ...atts)
  }
  // 跟着笔记挪的记录文件夹：整个挪（附件文件夹跟着），数据库块里的路径、指向里面的链接改好；排在笔记后面（moves[0] 还是挪的那一样）
  for (const c of carry) {
    for (const r of (await relocateCarried(v, c, moved)).relinked) touched.add(r)
    moves.push({ from: c.from, to: c.to, with: moves.find((m) => m.from === c.note)?.to ?? c.note })
  }
  // 别的笔记里指向挪走的笔记、它们的附件、挪走的文件的相对链接：按新位置改（vault.move 挪的笔记自己的链接它改过了）
  // 整组挪的笔记（挂着图的那种，task-009pm）不算：它们照原样 rename，自己的链接在下面按挪之前的位置改，不是 vault.move 改过的
  const noteMoves = moves.filter((m) => /\.md$/i.test(m.from) && !m.hung && !fileMoves.some((f) => f.from === m.from))
  const map = (p: string): string | null => {
    for (const m of noteMoves) {
      if (p === m.from) return m.to
      const af = attachmentDir(m.from)
      if (under(p, af)) return attachmentDir(m.to) + p.slice(af.length)
    }
    for (const m of fileMoves) if (under(p, m.from)) return m.to + p.slice(m.from.length)
    return null
  }
  // 什么挪到了哪（文件夹连里面的、笔记和文件夹的附件文件夹）：只写名字的双链挪之前认的是谁、现在该是谁
  const atts = moves.filter((m) => /\.md$/i.test(m.from) || m.with || dirs.includes(m.from)).map((m) => ({ from: attachmentDir(m.from), to: attachmentDir(m.to) }))
  const mapAll = (p: string): string | null => {
    for (const m of [...moves, ...atts]) if (under(p, m.from)) return m.to + p.slice(m.from.length)
    return null
  }
  const after = await allFiles(v)
  const vaultMoved = new Set(noteMoves.filter((m) => !m.with).map((m) => m.from))
  for (const c of candidates) {
    const now = mapAll(c) ?? c
    const bytes = await readFile(v.abs(now)).catch(() => null)
    if (!bytes) continue
    const { text, meta } = decodeNote(bytes)
    if (meta.readOnly) continue
    // vault.move 挪的那篇自己的相对链接它改过了；整组挪的笔记照它挪之前的位置认自己的相对链接
    const own = fileMoves.some((m) => m.from === c)
    const step = vaultMoved.has(c) ? text : remapLinks(text, own ? c : now, now, map)
    const next = followWikiLinks(step, c, now, plan.files, after, mapAll)
    if (next === text) continue
    await atomicWrite(v.abs(now), encodeNote(next, meta))
    touched.add(now)
  }
  if (plan.readAt) await moveReadAt(v, mapAll)
  // 链接跟着改了的笔记（不算挪了的那些自己）：挪之前已经把它们上面没提交的字提交了，这会儿有改动就是这一步改的
  const relinked = (await git.status(v.root)).map((x) => x.path).filter((p) => /\.md$/i.test(p) && (touched.has(p) || candidates.has(p)) && !moves.some((m) => under(p, m.to) || under(p, m.from)))
  const news = moves.flatMap((m) => [m.to, attachmentDir(m.to)])
  // 提到它们的笔记（vault.move 已经替挪的那篇改过链接的也在里面）：挪之前已经把上面没提交的字提交了，这会儿有改动就是这一步改的
  return {
    moves,
    relinked,
    touched: (p) => olds.some((d) => under(p, d)) || news.some((d) => under(p, d)) || touched.has(p) || candidates.has(p) || p === PINS_FILE || p === LEFT_FILE,
  }
}

/**
 * 读到哪.json 里挪走的 PDF / HTML 换成新路径（和读 PDF、网页「对着看」排同一个写队，ParaRead 正写到一半时这次不改）。
 * 不提交：它平时就跟着下一次提交带上（2026-12-10）。撤回挪动时（main/index.ts 的 ai:revert）照那次撤回里的改名再换回来
 */
export async function moveReadAt(v: Vault, map: (p: string) => string | null) {
  await inReadAtTurn(async () => {
    const { text: prev, file } = await readReadAtFile(v.abs(READ_AT_FILE))
    let changed = false
    const files: ReadAtMap = {}
    for (const [k, e] of Object.entries(file.files)) {
      const to = map(k)
      if (to && to !== k) changed = true
      files[to ?? k] = e
    }
    if (changed) await atomicWrite(v.abs(READ_AT_FILE), withPdfReadAt(prev, files))
  }).catch((e) => {
    if (!(e instanceof ReadAtUnreadable)) throw e
  })
}

const fileStem = (p: string) => p.split('/').pop()!.replace(/\.md$/i, '')
