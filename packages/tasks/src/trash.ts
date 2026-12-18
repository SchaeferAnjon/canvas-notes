/**
 * 「最近删除」（规格 task-4wcw1 第 12 节「删除」，用户 12-18 选「先进最近删除，保留 30 天」）：
 * 笔记里删掉的一行待办或日程（连它的子任务）先记下来，30 天里能放回原来那篇的原处。
 * 存在库里 .canvas-tasks/最近删除/<设备名>.jsonl：一行一个 JSON，每台设备只往自己那份后面加，Git 合并不打架；
 * 读的时候几台设备的合在一起。不存成 .md：免得又被扫成待办。
 * 两种行：删掉的（op: 'del'：原文、路径、上一行、时间、谁删的）和放回去的（op: 'restore'，指着哪一条）。
 * 这里只有纯函数（不碰文件、不拿系统时间），iPhone、iPad 照着移植；读写文件的是各个宿主（画布今日 main/trash.ts）。
 */
import { hashId } from './edit'
import { parseEventLine } from './event'
import { appendLines, insertLines, lineAt, removeBlock, splitLines } from './file'
import { parseTaskLine } from './line'

/** 保留多少天 */
export const TRASH_DAYS = 30
export const TRASH_DIR = '.canvas-tasks/最近删除'

/** 那台设备的那份文件（设备名照 deviceDir 先去掉不能进路径的字） */
export const trashPath = (device: string): string => `${TRASH_DIR}/${device}.jsonl`

/** 谁删的：在哪里删的（app：画布今日里；reminders：提醒事项里删了、同步过来；calendar：日历里删了；agent：Agent 命令） */
export type TrashBy = 'app' | 'notes' | 'reminders' | 'calendar' | 'agent'

export interface TrashEntry {
  op: 'del'
  /** 这一条的编号（照时间、路径、原文算） */
  key: string
  /** 删的时候（本地「YYYY-MM-DDTHH:MM:SS」） */
  at: string
  by: TrashBy
  /** Agent 删的：哪一家（「Claude Code」） */
  who?: string
  /** 哪台设备 */
  device: string
  path: string
  /** 原来在第几行（从 0 数） */
  line: number
  /** 上面那一行的原文（放回去时先找它）；在第一行的是 null */
  prev: string | null
  /** 删掉的几行原文（第一行是那一条，后面是子任务），不带换行 */
  lines: string[]
  title: string
  /** 那一条的 🆔 */
  id: string | null
  kind: 'task' | 'event'
}

export interface TrashRestore {
  op: 'restore'
  key: string
  at: string
  device: string
}

export type TrashRecord = TrashEntry | TrashRestore

const plain = (l: string) => (l.endsWith('\r') ? l.slice(0, -1) : l).replace(/^﻿/, '')

/**
 * 删掉第 n 行那一条（连子任务），记一笔「最近删除」。返回删完的整篇和要加进 jsonl 的那一笔
 */
export function trashBlock(text: string, n: number, meta: { path: string; at: string; by: TrashBy; device: string; who?: string }): { text: string; entry: TrashEntry } {
  const first = lineAt(text, n)
  if (first === undefined) throw new Error(`没有第 ${n + 1} 行`)
  const t = parseTaskLine(first)
  const ev = t ? null : parseEventLine(first)
  if (!t && !ev) throw new Error(`第 ${n + 1} 行不是待办也不是日程`)
  const r = removeBlock(text, n)
  const lines = r.removed.map(plain)
  const prev = n > 0 ? lineAt(text, n - 1)! : null
  const entry: TrashEntry = {
    op: 'del',
    key: hashId([meta.at, meta.path, n, ...lines].join('\n')) + hashId(meta.device + meta.at),
    at: meta.at,
    by: meta.by,
    ...(meta.who ? { who: meta.who } : {}),
    device: meta.device,
    path: meta.path,
    line: n,
    prev,
    lines,
    title: (t ?? ev)!.title,
    id: (t ?? ev)!.id,
    kind: t ? 'task' : 'event',
  }
  return { text: r.text, entry }
}

export const trashLine = (r: TrashRecord): string => JSON.stringify(r)

