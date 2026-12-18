/**
 * 「最近删除」读写库里的 .canvas-tasks/最近删除/<设备名>.jsonl（规矩在 @cn/tasks trash.ts，这里只管文件）。
 * 删和记一笔是同一次改动（TaskVault.change 一起改那篇和本机那份 jsonl）：一次提交、一个撤销，撤销时那一行回来、那一笔也拿掉。
 * 放回去也是一次改动：那篇放回原处，本机那份记一笔「放回」。几台设备的文件读的时候合在一起（别的设备删的也能在这里放回）。
 * 接口线的 delete（Agent 删除）、提醒事项和日历同步里「那边删了」都走这里。
 */
import { readdir, readFile } from 'node:fs/promises'
import { activeTrash, type ISODate, parseEventLine, parseTaskLine, parseTrash, pruneTrash, restoreEntry, type RestoreWhere, TRASH_DIR, trashBlock, type TrashBy, type TrashEntry, trashLine, trashPath, type TrashRecord } from '@cn/tasks'
import { locate } from './edits'
import type { Change, TaskVault } from './vault'

/** 本地钟点「2026-12-18T10:00:00」 */
export function localStamp(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

const withLine = (text: string | null, r: TrashRecord) => (text ?? '') + (text && !text.endsWith('\n') ? '\n' : '') + trashLine(r) + '\n'

export interface TrashItem {
  path: string
  line: number
  /** 界面、Agent 看到的那一行原文（盘上变了就按原文找） */
  raw: string
}

/**
 * 删掉几条（连子任务），记进本机的「最近删除」。同一篇的从下往上删；找不到的那几条不删，放进 missing。
 * message 是提交说明。返回撤销编号和记下的几笔
 */
export async function trashItems(
  v: TaskVault,
  items: TrashItem[],
  meta: { device: string; by: TrashBy; who?: string; now: number },
  message: string,
): Promise<{ undo: string | null; entries: TrashEntry[]; missing: TrashItem[]; changes: Change[] }> {
  const mine = trashPath(meta.device)
  const paths = [...new Set(items.map((i) => i.path))]
  const r = await v.change([...paths, mine], message, (now) => {
    const out = new Map<string, string | null>()
    const entries: TrashEntry[] = []
    const missing: TrashItem[] = []
    const at = localStamp(meta.now)
    for (const p of paths) {
      let text = now.get(p) ?? null
      if (text === null) {
        missing.push(...items.filter((i) => i.path === p))
        continue
      }
      const found: { n: number; item: TrashItem }[] = []
      for (const item of items.filter((i) => i.path === p)) {
        const n = locate(text, item.line, item.raw) ?? locateEvent(text, item.raw)
        if (n === null || found.some((f) => f.n === n)) missing.push(item)
        else found.push({ n, item })
      }
      for (const f of found.sort((a, b) => b.n - a.n)) {
        const t = trashBlock(text, f.n, { path: p, at, by: meta.by, device: meta.device, ...(meta.who ? { who: meta.who } : {}) })
        text = t.text
        entries.push(t.entry)
      }
      out.set(p, text)
    }
    if (!entries.length) return null
    let log = now.get(mine) ?? null
    for (const e of entries) log = withLine(log, e)
    out.set(mine, log)
    return { out, result: { entries, missing } }
  })
  return r ? { undo: r.undo, ...r.result, changes: r.changes } : { undo: null, entries: [], missing: items, changes: [] }
}

/** 日程行没有方框，locate 按 🆔 找不到它：再按日程的 🆔 找一次 */
function locateEvent(text: string, raw: string): number | null {
  const id = parseEventLine(raw)?.id
  if (!id) return null
  const ls = text.split('\n')
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i]!.replace(/\r$/, '')
    if (parseEventLine(l)?.id === id || parseTaskLine(l)?.id === id) return i
  }
  return null
}

/** 几台设备的都读出来 */
export async function readTrash(v: TaskVault): Promise<TrashRecord[]> {
  let names: string[] = []
  try {
    names = (await readdir(v.abs(TRASH_DIR))).filter((n) => n.endsWith('.jsonl'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  const all: TrashRecord[] = []
  for (const n of names.sort()) all.push(...parseTrash(await readFile(v.abs(`${TRASH_DIR}/${n}`), 'utf8')))
  return all
}

/** 「最近删除」里现在有的（没放回、没过 30 天），最近删的在前 */
export const listTrash = async (v: TaskVault, today: ISODate): Promise<TrashEntry[]> => activeTrash(await readTrash(v), today)

/** 放回原处：那篇放回去、本机那份记一笔「放回」，一次改动。找不到这一笔是 null */
export async function restoreTrash(v: TaskVault, key: string, meta: { device: string; now: number; today: ISODate }, message: (e: TrashEntry) => string): Promise<{ undo: string | null; entry: TrashEntry; where: RestoreWhere; line: number } | null> {
  const e = (await listTrash(v, meta.today)).find((x) => x.key === key)
  if (!e) return null
  const mine = trashPath(meta.device)
  const r = await v.change([e.path, mine], message(e), (now) => {
    const back = restoreEntry(now.get(e.path) ?? null, e)
    const out = new Map<string, string | null>([[mine, withLine(now.get(mine) ?? null, { op: 'restore', key, at: localStamp(meta.now), device: meta.device })]])
    if (back.where !== 'already') out.set(e.path, back.text)
    return { out, result: { where: back.where, line: back.line } }
  })
  return r ? { undo: r.undo, entry: e, ...r.result } : null
}

/** 本机那份里过了 30 天的拿掉（打开库时做一次） */
export async function pruneMine(v: TaskVault, device: string, today: ISODate): Promise<void> {
  const mine = trashPath(device)
  await v.change([mine], '画布今日：整理最近删除', (now) => {
    const text = now.get(mine) ?? null
    const next = text === null ? null : pruneTrash(text, today)
    return next === null ? null : { out: new Map([[mine, next]]), result: true }
  })
}
