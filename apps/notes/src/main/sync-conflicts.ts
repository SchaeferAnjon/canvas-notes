/**
 * 同步冲突的电脑端（task-urq7b，规则 ~/.dispatch/run/cn-dispatcher/queue/urq7b-sync-spec.md）：
 * - 列出没解决的冲突（库里 .canvas-notes/冲突/<编号>.json，@cn/format sync-conflict.ts），用户自己删了副本的记录顺手删掉
 *   （只在没在同步、记录已经提交过时删：同步正在写工作区时记录先写出来、副本后写出来，不能当成删了）；
 * - 解决页要的两版字（原处现在的、副本现在的）和它们的指纹（stamp）；
 * - 点「完成合并」：先核对指纹（打开解决页之后两版又改过：不写，界面重读），原处写成选的样子，副本进废纸篓，记录删掉，
 *   一次提交「解决冲突：名字」，然后马上同步一次；
 * - 打开库时把以前同步出的状态文件副本（「读到哪（iPhone 上的一版）.json」）合回主文件，副本挪进回收处（第十一节）。
 * 不依赖界面；废纸篓由调用的给（测试换成临时文件夹）。
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { atomicAppend, atomicWrite, RECYCLE_DIR } from '@cn/atomic'
import { CONFLICT_DIR, type ConflictRecord, conflictRecordPath, decodeNote, encodeNote, mergeInk, mergeStateCopy, noteOfInk, parseConflict, stateCopyMain } from '@cn/format'
import { APP_DIRS } from '@cn/format/app-files'
import * as git from '@cn/git'
import type { ConflictDetail, ConflictItem, ConflictResolve } from '../shared/api'

/** 这台设备在冲突记录、副本名里叫什么（规则第三节：Mac 上一律 Mac） */
export const DEVICE = 'Mac'

/** 这台 Mac 的编号（记录 copyFrom.deviceId）：主进程开头从 userData 读进来（没有就随机起一个存下），测试直接给 */
let thisDeviceId: string | null = null
export function setThisDevice(id: string | null) {
  thisDeviceId = id
}

/**
 * 这台是哪一边（规则第四节「这台」，审查第 8 条）：copy 副本那边（发现冲突的那台）、kept 原处那边、null 两边都不是这台。
 * 记录带 deviceId 的按编号认（两台都叫 Mac 时也分得清）；以前的记录、iPad 写的没有编号，按设备名认
 */
export function mineSide(r: Pick<ConflictRecord, 'copyFrom' | 'keptFrom'>, id = thisDeviceId): 'copy' | 'kept' | null {
  if (r.copyFrom.deviceId && id) return r.copyFrom.deviceId === id ? 'copy' : r.keptFrom.device === DEVICE ? 'kept' : null
  if (r.copyFrom.device === DEVICE) return 'copy'
  if (r.keptFrom.device === DEVICE) return 'kept'
  return null
}

/** 原处和副本现在的指纹（md、file；笔迹不看，见 resolveConflict）：解决页打开时记下，点「完成合并」时再算一遍对一下 */
export function conflictStamp(root: string, r: Pick<ConflictRecord, 'kind' | 'path' | 'copy'>): string {
  if (r.kind === 'ink') return ''
  const h = createHash('sha1')
  for (const p of [r.path, r.copy]) {
    const abs = join(root, p)
    h.update(existsSync(abs) ? readFileSync(abs) : Buffer.from('\0none'))
    h.update('\0')
  }
  return h.digest('hex')
}

const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const nameOf = (p: string) => baseName(p).replace(/\.md$/i, '')

/**
 * 没解决的冲突（按发现的先后）。副本不在了的不列；其中用户自己删了副本的（规则第四节：算解决了）记录删掉（下一次提交带走），
 * 只在这两样都成立时删：库没在同步、没停在半路上（同步写工作区时 git 按路径的字节顺序写，以点开头的记录几乎总比副本先写出来，
 * 中间几秒界面来刷新时副本还没写出来：审查第 6 条），而且记录已经提交过（这次同步刚带来的还没进 HEAD）
 */
