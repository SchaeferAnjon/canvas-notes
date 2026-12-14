/**
 * 一篇笔记上有什么（@cn/format 的 noteContent，task-7e7ls）：主进程这边读好 md、手写（附件/<笔记>/笔迹.ink）、这篇自己的附件文件夹交过去。
 * 「是不是空的」「AI 删、覆盖前要不要先问」都用这里，不在别处另看 md。
 */
import { ATTACHMENTS_DIR, attachmentDir, decodeNote, INK_FILE, isBlankContent, type NoteContent, noteContent } from '@cn/format'
import { readdir, readFile, stat } from 'node:fs/promises'
import { ipcMain } from 'electron'
import { join } from 'node:path'
import type { Vault } from './vault'

/** 读内容只要库根和拼路径（命令行那一步的检查只拿到库根，见 agent/step-gate.ts） */
export type VaultLike = Pick<Vault, 'root' | 'abs'>
export const vaultAt = (root: string): VaultLike => ({ root, abs: (rel: string) => join(root, rel) })

const missing = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')

async function readOr(abs: string): Promise<Buffer | null> {
  try {
    return await readFile(abs)
  } catch (e) {
    if (missing(e)) return null
    throw e
  }
}

/** 这篇自己附件文件夹里的文件（含子文件夹，相对那个文件夹） */
async function ownFiles(v: VaultLike, rel: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (dir: string, pre: string) => {
    let ents
    try {
      ents = await readdir(dir, { withFileTypes: true })
    } catch (e) {
      if (missing(e)) return
      throw e
    }
    for (const e of ents) {
      if (e.isDirectory()) await walk(`${dir}/${e.name}`, `${pre}${e.name}/`)
      else if (e.isFile() && e.name !== INK_FILE) out.push(pre + e.name)
    }
  }
  await walk(v.abs(attachmentDir(rel)), '')
  return out
}

export interface NoteContentAt extends NoteContent {
  path: string
  /** 笔迹文件最后改的时间（毫秒）；没有手写是 null */
  inkAt: number | null
}

/** 一篇（md）上的内容和手写原文（board_list 画缩略图要）；这篇不在了返回 null */
export async function contentWithInk(v: VaultLike, rel: string): Promise<{ c: NoteContentAt; ink: string } | null> {
  const md = await readOr(v.abs(rel))
  if (md === null) return null
  const inkPath = v.abs(`${attachmentDir(rel)}/${INK_FILE}`)
  const ink = (await readOr(inkPath))?.toString('utf8') ?? ''
  const c = noteContent(decodeNote(md).text, ink, await ownFiles(v, rel))
  const inkAt = ink ? (await stat(inkPath)).mtimeMs : null
  return { c: { ...c, path: rel, inkAt }, ink }
}

/** 一篇（md）上的内容；这篇不在了返回 null */
export async function contentOf(v: VaultLike, rel: string): Promise<NoteContentAt | null> {
  return (await contentWithInk(v, rel))?.c ?? null
}

/** 一篇是空的（字、手写、贴纸胶带、图片、嵌入物一样都没有）；不在了也算空 */
export async function noteBlank(v: VaultLike, rel: string): Promise<boolean> {
  const c = await contentOf(v, rel)
  return !c || isBlankContent(c)
}

/** 一个文件夹里（含子文件夹）每一篇 md 的内容；不进 . 开头的和 附件/ */
export async function contentUnder(v: VaultLike, dir: string): Promise<NoteContentAt[]> {
  const out: NoteContentAt[] = []
  const walk = async (d: string) => {
    let ents
    try {
      ents = await readdir(d ? v.abs(d) : v.root, { withFileTypes: true })
    } catch (e) {
      if (missing(e)) return
      throw e
    }
    for (const e of ents) {
      if (e.name.startsWith('.') || (!d && e.name === ATTACHMENTS_DIR)) continue
      const rel = d ? `${d}/${e.name}` : e.name
      if (e.isDirectory()) await walk(rel)
      else if (/\.md$/i.test(e.name)) {
        const c = await contentOf(v, rel)
        if (c) out.push(c)
      }
    }
  }
  await walk(dir)
  return out
}

export function registerNoteContent(vault: () => Vault) {
  ipcMain.handle('note:content', (_e, rel: unknown) => {
    if (typeof rel !== 'string' || !rel) throw new Error('笔记路径不对')
    return contentOf(vault(), rel)
  })
}
