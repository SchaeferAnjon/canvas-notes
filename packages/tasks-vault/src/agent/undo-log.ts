/**
 * Agent 的撤销记录（规格第 9 节）：本机 `<画布今日设置目录>/agent-undo/<年-月>.jsonl`，不进库。
 * 一行一次改动：编号 YYYY-MM-DD-NNN、哪家、时间、动作、每篇的前后文字；撤销过的另记一行 { undone }。保留 30 天，过了算 UNDO_GONE。
 * 画布今日开着时由它写；没开着时命令自己写同一份（原子写、带 expect，两边同时写会重读重来）。
 */
import { ChangedOutsideError, readStamped, atomicWrite } from '@cn/atomic'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Change } from '../vault'

export const UNDO_KEEP_DAYS = 30

export interface UndoItem {
  id: string
  title: string
  date?: string | null
  time?: string | null
  note: string
}

export interface UndoEntry {
  id: string
  /** 哪家（claude-code、codex、cli、other…） */
  client: string
  /** 显示的名字（Claude Code） */
  who: string
  at: number
  /** 工具名：add、update、done、delete… */
  action: string
  /** 「加了「交作业」」 */
  summary: string
  changes: Change[]
  items: UndoItem[]
}

type Line = ({ kind: 'change' } & UndoEntry) | { kind: 'undone'; id: string; at: number }

const pad = (n: number) => String(n).padStart(2, '0')
const dayOf = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export class UndoLog {
  readonly dir: string
  constructor(settingsDir: string) {
    this.dir = join(settingsDir, 'agent-undo')
  }

  private file(t: number) {
    return join(this.dir, `${dayOf(t).slice(0, 7)}.jsonl`)
  }

  private static parse(text: string): Line[] {
    const out: Line[] = []
    for (const l of text.split('\n')) {
      if (!l.trim()) continue
      try {
        out.push(JSON.parse(l) as Line)
      } catch {
        // 写到一半断电的那一行
      }
    }
    return out
  }

  /** 最近两个月的（够 30 天） */
  private async lines(): Promise<Line[]> {
    let names: string[]
    try {
      names = (await readdir(this.dir)).filter((n) => /^\d{4}-\d{2}\.jsonl$/.test(n)).sort()
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw e
    }
    const out: Line[] = []
    for (const n of names.slice(-2)) {
      const r = await readStamped(join(this.dir, n))
      if (r) out.push(...UndoLog.parse(r.bytes.toString('utf8')))
    }
    return out
  }

  /** 接一行到这个月那份；外面同时在写就重读重来。编号由 make 照现在那份算 */
  private async append(at: number, make: (existing: Line[]) => Line): Promise<Line> {
    const f = this.file(at)
    for (let tries = 0; ; tries++) {
      const cur = await readStamped(f)
      const text = cur ? cur.bytes.toString('utf8') : ''
      const line = make(UndoLog.parse(text))
      try {
        await atomicWrite(f, text + JSON.stringify(line) + '\n', { expect: cur ? cur.stamp : null, mkdir: true, mode: 0o600 })
        return line
      } catch (e) {
        if (!(e instanceof ChangedOutsideError) || tries >= 5) throw e
      }
    }
  }

  /** 记一次改动，返回撤销编号 */
  async record(e: Omit<UndoEntry, 'id'>): Promise<string> {
    const day = dayOf(e.at)
    const line = await this.append(e.at, (existing) => {
      const n = existing.filter((x) => x.kind === 'change' && x.id.startsWith(day + '-')).length + 1
      return { kind: 'change', id: `${day}-${String(n).padStart(3, '0')}`, ...e }
    })
    return line.id
  }

  async markUndone(id: string, at: number): Promise<void> {
    await this.append(at, () => ({ kind: 'undone', id, at }))
  }

  /** 还能撤的（没撤过、30 天内），新的在前；client 给了只看这几家的 */
  async list(o: { now: number; clients?: readonly string[] }): Promise<UndoEntry[]> {
    const all = await this.lines()
    const undone = new Set(all.filter((x) => x.kind === 'undone').map((x) => x.id))
    const since = o.now - UNDO_KEEP_DAYS * 86_400_000
    return all
      .filter((x): x is { kind: 'change' } & UndoEntry => x.kind === 'change' && !undone.has(x.id) && x.at >= since && (!o.clients || o.clients.includes(x.client)))
      .map(({ kind: _k, ...e }) => e)
      .sort((a, b) => b.at - a.at || b.id.localeCompare(a.id))
  }

  /** 这一条（撤过、过期、没有都是 null） */
  async get(id: string, now: number): Promise<UndoEntry | null> {
    return (await this.list({ now })).find((e) => e.id === id) ?? null
  }
}
