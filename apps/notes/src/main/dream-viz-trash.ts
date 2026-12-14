/**
 * 丢掉梦游做的一张可视化（task-o45xb，用户定「丢掉 = 移到废纸篓」）：那份 HTML 只在梦游分支上，丢掉以后报告一收它就没了。
 * 这里把它先单独提交进库（只这一个文件，笔记不动），再走文件树删 HTML 的那条路（trashFiles：进废纸篓、当场一次删除提交），
 * 「最近删除」里就有它，30 天里能恢复。这一条记成丢掉，和别的丢掉一样能在「已处理」里撤销（再收下时照常 cherry-pick 那次提交）。
 * 不依赖 Electron（废纸篓那一步由调的人给），单元测试直接跑。
 */
import { atomicWrite } from '@cn/atomic'
import * as git from '@cn/git'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { DreamReport } from '../shared/api'
import { closeIfDone } from './dream'

export async function trashDreamViz(root: string, r: DreamReport, id: string, trash: (paths: string[]) => Promise<unknown>): Promise<void> {
  const it = r.items.find((i) => i.id === id)
  if (!it) throw new Error('这份梦游报告中已无此条')
  if (it.group !== 'viz') throw new Error('这一条不是可视化')
  if (it.state !== 'pending') return
  const html = it.files.find((f) => /\.html?$/i.test(f))
  if (!html || !it.commit) throw new Error('这一条没有可视化文件')
  const text = await git.git(root, ['show', `${it.commit}:${html}`])
  await mkdir(dirname(join(root, html)), { recursive: true })
  await atomicWrite(join(root, html), text)
  // 提交说明照「梦游：」开头（最近列表、历史认这个前缀），写清是丢掉的那张
  await git.commitPaths(root, [html], `梦游：可视化「${it.title}」（已丢掉，移到废纸篓）`) // ui-text-keep：提交说明
  await trash([html])
  it.state = 'dropped'
  await closeIfDone(root, r)
}
