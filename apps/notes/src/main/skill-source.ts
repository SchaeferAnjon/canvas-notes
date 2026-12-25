/**
 * 存储为技能「照什么起草」（task-xk4yl，shared/skill-source.ts）在主进程这一半：看哪些文件真在盘上、把一份读成字。
 * 路径是库里的（相对库）或整条的（库外也行：用户指着的 notebook 常在别的文件夹）；只收认得的几种，只读不写。
 */
import { ipcMain } from 'electron'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { extOf, notebookText, SOURCE_EXT, SOURCE_MAX, sourceName } from '../shared/skill-source'
import { t } from '../shared/i18n'
import type { Vault } from './vault'

const MAX_BYTES = 40_000_000

const absOf = (v: Vault, p: string) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : isAbsolute(p) ? p : v.abs(p))
const known = (p: string) => (SOURCE_EXT as readonly string[]).includes(extOf(p))

async function isFile(abs: string): Promise<boolean> {
  try {
    return (await stat(abs)).isFile()
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EACCES' || code === 'EPERM' || code === 'ENAMETOOLONG') return false
    throw e
  }
}

async function textOf(abs: string): Promise<string> {
  const ext = extOf(abs)
  if (ext === 'pdf') {
    const { readPdfText } = await import('./search/pdf-read')
    return (await readPdfText(abs)).pages.map((p, i) => `第 ${i + 1} 页\n${p.map((b) => b.text).join('\n')}`).join('\n\n')
  }
  const raw = await readFile(abs, 'utf8')
  return ext === 'ipynb' ? notebookText(raw) : raw
}

export function registerSkillSource(d: { vault(): Vault }) {
  /** 这几条里盘上真有、又认得的 */
  ipcMain.handle('skills:sources', async (_e, paths: unknown) => {
    if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string')) throw new Error('参数不对')
    const v = d.vault()
    const ok = await Promise.all((paths as string[]).slice(0, 200).map(async (p) => known(p) && (await isFile(absOf(v, p)))))
    return (paths as string[]).filter((_p, i) => ok[i])
  })

  /** 读成字：notebook 是说明、代码和输出的文字，PDF 是各页的字，别的是原文 */
  ipcMain.handle('skills:source', async (_e, path: unknown) => {
    if (typeof path !== 'string' || !known(path)) throw new Error('参数不对')
    const abs = absOf(d.vault(), path)
    if ((await stat(abs)).size > MAX_BYTES) throw new Error(t('「{name}」太大，无法读取', { name: sourceName(path) }))
    const text = await textOf(abs)
    if (!text.trim()) throw new Error(t('「{name}」里没有可读的文字', { name: sourceName(path) }))
    return { path, name: sourceName(path), text: text.slice(0, SOURCE_MAX), ...(text.length > SOURCE_MAX ? { cut: true } : {}) }
  })
}
