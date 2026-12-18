/**
 * 库和索引：和画布笔记同一个库（一个文件夹，里面是 md），扫出所有「- [ ]」建一份索引（只在内存里，每次打开从库里重建）。
 * 外面改了（画布笔记里改、Git 拉下来）：监听整个库，那一篇停手 120ms 后重读，几百毫秒内界面就是新的。
 * 改文件一律走 change()：每篇排队、改之前重读一遍盘上的、原子写（@cn/atomic：临时文件、fsync、改名）；换上去前最后一刻再看一眼，
 * 读完以后外面又改过就重读、重做这次改动，不盖掉外面的；写完马上更新索引，记一份撤销。
 * 不是合法 UTF-8 的、有单独 \r 的文件只读，不改（改了会把文件写坏）。
 */
import { type FSWatcher, watch } from 'node:fs'
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { atomicWrite, ChangedOutsideError, type FileStamp, LockTimeoutError, readStamped } from '@cn/atomic'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { isMcRecord, merge3, prop } from '@cn/format'
import { isInternalPath } from '@cn/git'
import { bodyMask, comparePath, type EventLine, type FileTask, type Habit, isHabitPath, isLowest, keyOf, parseEventLine, parseHabit, type RingBy, sameTasks, scanTasks } from '@cn/tasks'
import { feedsSrcOf } from './feeds-link'
import { mcSrcOf } from './mc-link'
import type { HabitView, NoteView, Snapshot, TaskView } from './types'

const SKIP_DIRS = new Set(['.git', 'node_modules', '.trash', '.obsidian'])

interface FileEntry {
  path: string
  mtimeMs: number
  text: string
  readOnly: boolean
  tasks: FileTask[]
  /** 习惯/ 下面的一篇（每个习惯一篇，@cn/tasks habit.ts）才有 */
  habit: Habit | null
}

export interface Change {
  path: string
  /** null：文件原来没有 / 改完没有了 */
  before: string | null
  after: string | null
}

/** 字节 → 文字：BOM 和 \r\n 原样留在字里（写回去一个字节不差）；不是 UTF-8、有单独 \r 的只读 */
export function decode(bytes: Uint8Array): { text: string; readOnly: boolean } {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    const cr = (text.match(/\r/g) ?? []).length
    const crlf = (text.match(/\r\n/g) ?? []).length
    return { text, readOnly: cr !== crlf }
  } catch {
    return { text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), readOnly: true }
  }
}

export class TaskVault {
  /** 联动开关 mc-todo 开着没有（画布今日 index.ts 接到家族的开关上） */
  static mcTodosOn: () => boolean = () => true

  readonly root: string
  readonly name: string
  private files = new Map<string, FileEntry>()
  private version = 0
  private watcher: FSWatcher | null = null
  private timers = new Map<string, NodeJS.Timeout>()
  private queues = new Map<string, Promise<unknown>>()
  private undos = new Map<string, { changes: Change[]; message: string }>()
  private undoSeq = 0
  /** 索引变了（界面要刷新） */
  onChange: () => void = () => {}
  /** 提醒记录变了（别的设备的、Git 拉下来的） */
  onLogs: () => void = () => {}
  /** 专注记录变了（别的设备的、Git 拉下来的、自己刚记的） */
  onFocusLogs: () => void = () => {}
  /** 软件自己改了文件（交给提交的） */
  onWrote: (paths: string[], message: string) => void = () => {}
  /** 谁来响：镜像进系统提醒事项了的（画布今日 main/mirror.ts 记着）由提醒事项响，本机不排通知 */
  ringByOf: (id: string | null) => RingBy = () => 'app'

  constructor(root: string) {
    this.root = resolve(root)
    this.name = basename(this.root)
  }

  /** 相对路径 → 绝对路径；不许跑出库外 */
  abs(rel: string): string {
    if (typeof rel !== 'string' || rel === '' || rel.includes('\0')) throw new Error(`路径不对：${rel}`)
    const p = resolve(this.root, rel)
    if (p !== this.root && !p.startsWith(this.root + sep)) throw new Error(`路径在库外：${rel}`)
    return p
  }

  rel(abs: string): string {
    return relative(this.root, abs).split(sep).join('/')
  }

