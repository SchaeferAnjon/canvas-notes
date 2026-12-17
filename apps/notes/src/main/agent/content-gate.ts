/**
 * AI 要删、清空、整篇覆盖的笔记上有它读不懂的内容（手写、贴纸胶带、图片）：先停下问用户，用户同意了才动（task-7e7ls，2026-12-13）。
 * 起因：12-13 AI 整理库时只看了 md，把三块只有手写的白板当成空的，用 note_delete 连手写一起删了（docs 见 41mf-白板调查）。
 *
 * 两条路都过这里：
 * - 画布笔记自己的工具：note_delete、note_write（mode=replace）。Mac 上照网页那几下（index.ts askFirst）的办法：第一次回「先问」、什么都不做，
 *   AI 在对话里问一句、停下；用户回话以后（下一轮）AI 带 confirmed 再来才做。手机全能模式在手机上点头。
 * - 全能模式下命令行自己的一步（Claude Code 的 Bash rm / mv / > 重定向、Write、Edit；Codex、Gemini、OpenCode 经 gate-map.ts 换成这几样）：
 *   不放行时把「先问」那句交给 AI 当原因；问过、用户回了话的下一轮同一步放行。
 * 没有手写和图片的照旧直接做，不多问。问过的记半小时；用户点了「拒绝」就全忘掉。
 */
import { basename, dirname } from 'node:path'
import { readdir, readFile, stat } from 'node:fs/promises'
import { hasUnreadable, IMAGE_EXTS, INK_FILE, inkContent, mediaRefs } from '@cn/format'
import { titleOf } from '../../shared/layout'
import type { WebRisk } from '../../shared/agent'
import { fileEffects } from '../mobile-ai/danger'
import { contentOf, contentUnder, contentWithInk, type NoteContentAt, type VaultLike as Vault } from '../note-content'

export type ContentRisk = Extract<WebRisk, 'delete' | 'replace'>

export interface ContentHit {
  kind: ContentRisk
  /** 碰到的那几篇（相对库根）和上面的东西（「手写 664 笔」） */
  notes: { path: string; said: string }[]
}

const IMAGE = new RegExp(`\\.(${IMAGE_EXTS.join('|')})$`, 'i')

/** 这篇上读不懂的：「手写 664 笔、图片 2 张」；都没有是空字 */
export function unreadableSaid(c: Pick<NoteContentAt, 'ink' | 'decor' | 'images'> | null | undefined): string {
  if (!c) return ''
  // 不翻：交给 AI、写进步骤行的话（步骤行照中文）
  return [c.ink ? `手写 ${c.ink} 笔` : '', c.decor ? `贴纸和胶带 ${c.decor} 个` : '', c.images ? `图片 ${c.images} 张` : ''].filter(Boolean).join('、')
}

const isDir = async (abs: string) => {
  try {
    return (await stat(abs)).isDirectory()
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' || (e as NodeJS.ErrnoException).code === 'ENOTDIR') return null
    throw e
  }
}

/** 库里的相对路径；库外、就是库本身返回 null */
function relOf(v: Vault, abs: string): string | null {
  const roots = [v.root, v.root.replace(/^\/private(?=\/)/, '')]
  for (const r of roots) if (abs.startsWith(r + '/')) return abs.slice(r.length + 1)
  return null
}

