/**
 * 课件桥（task-1n6dq 第二期 A 路）主进程这一半：一份库里的 HTML 能用哪几样（shared/course-bridge.ts 的三样），读它所在文件夹里的文件。
 * - 技能做的：<head> 里 canvas-notes-skill 写着的技能在库里、保存时开着「课件桥」，三样都给；
 * - 别的：页顶问一次「允许 / 拒绝」，记在库里 .canvas-notes/课件桥.json（库里的路径 → allow / deny），一次提交，跟 Git 走；
 * - 读文件只在它自己所在的文件夹里（子文件夹可以），. 开头的不给；每次都在这里再查一遍能力（界面那一半给的不算数）。
 */
import { atomicWrite } from '@cn/atomic'
import * as git from '@cn/git'
import { ipcMain } from 'electron'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import { BRIDGE_CAPS, BRIDGE_FILE, type BridgeCap, type BridgeStatus, safeName, SKILL_META, skillTag, sourceName } from '../shared/course-bridge'
import { t, tv } from '../shared/i18n'
import { htmlMeta } from './folder-home'
import { bridgeSkill } from './skills'
import type { Vault } from './vault'

const MAX_READ = 2_000_000

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

function needHtml(p: unknown): string {
  if (typeof p !== 'string' || !/\.html?$/i.test(p) || p.startsWith('/') || p.split('/').some((x) => x === '..' || x === '')) throw new Error(t('不是 HTML'))
  return p
}

async function head(v: Vault, rel: string): Promise<string> {
  const fh = await open(v.abs(rel), 'r')
  try {
    const buf = Buffer.alloc(20_000)
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
    return buf.subarray(0, bytesRead).toString('utf8')
  } finally {
    await fh.close()
  }
}

type Decisions = Record<string, 'allow' | 'deny'>
async function decisions(v: Vault): Promise<Decisions> {
  try {
    const o = JSON.parse(await readFile(v.abs(BRIDGE_FILE), 'utf8')) as unknown
    if (!o || typeof o !== 'object') return {}
    return Object.fromEntries(Object.entries(o as Record<string, unknown>).filter((e): e is [string, 'allow' | 'deny'] => e[1] === 'allow' || e[1] === 'deny'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return {}
    throw e
  }
}

const isFile = (abs: string) => stat(abs).then((s) => s.isFile(), () => false)

/** <head> 里的「来源」是哪篇：同一个文件夹里的同名笔记先，再找库里同名的（多篇同名取路径最短的） */
async function sourceNote(v: Vault, html: string, raw: string | undefined): Promise<string | null> {
  const s = sourceName(raw)
  if (!s) return null
  if ('path' in s) return (await isFile(v.abs(s.path))) ? s.path : null
  const dir = dirOf(html)
  const near = `${dir ? dir + '/' : ''}${s.name}.md`
  if (await isFile(v.abs(near))) return near
  const hits = (await v.list()).map((f) => f.path).filter((p) => p.split('/').pop() === `${s.name}.md`)
  return hits.sort((a, b) => a.length - b.length || a.localeCompare(b))[0] ?? null
}

export async function bridgeStatus(v: Vault, html: string): Promise<BridgeStatus> {
  const meta = htmlMeta(await head(v, html))
  const folder = dirOf(html)
  const note = await sourceNote(v, html, meta['来源']) // 不翻：写进文件的属性名
  const tag = skillTag(meta[SKILL_META])
  const sk = tag ? await bridgeSkill(v, tag.slug) : null
  if (sk) return { caps: [...BRIDGE_CAPS], why: 'skill', note, folder, skill: { slug: sk.slug, name: sk.name, version: tag!.version || sk.version } }
  const d = (await decisions(v))[html]
  return { caps: d === 'allow' ? [...BRIDGE_CAPS] : [], why: d ?? 'ask', note, folder }
}

async function need(v: Vault, html: string, cap: BridgeCap) {
  if (!(await bridgeStatus(v, html)).caps.includes(cap)) throw new Error(t('这个网页没有获得「{cap}」这项能力', { cap: capName(cap) }))
}
const capName = (c: BridgeCap) => (c === 'ask' ? t('问 AI') : c === 'note' ? t('记录到笔记') : t('读所在的文件夹'))

export function registerCourseBridge(d: { vault(): Vault; send(ch: string, ...a: unknown[]): void }) {
  ipcMain.handle('bridge:status', (_e, html: unknown) => bridgeStatus(d.vault(), needHtml(html)))

  /** 页顶「允许 / 拒绝」：记进库里、提交一次 */
  ipcMain.handle('bridge:decide', async (_e, html: unknown, allow: unknown) => {
    const p = needHtml(html)
    if (typeof allow !== 'boolean') throw new Error(t('参数不对'))
    const v = d.vault()
    const all = { ...(await decisions(v)), [p]: allow ? ('allow' as const) : ('deny' as const) }
    await atomicWrite(v.abs(BRIDGE_FILE), JSON.stringify(all, null, 2) + '\n', { mkdir: true })
    const name = p.split('/').pop()!
    // 不翻：提交说明写进库，跟库语言
    await git.commitPaths(v.root, [BRIDGE_FILE], allow ? tv('课件桥：允许「{name}」', { name }) : tv('课件桥：拒绝「{name}」', { name }))
    return bridgeStatus(v, p)
  })

  /** 读所在文件夹里的一个文件（字）；不给名字是列出这个文件夹里的文件（不进子文件夹、不列 . 开头的） */
  ipcMain.handle('bridge:read', async (_e, html: unknown, name: unknown) => {
    const p = needHtml(html)
    const v = d.vault()
    await need(v, p, 'folder')
    const dir = dirOf(p)
    if (name === undefined || name === null) {
      const ents = await readdir(dir ? v.abs(dir) : v.root, { withFileTypes: true })
      return ents.filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => e.name).sort()
    }
    if (typeof name !== 'string' || !safeName(name)) throw new Error(t('文件名不对'))
    const abs = v.abs(`${dir ? dir + '/' : ''}${name}`)
    const st = await stat(abs).catch(() => null)
    if (!st?.isFile()) throw new Error(t('没有这个文件：{name}', { name }))
    if (st.size > MAX_READ) throw new Error(t('文件太大，无法读取：{name}', { name }))
    return readFile(abs, 'utf8')
  })
}
