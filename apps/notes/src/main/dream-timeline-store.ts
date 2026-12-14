/**
 * 时间线存在哪（task-k0v8u 梦游界面重新设计，用户定「每晚梦游时排好存起来」）：库里 .canvas-notes/梦游/时间线.json，
 * 软件自己的设置文件夹，不写进笔记。{ version: 1, timelines: Timeline[] }。读（生长 › 时间线）在这里，
 * 写（梦游排好、冲突里编辑多一个点）也只走 saveTimelines，别处不另读写这个文件。
 */
import { atomicWrite } from '@cn/atomic'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Timeline, TimelineInfo } from '../shared/api'

export const TIMELINE_FILE = '.canvas-notes/梦游/时间线.json'

const fileOf = (root: string) => join(root, TIMELINE_FILE)

/** 读全部；没有这个文件、读不懂的给空表（手改坏了不让生长打不开），一条条检查 */
export async function loadTimelines(root: string): Promise<Timeline[]> {
  let raw: string
  try {
    raw = await readFile(fileOf(root), 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  let x: unknown
  try {
    x = JSON.parse(raw)
  } catch {
    return []
  }
  const list = (x as { timelines?: unknown })?.timelines
  return Array.isArray(list) ? list.filter(isTimeline) : []
}

function isTimeline(t: unknown): t is Timeline {
  const o = t as Timeline
  return !!o && typeof o.id === 'string' && typeof o.name === 'string' && typeof o.now === 'string' && Array.isArray(o.nodes) && o.nodes.every((n) => typeof n?.id === 'number' && typeof n.path === 'string' && typeof n.quote === 'string' && typeof n.line === 'number')
}

/** 写全部（同 id 的整条换掉）；不提交，提交由调用的一方做（和这晚别的设置文件一次提交） */
export async function saveTimelines(root: string, list: Timeline[]): Promise<void> {
  await mkdir(dirname(fileOf(root)), { recursive: true })
  await atomicWrite(fileOf(root), JSON.stringify({ version: 1, timelines: list }, null, 2) + '\n')
}

/** 生长 › 时间线左栏的一行一件事，最近排过的在前 */
export const timelineInfos = (list: Timeline[]): TimelineInfo[] =>
  [...list]
    .sort((a, b) => b.updated - a.updated)
    .map((t) => ({ id: t.id, name: t.name, count: t.nodes.length, last: t.nodes[t.nodes.length - 1]?.quote ?? '', updated: t.updated }))
