/**
 * 待定排队（task-1wlgb，用户 12-13 选「下一晚排队再列」，偏好「梦游待定排队再列」）：
 * - 一晚最多列 UNSURE_MAX 条（每篇 UNSURE_PER_NOTE 条，dream.ts 的 capUnsure 照把握挑）；没列上的不丢，下一晚和新判出的一起再按把握排；
 * - 一对连着 UNSURE_MISS_MAX 晚都没排进来，就不再列，记进这晚统计的「已排除」；哪一晚列上了，连着没列上的晚数从头算；
 * - 判过的一对下一晚照梦游进度（dream-ledger.ts）里的结果直接排，不再问 AI（这里不碰 AI）。
 * 存在库里 .canvas-notes/梦游/待定.json（应用的状态文件：不算没提交的改动，同步时按条取较新的合，不出冲突副本，见 @cn/format state-merge.ts）。
 * { version: 1, pairs: { 两篇路径（无序）: { miss, night, at, out? } } }。不依赖 Electron。
 */
import { atomicWrite } from '@cn/atomic'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { DreamItem } from '../shared/api'
import { undirected } from './dream-ledger'

export const UNSURE_FILE = '.canvas-notes/梦游/待定.json'
/** 连着几晚没列上就不再列 */
export const UNSURE_MISS_MAX = 3

export interface UnsureQueue {
  version: 1
  /** miss：连着几晚没列上；night：最近记过的那一晚（同一晚梦游两次不重复数）；at：改的时刻（同步按条取较新的）；out：已排除 */
  pairs: Record<string, { miss: number; night: string; at: number; out?: true }>
}

export const emptyQueue = (): UnsureQueue => ({ version: 1, pairs: {} })

/** 一条待定是哪一对：判它时的两篇（无序）；没有判法记录的（词条链回）用原句那篇和链到那篇 */
export function unsureKey(it: DreamItem): string {
  const a = it.judged?.a.path ?? it.own?.path ?? it.files[0] ?? ''
  const b = it.judged?.b.path || it.target?.path || it.title
  return undirected(a, b)
}

/**
 * 列之前：已排除的几对从这晚的待定里拿掉（报告里的和收下词条才出来的 held 一起），返回拿掉了几条
 */
export function dropExcluded(q: UnsureQueue, items: DreamItem[], held?: Record<string, DreamItem[]>): number {
  const out = (i: DreamItem) => i.group === 'unsure' && q.pairs[unsureKey(i)]?.out === true
  let n = 0
  for (const list of [items, ...Object.values(held ?? {})]) {
    const next = list.filter((i) => !(out(i) && ++n))
    list.splice(0, list.length, ...next)
  }
  return n
}

/**
 * 列完以后记账：pool 是这晚排的全部待定，listed 是列上的那几条。列上的从头算，没列上的这晚算一次（同一晚不重复算），
 * 连着 UNSURE_MISS_MAX 晚没列上的标已排除。返回还在排队的条数和这晚新排除的条数
 */
export function recordNight(q: UnsureQueue, pool: DreamItem[], listed: Set<DreamItem>, night: string, at: number): { waiting: number; excluded: number } {
  let waiting = 0
  let excluded = 0
  const seen = new Set<string>()
  for (const it of pool) {
    const k = unsureKey(it)
    if (seen.has(k)) continue
    seen.add(k)
    const was = q.pairs[k]
    if (listed.has(it)) {
      q.pairs[k] = { miss: 0, night, at }
      continue
    }
    const miss = was?.night === night ? was.miss : (was?.miss ?? 0) + 1
    if (miss >= UNSURE_MISS_MAX) {
      q.pairs[k] = { miss, night, at, out: true }
      excluded++
    } else {
      q.pairs[k] = { miss, night, at }
      waiting++
    }
  }
  return { waiting, excluded }
}

const fileOf = (root: string) => join(root, UNSURE_FILE)

/** 读；没有这个文件、读不懂的给空表（手改坏了不让梦游停下），每条检查 */
export async function loadQueue(root: string): Promise<UnsureQueue> {
  let raw: string
  try {
    raw = await readFile(fileOf(root), 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return emptyQueue()
    throw e
  }
  let x: unknown
  try {
    x = JSON.parse(raw)
  } catch {
    return emptyQueue()
  }
  const q = emptyQueue()
  const pairs = (x as { pairs?: unknown })?.pairs
  if (pairs && typeof pairs === 'object')
    for (const [k, v] of Object.entries(pairs as Record<string, UnsureQueue['pairs'][string]>))
      if (v && typeof v.miss === 'number' && typeof v.night === 'string' && typeof v.at === 'number') q.pairs[k] = { miss: v.miss, night: v.night, at: v.at, ...(v.out ? { out: true as const } : {}) }
  return q
}

/** 写盘（不提交：状态文件跟着下一次提交、同步带上） */
export async function saveQueue(root: string, q: UnsureQueue): Promise<void> {
  await mkdir(dirname(fileOf(root)), { recursive: true })
  await atomicWrite(fileOf(root), JSON.stringify(q, null, 2) + '\n')
}