  async scan(): Promise<void> {
    const paths: string[] = []
    const walk = async (dir: string) => {
      const subs: Promise<void>[] = []
      for (const ent of await readdir(dir, { withFileTypes: true })) {
        if (ent.isDirectory()) {
          if (!ent.name.startsWith('.') && !SKIP_DIRS.has(ent.name)) subs.push(walk(join(dir, ent.name)))
        } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) {
          // 软件自己的配置不算笔记（和画布笔记同一个判断 @cn/git isInternalPath；隐藏文件夹上面已经跳过）
          const rel = this.rel(join(dir, ent.name))
          if (!isInternalPath(rel)) paths.push(rel)
        }
      }
      await Promise.all(subs)
    }
    await walk(this.root)
    const seen = new Set(paths)
    for (const p of [...this.files.keys()]) if (!seen.has(p)) this.files.delete(p)
    // 一次最多开 64 个文件
    for (let i = 0; i < paths.length; i += 64) await Promise.all(paths.slice(i, i + 64).map((p) => this.load(p)))
    this.version++
  }

  /** 不读盘，直接拿现成的全文建索引（画布笔记的 list_tasks：它手上已经有整个库的字） */
  loadTexts(files: Iterable<{ path: string; text: string; mtimeMs?: number }>): void {
    this.files.clear()
    for (const f of files) {
      if (!f.path.toLowerCase().endsWith('.md') || isInternalPath(f.path)) continue
      this.files.set(f.path, { path: f.path, mtimeMs: f.mtimeMs ?? 0, text: f.text, readOnly: false, tasks: f.text.includes('[') ? scanTasks(f.text) : [], habit: isHabitPath(f.path) ? parseHabit(f.path, f.text) : null })
    }
    this.version++
  }

  /** 读一篇进索引；返回有没有变 */
  private async load(path: string): Promise<boolean> {
    let st
    let bytes
    try {
      st = await stat(this.abs(path))
      bytes = await readFile(this.abs(path))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      return this.files.delete(path)
    }
    const { text, readOnly } = decode(bytes)
    const old = this.files.get(path)
    if (old && old.text === text && old.readOnly === readOnly) {
      old.mtimeMs = st.mtimeMs
      return false
    }
    this.files.set(path, { path, mtimeMs: st.mtimeMs, text, readOnly, tasks: scanTasks(text), habit: isHabitPath(path) ? parseHabit(path, text) : null })
    return true
  }

  snapshot(): Snapshot {
    const tasks: TaskView[] = []
    const notes: NoteView[] = []
    const habits: HabitView[] = []
    for (const f of [...this.files.values()].sort((a, b) => comparePath(a.path, b.path))) {
      if (f.habit) habits.push({ ...f.habit, readOnly: f.readOnly })
      if (!f.tasks.length) continue
      const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''
      notes.push({ path: f.path, title: f.path.replace(/^.*\//, '').replace(/\.md$/i, ''), folder: dir.split('/').filter(Boolean).join(' › '), mtimeMs: f.mtimeMs })
      const key = (line: number) => `${f.path}#${line}`
      // MeetCaption 的上课记录：属性里有 meetcaption 那一行（shared/mc.ts）
      const mc = f.text.includes('meetcaption:') && isMcRecord(f.text) ? { course: prop(f.text, '课程') ?? null, date: prop(f.text, '日期') ?? null } : null
      // 设置 › 软件家族「MeetCaption说到的待办进清单」（mc-todo）关着：上课记录里的待办不进清单
      if (mc && !TaskVault.mcTodosOn()) continue
      for (const t of f.tasks) {
        tasks.push({
          key: key(t.line),
          id: t.task.id,
          rkey: t.task.id ?? keyOf(f.path, t.task.title, t.task.date),
          path: f.path,
          line: t.line,
          raw: t.raw,
          title: t.task.title,
          done: t.task.done,
          cancelled: t.task.cancelled,
          doing: t.task.doing,
          dupOf: null,
          dups: [],
          date: t.task.date,
          time: t.task.time,
          remind: t.task.remind,
          repeat: t.task.repeat,
          prio: t.task.prio,
          ...(isLowest(t.task) ? { lowest: true } : {}),
          doneDate: t.task.doneDate,
          minutes: t.task.minutes,
          parent: t.parent === null ? null : key(t.parent),
          subs: t.children.map(key),
          depth: t.depth,
          heading: t.heading?.text ?? null,
          headingLevel: t.heading?.level ?? 0,
          headingLine: t.heading?.line ?? null,
          // 谁来响：镜像进系统提醒事项的标成 reminders，我们自己就不排通知
          ringBy: this.ringByOf(t.task.id),
          mc: mc && mcSrcOf(t.raw, t.task.title, mc),
          feeds: feedsSrcOf(t.task.title),
        })
      }
    }
    habits.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
    // 抄了好几遍的同一条：只显示一份（文件不动）
    const blocks = new Map<string, string | null>()
    for (const f of this.files.values()) for (const t of f.tasks) blocks.set(`${f.path}#${t.line}`, t.task.block)
    const groups = sameTasks(tasks.map((t) => ({ key: t.key, path: t.path, line: t.line, title: t.title, date: t.date, block: blocks.get(t.key) ?? null, done: t.done, cancelled: t.cancelled })))
    for (const t of tasks) {
      const g = groups.get(t.key)
      if (!g) continue
      if (g.rep === t.key) t.dups = g.all.filter((k) => k !== t.key)
      else t.dupOf = g.rep
    }
    return { version: this.version, tasks, notes, habits }
  }

  /** 库里的日程行（- 📅 …，@cn/tasks event.ts）：日历里画、和系统日历「画布今日」同步。只读 Git 认的笔记，不读 .canvas-tasks 这种 */
  events(): { path: string; line: number; raw: string; ev: EventLine; mtimeMs: number; readOnly: boolean }[] {
    const out: { path: string; line: number; raw: string; ev: EventLine; mtimeMs: number; readOnly: boolean }[] = []
    for (const f of [...this.files.values()].sort((a, b) => comparePath(a.path, b.path))) {
      if (!f.text.includes('📅')) continue
      const lines = f.text.split('\n')
      // 属性区、代码块里的不算（和扫待办同一套 bodyMask）
      const ok = bodyMask(lines)
      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i]!.replace(/\r$/, '')
        if (!ok[i] || !raw.includes('📅')) continue
        const ev = parseEventLine(raw)
        if (ev) out.push({ path: f.path, line: i, raw, ev, mtimeMs: f.mtimeMs, readOnly: f.readOnly })
      }
    }
    return out
  }

  /** 盘上这一篇现在的字（不在返回 null）；stamp 是读时的样子，写之前拿它比外面改没改过 */
  async current(path: string): Promise<{ text: string; readOnly: boolean; stamp: FileStamp } | null> {
    const r = await readStamped(this.abs(path))
    return r ? { ...decode(r.bytes), stamp: r.stamp } : null
  }

  /** 库里所有 md 的路径（排一天找日记放在哪） */
  paths(): string[] {
    return [...this.files.keys()]
  }

  isReadOnly(path: string): boolean {
    return this.files.get(path)?.readOnly ?? false
  }

  /** 这一篇最后改的时候（毫秒）：和提醒事项两边都改了时比先后 */
  mtime(path: string): number {
    return this.files.get(path)?.mtimeMs ?? 0
  }

  /**
   * 改几篇：paths 排队（每篇一个队），f 拿到这几篇盘上现在的字，交回改完的（不改的那篇交回原样；null 是删掉 / 本来没有）。
   * 写完马上更新索引、记撤销、交给提交；返回撤销的编号（什么都没改是 null）和改了哪几篇、前后的字（Agent 的撤销记录要）
   */
  async change<R>(paths: string[], message: string, f: (now: Map<string, string | null>) => { out: Map<string, string | null>; result: R } | null): Promise<{ undo: string | null; result: R; changes: Change[] } | null> {
    const run = async (tries = 0): Promise<{ undo: string | null; result: R; changes: Change[] } | null> => {
      const now = new Map<string, string | null>()
      const stamps = new Map<string, FileStamp | null>()
      for (const p of paths) {
        const c = await this.current(p)
        if (c?.readOnly) throw new ReadOnlyError(p)
        now.set(p, c ? c.text : null)
        stamps.set(p, c ? c.stamp : null)
      }
      const r = f(now)
      if (!r) return null
      const changes: Change[] = []
      for (const p of paths) {
        const before = now.get(p) ?? null
        const after = r.out.has(p) ? r.out.get(p)! : before
        if (after !== before) changes.push({ path: p, before, after })
      }
      for (const [i, c] of changes.entries()) {
        try {
          await this.writeRaw(c.path, c.after, stamps.get(c.path) ?? null)
        } catch (e) {
          // 读完以后外面（画布笔记、同步盘、Git）又改了这一篇：一篇都还没写时重读、照新的字重做一遍；
          // 写了几篇以后才撞上的不重做（前面几篇已经改了，重做会改两遍），报错
          // 隔一小会儿（随机、越往后越长）再重做：两个程序同时连着写时不再步调一致地一起撞（task-d0gjb）
          if ((e instanceof ChangedOutsideError || e instanceof LockTimeoutError) && i === 0 && tries < 5) {
            await new Promise((r) => setTimeout(r, Math.random() * 10 * (tries + 1)))
            return run(tries + 1)
          }
          throw e
        }
      }
      if (!changes.length) return { undo: null, result: r.result, changes }
      const id = `u${++this.undoSeq}`
      this.undos.set(id, { changes, message })
      if (this.undos.size > 100) this.undos.delete(this.undos.keys().next().value!)
      this.onWrote(
        changes.map((c) => c.path),
        message,
      )
      return { undo: id, result: r.result, changes }
    }
    // 几篇一起改时排在每一篇的队尾（按名字排好，不会互相等死）
    const keys = [...new Set(paths)].sort()
    const prev = Promise.all(keys.map((k) => this.queues.get(k) ?? Promise.resolve()))
    const next = prev.then(() => run(), () => run())
    for (const k of keys) this.queues.set(k, next)
    next.then(
      () => keys.forEach((k) => this.queues.get(k) === next && this.queues.delete(k)),
      () => keys.forEach((k) => this.queues.get(k) === next && this.queues.delete(k)),
    )
    return next
  }

  /** 写一篇（null 是删掉）：原子写，expect 是读时的样子（对不上抛 ChangedOutsideError，什么都不写）；写完更新索引 */
  private async writeRaw(path: string, text: string | null, expect: FileStamp | null) {
    const p = this.abs(path)
    if (text === null) {
      await rm(p, { force: true })
      this.files.delete(path)
    } else {
      await mkdir(dirname(p), { recursive: true })
      await atomicWrite(p, text, { expect })
      if (path.toLowerCase().endsWith('.md')) {
        const st = await stat(p)
        this.files.set(path, { path, mtimeMs: st.mtimeMs, text, readOnly: false, tasks: scanTasks(text), habit: isHabitPath(path) ? parseHabit(path, text) : null })
      }
    }
    this.version++
    this.onChange()
  }

  /** 撤销一次改动：盘上还是改完的样子就换回去；后来又改过的照三方合并退回这一处，合不了不撤 */
  async undo(id: string): Promise<'ok' | 'changed' | 'gone'> {
    const u = this.undos.get(id)
    if (!u) return 'gone'
    const r = await this.revert(u.changes, `撤销：${u.message}`)
    if (r !== 'ok') return r
    this.undos.delete(id)
    return 'ok'
  }

  /**
   * 退回一次改动（这里的撤销、Agent 的撤销记录 agent/undo-log.ts 都走它）：盘上还是改完的样子就换回去；
   * 后来又改过的照三方合并退回这一处；合不了、文件没了是 changed，什么都不写。是一次新的改动（新的提交），不改历史
   */
  async revert(changes: readonly Change[], message: string): Promise<'ok' | 'changed'> {
    const paths = changes.map((c) => c.path)
    const r = await this.change(paths, message, (now) => {
      const out = new Map<string, string | null>()
      for (const c of changes) {
        const cur = now.get(c.path) ?? null
        if (cur === c.after) out.set(c.path, c.before)
        else if (cur === null || c.after === null || c.before === null) return null
        else {
          const m = merge3(c.after, cur, c.before)
          if (m.conflict) return null
          out.set(c.path, m.text)
        }
      }
      return { out, result: true }
    })
    return r ? 'ok' : 'changed'
  }

  /** 索引里每篇的字（Agent 找日程行、按编号找行用；只读，不要改） */
  texts(): { path: string; text: string; readOnly: boolean }[] {
    return [...this.files.values()].map((f) => ({ path: f.path, text: f.text, readOnly: f.readOnly }))
  }

  watch(): void {
    this.watcher = watch(this.root, { recursive: true }, (_ev, filename) => {
      if (!filename) return
      const rel = filename.split(sep).join('/')
      const parts = rel.split('/')
      // 提醒记录（别的设备写的、Git 拉下来的）：重新排提醒
      if (rel.startsWith('.canvas-tasks/专注/') && rel.endsWith('.csv')) {
        clearTimeout(this.timers.get(rel))
        this.timers.set(
          rel,
          setTimeout(() => (this.timers.delete(rel), this.onFocusLogs()), 200),
        )
        return
      }
      if (rel.startsWith('.canvas-tasks/') && rel.endsWith('.jsonl')) {
        clearTimeout(this.timers.get(rel))
        this.timers.set(
          rel,
          setTimeout(() => (this.timers.delete(rel), this.onLogs()), 200),
        )
        return
      }
      if (parts.some((x) => x.startsWith('.') || SKIP_DIRS.has(x)) || !rel.toLowerCase().endsWith('.md') || isInternalPath(rel)) return
      clearTimeout(this.timers.get(rel))
      this.timers.set(
        rel,
        setTimeout(() => {
          this.timers.delete(rel)
          void this.reload(rel)
        }, 120),
      )
    })
  }

  private async reload(rel: string) {
    // 正在写这一篇（排着队）：写完再读，读到的是写完的
    await this.queues.get(rel)?.catch(() => {})
    if (await this.load(rel).catch(() => false)) {
      this.version++
      this.onChange()
    }
  }

  close(): void {
    this.watcher?.close()
    this.watcher = null
    for (const t of this.timers.values()) clearTimeout(t)
  }
}

export class ReadOnlyError extends Error {
  constructor(readonly path: string) {
    super(`《${path}》不是 UTF-8 或换行不规整，只读不改`)
  }
}