export async function listConflicts(root: string): Promise<ConflictItem[]> {
  const dir = join(root, CONFLICT_DIR)
  if (!existsSync(dir)) return []
  const out: (ConflictItem & { found: string })[] = []
  let busy: boolean | null = null
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue
    const id = f.slice(0, -5)
    const r = parseConflict(readFileSync(join(dir, f), 'utf8'))
    if (!r) continue
    if (!existsSync(join(root, r.copy))) {
      busy ??= git.busyNowSync(root) !== null
      if (!busy && (await committed(root, conflictRecordPath(id)))) await rm(join(dir, f), { force: true })
      continue
    }
    const note = r.kind === 'md' ? r.path : r.kind === 'ink' ? noteOfInk(r.path) : null
    out.push({ id, kind: r.kind, path: r.path, copy: r.copy, note, name: note ? nameOf(note) : baseName(r.path), copyFrom: r.copyFrom, keptFrom: r.keptFrom, mine: mineSide(r), found: r.found })
  }
  return out.sort((a, b) => a.found.localeCompare(b.found)).map(({ found: _f, ...x }) => x)
}

function record(root: string, id: string): ConflictRecord {
  if (!/^[0-9a-z]{1,16}$/.test(id)) throw new Error(`冲突编号不对：${id}`)
  const r = parseConflict(readFileSync(join(root, CONFLICT_DIR, `${id}.json`), 'utf8'))
  if (!r) throw new Error('这条冲突记录读不懂')
  return r
}

/** 这个文件在 HEAD 里有没有（提交过没有） */
const committed = (root: string, rel: string) => git.git(root, ['cat-file', '-e', `HEAD:${rel}`]).then(
  () => true,
  (e) => (e instanceof git.GitError ? false : Promise.reject(e)),
)

const readText = (abs: string) => (existsSync(abs) ? decodeNote(readFileSync(abs)).text : null)

/** 解决页要的：两版现在的字（md、ink 是文字；file 只给有没有），笔迹另给远程那一版；stamp 是这一刻两版的指纹 */
export async function conflictDetail(root: string, id: string): Promise<ConflictDetail> {
  const r = record(root, id)
  const kept = r.kind === 'file' ? null : readText(join(root, r.path))
  const copy = r.kind === 'file' ? null : readText(join(root, r.copy))
  const remote = r.kind === 'ink' ? await git.git(root, ['show', `${r.remote}:${r.path}`]).catch(() => null) : null
  return { id, kind: r.kind, path: r.path, copy: r.copy, copyFrom: r.copyFrom, keptFrom: r.keptFrom, mine: mineSide(r), kept, copyText: copy, remote, stamp: conflictStamp(root, r) }
}

/** 同步出这条冲突时原处那份笔迹（记录是哪次提交加进来的，那次提交里的原处）：拿它当底，和现在的、选的那份三方合 */
async function inkAtConflict(root: string, id: string, path: string): Promise<string | null> {
  const added = (await git.git(root, ['log', '-1', '--diff-filter=A', '--format=%H', '--', conflictRecordPath(id)]).catch(() => '')).trim()
  if (!added) return null
  return git.git(root, ['show', `${added}:${path}`]).catch(() => null)
}

export interface ResolveDeps {
  /** 副本进废纸篓（测试换成临时文件夹） */
  trash(abs: string): Promise<void>
  /** 软件自己写的（AI 这一轮分得清不是它写的） */
  ownWrite?(rel: string): void
}

/**
 * 完成合并（规则第五节）：
 * - md：原处写成勾出来的字（照原处的换行、BOM），副本进废纸篓；
 * - ink：mine 这台的（记录旁边那份）、theirs 另一台的（远程那一版）、both 原处现在的（按编号合好的）；
 * - file：mine 副本换到原处、theirs 原处不动，副本都进废纸篓；both 两个都留（副本变成普通文件）。
 * 记录（和笔迹那份）删掉，一次提交「解决冲突：名字」。返回提交号、写回的那篇和字（开着的编辑器换上，不等文件监听）
 */
