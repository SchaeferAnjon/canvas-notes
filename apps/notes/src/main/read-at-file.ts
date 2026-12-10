/**
 * 读到哪.json 在画布笔记里的两个写的地方（网页「对着看」read-along.ts、PDF reading/highlights.ts）共用的一套（复查第 7 条）：
 * - 一个队：两边都是「先读整份、只换自己那一半、写回」，各排各的队时会交错，后写的那边带着旧的另一半把对方刚写的一条盖掉；
 * - 读的时候读到半截（ParaRead 这些别的程序正好在写、或者文件被手改坏了）：隔一会儿重读，几次都不完整就这次不写
 *   （不能当成空文件写回去，那样 PDF 和网页的读到哪会全被清掉）。
 * 写完顺手把以前写进 .git/info/exclude 的那一行去掉，让它跟着同步（@cn/git unexcludeReadAt）。
 */
import { readFile } from 'node:fs/promises'
import { parseReadFileStrict, type ReadFile } from '@cn/format'

let queue: Promise<unknown> = Promise.resolve()

/** 排进读到哪.json 的写队，一个做完再做下一个 */
export function inReadAtTurn<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => undefined)
  return run
}

/** 半截的 JSON 读了几次都不完整 */
export class ReadAtUnreadable extends Error {}

/** 读整份（原文和分好的两半）；没有这个文件是 null 原文、空的两半。读到半截隔 50 毫秒重读，5 次都不行报 ReadAtUnreadable */
export async function readReadAtFile(abs: string): Promise<{ text: string | null; file: ReadFile }> {
  for (let i = 0; ; i++) {
    const text = await readFile(abs, 'utf8').catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : Promise.reject(e)))
    const file = parseReadFileStrict(text)
    if (file) return { text, file }
    if (i >= 4) throw new ReadAtUnreadable(`读到哪.json 不是完整的 JSON（别的程序正在写，或者被改坏了）：这次不写`)
    await new Promise((r) => setTimeout(r, 50))
  }
}
