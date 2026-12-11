/**
 * 大文件存进库时提醒（task-9qvqk）：一个文件大于 20 MB（动图、视频）时，提交前在底栏说一句；
 * 大于 100 MB、远程是 GitHub 时说推送会被拒（GitHub 单个文件上限 100 MB，整包传完才拒）。
 * 文件进库的路子很多（拖进来、粘贴、剪藏、导入、访达里直接放），都要经过提交，所以在提交那里看：
 * 自动提交、「现在提交」、同步前（同步会先提交）。每个文件每次打开软件只说一次。只提醒，不拦、不改文件。
 */
import { stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { FileStatus } from '@cn/git'
import { t } from '../shared/i18n'

const MB = 1024 * 1024
/** 大于这么大就提醒（同步会明显变慢） */
export const LARGE_BYTES = 20 * MB
/** GitHub 单个文件的硬上限（超过就拒收整次推送） */
export const GITHUB_MAX_BYTES = 100 * MB

/** 这一批大文件（大于 20 MB，路径和字节数）要说的那一句；没有就是 null。几个一起时只说一句，点名最大的那个 */
export function largeFileNotice(files: { path: string; bytes: number }[], github: boolean): string | null {
  const big = files.filter((f) => f.bytes > LARGE_BYTES).sort((a, b) => b.bytes - a.bytes)
  const top = big[0]
  if (!top) return null
  const name = basename(top.path)
  const mb = Math.round(top.bytes / MB)
  const over = github && top.bytes > GITHUB_MAX_BYTES
  if (big.length === 1)
    return over ? t('「{name}」{mb} MB，超过 GitHub 单个文件 100 MB 的上限：推送会被拒绝', { name, mb }) : t('「{name}」{mb} MB，大于 20 MB：同步会变慢', { name, mb })
  return over
    ? t('{n} 个文件大于 20 MB，「{name}」{mb} MB 超过 GitHub 单个文件 100 MB 的上限：推送会被拒绝', { n: big.length, name, mb })
    : t('{n} 个文件大于 20 MB（最大「{name}」{mb} MB）：同步会变慢', { n: big.length, name, mb })
}

const told = new Set<string>()

/** 这一批没提交的文件里大于 20 MB、这次打开软件还没说过的：合成一句交给 notify（进底栏；里面有大 GIF 时那一句带「转换」「不用」，main/big-gif.ts） */
export async function warnLargeFiles(root: string, changes: FileStatus[], github: boolean, notify: (text: string, files: { path: string; bytes: number }[]) => void | Promise<void>): Promise<void> {
  const fresh: { path: string; bytes: number }[] = []
  for (const c of changes) {
    if (c.code.includes('D') || told.has(`${root}\0${c.path}`)) continue
    let bytes: number
    try {
      bytes = (await stat(join(root, c.path))).size
    } catch (e) {
      // 提交前这一会儿又被删了、挪走了
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw e
    }
    if (bytes > LARGE_BYTES) fresh.push({ path: c.path, bytes })
  }
  const text = largeFileNotice(fresh, github)
  if (!text) return
  for (const f of fresh) told.add(`${root}\0${f.path}`)
  await notify(text, fresh)
}