/** 附件/ 下面一个文件或文件夹归哪篇笔记（附件/<笔记路径去掉 .md>/…）：手写、图片按那篇说 */
function ownerOf(rel: string): string {
  const inner = rel.replace(/^附件\//, '')
  return (rel.endsWith('/' + INK_FILE) ? dirname(inner) : inner.includes('/') ? dirname(inner) : inner) + '.md'
}

/** 删掉这个路径（文件或文件夹）会带走哪些读不懂的内容 */
export async function deleteHits(v: Vault, rel: string): Promise<ContentHit['notes']> {
  const dir = await isDir(v.abs(rel))
  if (dir === null) return []
  const out: ContentHit['notes'] = []
  if (rel === '附件' || rel.startsWith('附件/')) {
    // 直接删附件：手写文件、图片
    const files = dir ? await filesUnder(v, rel) : [rel]
    const inks = files.filter((f) => f.endsWith('/' + INK_FILE))
    const imgs = files.filter((f) => IMAGE.test(f))
    for (const f of inks) {
      const n = inkContent(await readText(v, f))
      if (n.ink + n.decor) out.push({ path: ownerOf(f), said: unreadableSaid({ ink: n.ink, decor: n.decor, images: 0 }) })
    }
    if (imgs.length) out.push({ path: imgs.length === 1 ? imgs[0]! : rel, said: `图片 ${imgs.length} 张` })
    return out
  }
  if (dir) {
    for (const c of await contentUnder(v, rel)) if (hasUnreadable(c)) out.push({ path: c.path, said: unreadableSaid(c) })
    return out
  }
  if (/\.md$/i.test(rel)) {
    const c = await contentOf(v, rel)
    if (c && hasUnreadable(c)) out.push({ path: rel, said: unreadableSaid(c) })
  } else if (IMAGE.test(rel)) out.push({ path: rel, said: '图片 1 张' })
  return out
}

const readText = (v: Vault, rel: string) => readFile(v.abs(rel), 'utf8')

async function filesUnder(v: Vault, rel: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (d: string) => {
    for (const e of await readdir(v.abs(d), { withFileTypes: true })) {
      const p = `${d}/${e.name}`
      if (e.isDirectory()) await walk(p)
      else out.push(p)
    }
  }
  await walk(rel)
  return out
}

/**
 * 把这篇整个换成 next（next 不给：换成什么看不到，比如 cp、mv、> 重定向盖过来）会丢掉哪些读不懂的：
 * 有手写、贴纸胶带的一律算（md 整篇换掉以后，手写和卡片对不上了）；图片只算新的里面没了的
 */
export async function replaceHits(v: Vault, rel: string, next?: string): Promise<ContentHit['notes']> {
  if (rel.endsWith('/' + INK_FILE)) {
    const n = (await isDir(v.abs(rel))) === null ? { ink: 0, decor: 0 } : inkContent(await readText(v, rel))
    return n.ink + n.decor ? [{ path: ownerOf(rel), said: unreadableSaid({ ...n, images: 0 }) }] : []
  }
  if (IMAGE.test(rel)) return (await isDir(v.abs(rel))) === false ? [{ path: rel, said: '图片 1 张' }] : []
  if (!/\.md$/i.test(rel)) return []
  const got = await contentWithInk(v, rel)
  if (!got) return []
  const { c } = got
  const lost = next === undefined ? c.images : mediaRefs(await readText(v, rel)).filter((r) => !next.includes(r)).length
  const shown = { ink: c.ink, decor: c.decor, images: lost }
  return c.ink + c.decor + lost ? [{ path: rel, said: unreadableSaid(shown) }] : []
}

/** 改一段（Edit 的 old_string → new_string，或者 diff 里删掉、加上的行）：删掉的图片、嵌入物，挂着手写的卡（ink=1 那一行） */
async function editHits(v: Vault, rel: string, olds: string[], news: string[]): Promise<ContentHit['notes']> {
  if (rel.endsWith('/' + INK_FILE)) return replaceHits(v, rel)
  if (!/\.md$/i.test(rel)) return []
  const added = news.join('\n')
  const gone = olds.flatMap((o) => mediaRefs(o)).filter((r) => !added.includes(r)).length
  const cards = olds.flatMap((o) => [...o.matchAll(/<!--[^\n]*\bid=([\w-]+)[^\n]*\bink=1\b[^\n]*-->/g)].map((m) => m[1]!)).filter((id) => !new RegExp(`\\bid=${id}\\b`).test(added))
  if (!gone && !cards.length) return []
  // 不翻：交给 AI、写进步骤行的话
  return [{ path: rel, said: [gone ? `图片 ${gone} 张` : '', cards.length ? `挂着手写的卡 ${cards.length} 张` : ''].filter(Boolean).join('、') }]
}

/** 统一 diff 里删掉的行、加上的行（Codex、OpenCode、Gemini 改文件时给的） */
function diffSides(diff: string): { olds: string[]; news: string[] } {
  const olds: string[] = []
  const news: string[] = []
  for (const l of diff.split('\n')) {
    if (l.startsWith('---') || l.startsWith('+++')) continue
    if (l.startsWith('-')) olds.push(l.slice(1))
    else if (l.startsWith('+')) news.push(l.slice(1))
  }
  return { olds: [olds.join('\n')], news: [news.join('\n')] }
}

/** 我们自己的工具（note_delete、note_write 整篇换）要碰的读不懂的内容；不碰返回 null */
export async function toolHit(v: Vault, name: string, args: Record<string, unknown>, rel: string): Promise<ContentHit | null> {
  if (name === 'note_delete') {
    const notes = await deleteHits(v, rel)
    return notes.length ? { kind: 'delete', notes } : null
  }
  if (name === 'note_write' && args.mode !== 'append') {
    const path = /\.md$/i.test(rel) ? rel : `${rel}.md`
    const notes = await replaceHits(v, path, typeof args.text === 'string' ? args.text : '')
    return notes.length ? { kind: 'replace', notes } : null
  }
  return null
}

/** 命令行自己的一步（Claude Code 的叫法）要碰的读不懂的内容；不碰返回 null */
export async function stepHit(v: Vault, tool: string, input: Record<string, unknown>): Promise<ContentHit | null> {
  const s = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : '')
  const rel = (abs: string) => relOf(v, abs)
  if (tool === 'Bash') {
    const fx = fileEffects(s('command'), v.root)
    const del: ContentHit['notes'] = []
    for (const p of fx.deletes) {
      const r = rel(p)
      if (r && !r.startsWith('.')) del.push(...(await deleteHits(v, r)))
    }
    if (del.length) return { kind: 'delete', notes: del }
    const rep: ContentHit['notes'] = []
    for (const o of fx.overwrites) {
      // 挪进、拷进一个文件夹：盖掉的是里面同名的那个
      const to = (await isDir(o.to)) && o.from ? `${o.to}/${basename(o.from)}` : o.to
      const r = rel(to)
      if (r) rep.push(...(await replaceHits(v, r)))
    }
    return rep.length ? { kind: 'replace', notes: rep } : null
  }
  const file = s('file_path')
  const r = file ? rel(file) : null
  if (!r) return null
  let notes: ContentHit['notes'] = []
  if (tool === 'Write') notes = await replaceHits(v, r, typeof input.content === 'string' ? (input.content as string) : undefined)
  else if (tool === 'Edit' || tool === 'MultiEdit') {
    const edits = tool === 'MultiEdit' && Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]) : [input]
    const olds = edits.map((e) => String(e.old_string ?? ''))
    const news = edits.map((e) => String(e.new_string ?? ''))
    const d = s('diff')
    notes = d ? await editHits(v, r, diffSides(d).olds, diffSides(d).news) : olds.some(Boolean) ? await editHits(v, r, olds, news) : []
  }
  return notes.length ? { kind: 'replace', notes } : null
}