/** 读一份 jsonl：认不出的行跳过（半截写坏的、以后的新格式） */
export function parseTrash(text: string): TrashRecord[] {
  const out: TrashRecord[] = []
  for (const l of text.split('\n')) {
    if (!l.trim()) continue
    let o: unknown
    try {
      o = JSON.parse(l)
    } catch {
      continue
    }
    const r = o as Partial<Omit<TrashEntry, 'op'>> & { op?: string }
    if (r.op === 'restore' && typeof r.key === 'string' && typeof r.at === 'string') out.push({ op: 'restore', key: r.key, at: r.at, device: String(r.device ?? '') })
    else if (r.op === 'del' && typeof r.key === 'string' && typeof r.at === 'string' && typeof r.path === 'string' && Array.isArray(r.lines) && r.lines.every((x) => typeof x === 'string') && r.lines.length)
      out.push({
        op: 'del',
        key: r.key,
        at: r.at,
        by: (r.by ?? 'app') as TrashBy,
        ...(typeof r.who === 'string' ? { who: r.who } : {}),
        device: String(r.device ?? ''),
        path: r.path,
        line: typeof r.line === 'number' ? r.line : 0,
        prev: typeof r.prev === 'string' ? r.prev : null,
        lines: r.lines,
        title: typeof r.title === 'string' ? r.title : '',
        id: typeof r.id === 'string' ? r.id : null,
        kind: r.kind === 'event' ? 'event' : 'task',
      })
  }
  return out
}

/** at 的那一天（「YYYY-MM-DD」）到 today 过了几天 */
const ageDays = (at: string, today: string) => (Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10)) - Date.UTC(+at.slice(0, 4), +at.slice(5, 7) - 1, +at.slice(8, 10))) / 86_400_000

/** 到哪天为止能放回（删的那天加 30 天） */
export function restoreUntil(e: TrashEntry): string {
  const d = new Date(Date.UTC(+e.at.slice(0, 4), +e.at.slice(5, 7) - 1, +e.at.slice(8, 10)) + TRASH_DAYS * 86_400_000)
  return d.toISOString().slice(0, 10)
}

/** 几台设备的合在一起：还没放回、没过 30 天的，最近删的在前 */
export function activeTrash(records: readonly TrashRecord[], today: string): TrashEntry[] {
  const restored = new Set(records.filter((r) => r.op === 'restore').map((r) => r.key))
  const seen = new Set<string>()
  const out: TrashEntry[] = []
  for (const r of records) {
    if (r.op !== 'del' || restored.has(r.key) || seen.has(r.key) || ageDays(r.at, today) > TRASH_DAYS) continue
    seen.add(r.key)
    out.push(r)
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}

/** 本机那份要留的（过了 30 天的删掉的、指着它们的放回去的都不留）：返回新文件内容，一样时返回 null */
export function pruneTrash(text: string, today: string): string | null {
  const recs = parseTrash(text)
  const keep = new Set(recs.filter((r) => r.op === 'del' && ageDays(r.at, today) <= TRASH_DAYS).map((r) => r.key))
  const out = recs.filter((r) => (r.op === 'del' ? keep.has(r.key) : keep.has(r.key) || ageDays(r.at, today) <= TRASH_DAYS))
  if (out.length === recs.length) return null
  return out.map((r) => trashLine(r) + '\n').join('')
}

export type RestoreWhere = 'after-prev' | 'top' | 'end' | 'new-file' | 'already'

/**
 * 放回原处（纯函数）：text 是那篇现在的样子（没了是 null）。
 * 1. 那一条（按 🆔，没有 🆔 按整行原文）已经在了：不动（already）。
 * 2. 原来在第一行：放回第一行（top）。
 * 3. 找原来上面那一行（离原来行号最近的那一处），紧挨着放在它下面（after-prev）。
 * 4. 找不到上一行（那一行也改了、删了）：加在这篇最后一条待办后面（end）。
 * 5. 那篇没了：新建，只有这几行（new-file）。
 */
export function restoreEntry(text: string | null, e: TrashEntry): { text: string; line: number; where: RestoreWhere } {
  if (text === null) return { text: e.lines.join('\n') + '\n', line: 0, where: 'new-file' }
  const ls = splitLines(text).map(plain)
  const head = e.lines[0]!
  const same = (l: string) => {
    if (e.id) return (parseTaskLine(l)?.id ?? parseEventLine(l)?.id) === e.id
    return l === head
  }
  const had = ls.findIndex(same)
  if (had >= 0) return { text, line: had, where: 'already' }
  if (e.prev === null) return { text: insertLines(text, -1, e.lines), line: 0, where: 'top' }
  // 上一行出现好几次（空行、同样的字）：取离原来行号最近的那一处
  let best = -1
  for (let i = 0; i < ls.length; i++) if (ls[i] === e.prev && (best < 0 || Math.abs(i - (e.line - 1)) < Math.abs(best - (e.line - 1)))) best = i
  if (best >= 0) return { text: insertLines(text, best, e.lines), line: best + 1, where: 'after-prev' }
  const a = appendLines(text, e.lines)
  return { text: a.text, line: a.line, where: 'end' }
}
