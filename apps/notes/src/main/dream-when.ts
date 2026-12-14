/**
 * 每句话是哪天写的，主进程这半（task-k0v8u）：git 历史逐行查（在 main 那次提交上 blame，一篇一个进程、查过的记着），
 * 再交给 shared/line-when.ts 的 lineWhen（正文里自己写的时间优先）。梦游一晚只查报告里用到的那几篇，不一句一个进程。
 * 不碰 Electron。
 */
import * as git from '@cn/git'
import type { DreamLine } from '../shared/api'
import { lineWhen } from '../shared/line-when'

/** 提交号 + 路径 → 每一行的作者时间；提交是死的，查过的不会变（最多记 400 篇，先进先出） */
const cache = new Map<string, Promise<number[] | null>>()
const CACHE_MAX = 400

/**
 * 那次提交以前，只被一次提交「新加」、之后再没碰过的篇 → 那次提交的作者时间（git log 一个进程，按库 + 提交号记着）。
 * 这种篇每一行都是那次写的，不用 blame：导进来的整个库（几千篇一次提交）梦游检查冲突时不再一篇起一个 git blame
 * （以前 3000 篇的库一晚起 600 多个，import-hang 量到）。合并、改名、删了又加的都算碰过不止一次，照旧 blame
 */
const once = new Map<string, Promise<Map<string, number>>>()
function addedOnce(dir: string, rev: string): Promise<Map<string, number>> {
  const key = `${dir}\0${rev}`
  let p = once.get(key)
  if (!p) {
    p = git.git(dir, ['-c', 'core.quotepath=false', 'log', '-m', '-M', '--format=%x01%at', '--name-status', rev]).then(parseAddedOnce, (e) => {
      if (e instanceof git.GitError) return new Map<string, number>()
      throw e
    })
    once.set(key, p)
    if (once.size > 4) once.delete(once.keys().next().value!)
  }
  return p
}

/** git log --format=%x01%at --name-status 的输出 → 只出现过一次、而且那次是新加（A）的路径和那次的时间（毫秒） */
export function parseAddedOnce(out: string): Map<string, number> {
  const seen = new Map<string, { n: number; add: boolean; at: number }>()
  let at = 0
  for (const l of out.split('\n')) {
    if (l.startsWith('\x01')) {
      at = Number(l.slice(1)) * 1000
      continue
    }
    if (!l) continue
    const [st, ...paths] = l.split('\t')
    for (const p of paths) {
      const s = seen.get(p)
      if (s) s.n++
      else seen.set(p, { n: 1, add: st === 'A', at })
    }
  }
  return new Map([...seen].filter(([, s]) => s.n === 1 && s.add).map(([p, s]) => [p, s.at] as const))
}

/** rev 那次提交里 path 每一行的作者时间（毫秒）；那次提交里没有这篇给 null。lines 是这篇的行数（给了才能不 blame 直接填） */
export function blameAt(dir: string, rev: string, path: string, lines?: number): Promise<number[] | null> {
  const key = `${rev}\0${path}`
  let p = cache.get(key)
  if (!p) {
    const blame = () =>
      git.git(dir, ['blame', '--porcelain', rev, '--', path]).then(
        (out) => git.parseBlame(out).at,
        (e) => {
          if (e instanceof git.GitError) return null
          throw e
        },
      )
    p = lines ? addedOnce(dir, rev).then((m) => (m.has(path) ? new Array<number>(lines).fill(m.get(path)!) : blame())) : blame()
    cache.set(key, p)
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!)
  }
  return p
}

/**
 * 一晚用的查法：dir 是库（或它的临时检出），rev 是梦游出发的那次提交，texts 是那次提交里每篇的字。
 * when(path, line) 的 line 是 1 起（和 DreamLine 一样）
 */
export function whenAt(dir: string, rev: string, texts: ReadonlyMap<string, string>) {
  const split = new Map<string, string[]>()
  const linesOf = (p: string) => split.get(p) ?? split.set(p, (texts.get(p) ?? '').split('\n')).get(p)!
  const when = async (path: string, line: number): Promise<number | undefined> => {
    const at = await blameAt(dir, rev, path, linesOf(path).length)
    return lineWhen(path, linesOf(path), line - 1, at?.[line - 1])
  }
  /** 给一组 DreamLine 填上 when（查不到的不填） */
  const fill = async <T extends DreamLine>(xs: T[]): Promise<T[]> => {
    await Promise.all(
      xs.map(async (x) => {
        const w = await when(x.path, x.line)
        if (w !== undefined) x.when = w
      }),
    )
    return xs
  }
  return { when, fill }
}