export async function resolveConflict(
  root: string,
  id: string,
  how: ConflictResolve,
  deps: ResolveDeps,
): Promise<{ hash: string | null; wrote: { path: string; text: string } | null } | { changed: true }> {
  const r = record(root, id)
  const abs = (p: string) => join(root, p)
  // 打开解决页之后原处、副本又改过（iPad 接着改了原处、同步拉了下来；别的标签里改了）：按旧字拼出来的会盖掉新字，不写，界面重读（审查第 2 条）
  if (how.stamp !== conflictStamp(root, r)) return { changed: true }
  const touched = new Set<string>([`${CONFLICT_DIR}/${id}.json`, r.path, r.copy])
  // 「这台的」是左边那栏：这台是原处那边就是原处，不然是副本（规则第四节「这台」、第五节左右两栏）
  const copyIsMine = mineSide(r) !== 'kept'
  const pickCopy = (p: 'mine' | 'theirs' | 'both') => (p === 'both' ? null : (p === 'mine') === copyIsMine)
  let wrote: { path: string; text: string } | null = null
  if (how.kind === 'md') {
    if (r.kind !== 'md') throw new Error('这条冲突不是笔记')
    const meta = existsSync(abs(r.path)) ? decodeNote(readFileSync(abs(r.path))).meta : decodeNote(readFileSync(abs(r.copy))).meta
    deps.ownWrite?.(r.path)
    await atomicWrite(abs(r.path), encodeNote(how.text, meta))
    wrote = { path: r.path, text: how.text }
    deps.ownWrite?.(r.copy)
    await deps.trash(abs(r.copy))
  } else if (r.kind === 'ink') {
    const p = pickCopy(how.pick)
    if (p !== null) {
      const chosen = p ? readFileSync(abs(r.copy), 'utf8') : await git.git(root, ['show', `${r.remote}:${r.path}`])
      // 冲突以后两台又画的笔不抹掉：以同步出冲突时原处那份为底，三方合「现在的」和「选的那份」（审查第 2 条）。
      // 没动过时结果就是选的那份；底找不到（很老的记录）照旧整份换成选的
      const now = existsSync(abs(r.path)) ? readFileSync(abs(r.path), 'utf8') : null
      const at = now === null ? null : await inkAtConflict(root, id, r.path)
      const text = now === null || at === null || now === at ? chosen : mergeInk(at, now, chosen, 'remote').text
      deps.ownWrite?.(r.path)
      await atomicWrite(abs(r.path), text)
    }
    // 本机那份笔迹也进废纸篓（和副本一样能找回），不直接删
    deps.ownWrite?.(r.copy)
    await deps.trash(abs(r.copy))
  } else {
    const p = pickCopy(how.pick)
    if (p === true) {
      deps.ownWrite?.(r.path)
      await atomicWrite(abs(r.path), readFileSync(abs(r.copy)))
    }
    if (p !== null) {
      deps.ownWrite?.(r.copy)
      await deps.trash(abs(r.copy))
    }
  }
  await rm(abs(`${CONFLICT_DIR}/${id}.json`), { force: true })
  const note = r.kind === 'ink' ? noteOfInk(r.path) : r.path
  const hash = await git.commitPaths(root, [...touched], `解决冲突：${note ? nameOf(note) : baseName(r.path)}`)
  return { hash, wrote }
}

/**
 * 打开库时：以前同步、编辑时出的状态文件副本（「读到哪（iPhone 上的一版）.json」）合回主文件，副本挪进回收处
 * （.canvas-notes/回收/<日期>/<原来的文件夹去掉开头的点>/，回收/记录.txt 记一行），一次提交。返回合了哪几个
 */
export async function mergeOldStateCopies(root: string, now = new Date()): Promise<{ copy: string; main: string }[]> {
  const found: { copy: string; main: string }[] = []
  const walk = (rel: string) => {
    let ents
    try {
      ents = readdirSync(join(root, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      const p = `${rel}/${e.name}`
      if (e.isDirectory()) {
        if (p !== RECYCLE_DIR) walk(p)
        continue
      }
      const main = stateCopyMain(p)
      if (main && existsSync(join(root, main))) found.push({ copy: p, main })
    }
  }
  for (const d of APP_DIRS) walk(d)
  if (!found.length) return []
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const clock = `${day} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  for (const { copy, main } of found) {
    const merged = mergeStateCopy(main, readFileSync(join(root, main), 'utf8'), readFileSync(join(root, copy), 'utf8'))
    await atomicWrite(join(root, main), merged)
    const dest = join(root, RECYCLE_DIR, day, dirname(copy).replace(/^\./, ''), baseName(copy))
    await mkdir(dirname(dest), { recursive: true })
    await rename(join(root, copy), dest)
    await atomicAppend(join(root, RECYCLE_DIR, '记录.txt'), `${clock} 同步留下的副本 ${copy} 已合并到 ${main}，副本已移到 → ${dest.slice(root.length + 1)}\n`)
  }
  await git.commitPaths(root, found.flatMap((f) => [f.copy, f.main]), `整理：${[...new Set(found.map((f) => nameOf(f.main).replace(/\.jsonl?$/, '')))].join('、')}的副本合回去`)
  return found
}