// ---------------------------------------------------------------- 问过的记下来

const asked = new Map<string, { turn: number; at: number }>()
const ASK_MS = 30 * 60_000
const keysOf = (h: ContentHit) => h.notes.map((n) => `${h.kind}|${n.path}`)

/**
 * 这一下能不能做：这几篇都在之前的一轮问过（半小时内）、用户回过话，就放行并忘掉；不然记下这一轮问了，返回 false。
 * confirmed：我们的工具要 AI 带上（同网页那几下）；命令行自己的一步没有这个参数，照问过没有算
 */
export function passAsked(turn: number, hit: ContentHit, confirmed = true): boolean {
  return passAskedKeys(turn, keysOf(hit), confirmed)
}

/** 同上，按给的键记（跟着这台电脑走时 Claude Code 权限设置要问的那一步：工具名加参数的指纹，agent/index.ts permissionPrompt） */
export function passAskedKeys(turn: number, keys: string[], confirmed = true): boolean {
  const now = Date.now()
  const ok = confirmed && keys.every((k) => {
    const a = asked.get(k)
    return a && a.turn !== turn && now - a.at < ASK_MS
  })
  if (ok) {
    for (const k of keys) asked.delete(k)
    return true
  }
  for (const k of keys) asked.set(k, { turn, at: now })
  return false
}

/** 用户点了「拒绝」：问过的都忘掉，AI 下一轮再来还得再问 */
export function forgetAsked() {
  asked.clear()
}

const named = (p: string) => (/\.md$/i.test(p) ? `《${titleOf(p)}》` : `「${p}」`)
/** 步骤行「等你点头：」后面那一段：删除《未命名白板》（手写 664 笔） */
export function hitLabel(h: ContentHit): string {
  const first = h.notes[0]!
  const more = h.notes.length > 1 ? ` 等 ${h.notes.length} 篇` : ''
  // 不翻：步骤行（和别的步骤行一样是中文）
  return `${h.kind === 'delete' ? '删除' : '替换'}${named(first.path)}${more}（${first.said}）`
}

/** 交给 AI 的「先问」那句（工具结果，或命令行那一步不放行的原因）；tool：我们的工具要 AI 带 confirmed 再调一次 */
export function hitAsk(h: ContentHit, tool: boolean, why = ''): string {
  const list = h.notes.map((n) => `${named(n.path)}上有${n.said}`).join('；')
  const verb = h.kind === 'delete' ? '删除' : '整篇替换'
  const q = `要我${verb}${h.notes.length > 1 ? `这 ${h.notes.length} 篇` : named(h.notes[0]!.path)}吗？上面有${h.notes[0]!.said}${h.notes.length > 1 ? '等' : ''}`
  // 不翻：回给 AI 的工具结果
  const again = tool ? '再调一次这个工具、参数一样，带上 confirmed: true' : '再做同一步'
  // 不翻：回给 AI 的工具结果
  return `${why}这一步没做：${list}。手写不在 md 里（存在 附件/<笔记路径去掉 .md>/笔迹.ink），md 看着是空的也不是空笔记，${verb}了这些就跟着没了。先在对话里问用户一句「${q}」，然后停下等用户回话；用户说可以以后，${again}。用户说不要就别做，也不要换别的办法（别的命令、脚本、别的工具）去删或覆盖它。`
}
