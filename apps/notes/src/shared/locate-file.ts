/**
 * 要打开的文件不在了（task-a7qv9）：笔记、PDF、HTML、图片一样用这一份。别的软件（ParaRead、画布今日、MeetCaption）记着的旧路径、
 * 上次开着的标签、最近打开、书签，那一份后来被移走了（AI 整理时、访达里、同步来的），或者根本还没建
 * （ParaRead「查看这篇的笔记」，那篇 PDF 还没有笔记）。
 *
 * 认法，按顺序：
 * 1. 内容一模一样的那一份（主进程拿上次提交里这个路径的内容去比，sameContent 交进来）：被移走了，打开它；
 * 2. 库里别处有同名的（只有一份；几篇同名的配对笔记挑旁边有配对 PDF 的）：被移走了，打开它；
 * 3. 读 PDF 的配对笔记（「X 笔记.md」）：属性「来源」写着 [[X.pdf]] 的那一篇（重命名过的），只有一篇时就是它；
 * 4. 都没有：没有这一份。配对笔记看 PDF 在哪（原处优先，没有就找别处同名的那一份），新建时建在 PDF 旁边才配得上对。
 * 纯函数：列文件、读属性、比内容由主进程做好交进来。
 */
import { notePathFor } from '@cn/format'

export type FileWhere =
  /** 文件在：打开它（读不了是别的原因） */
  | { at: 'here' }
  /** 移走了：打开 to */
  | { at: 'moved'; to: string }
  /** 没有：create 是新建时建在哪（只有笔记能新建），pdf 是配对的那份（不是配对笔记时 null） */
  | { at: 'missing'; create: string; pdf: string | null }

const baseOf = (p: string) => p.split('/').pop() ?? p
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const PAIRED = /^(.*) 笔记\.md$/i
const SOURCES = ['.pdf', '.html']

export interface LocateHints {
  /** 一篇笔记属性「来源」的值 */
  sourceOf?: (note: string) => string | undefined
  /** 库里内容和这个路径上次提交时一模一样的那一份（主进程比过，只有一份时给） */
  sameContent?: string | null
}

/** files：库里全部文件的路径（md、PDF、HTML、附件） */
export function locateFile(missing: string, files: readonly string[], hints: LocateHints = {}): FileWhere {
  const have = new Set(files)
  if (have.has(missing)) return { at: 'here' }
  if (hints.sameContent && hints.sameContent !== missing && have.has(hints.sameContent)) return { at: 'moved', to: hints.sameContent }
  const name = baseOf(missing)
  const stem = PAIRED.exec(name)?.[1] ?? null
  /** 这一篇旁边有它配对的 PDF / HTML */
  const paired = (note: string) => SOURCES.some((ext) => have.has(`${dirOf(note) ? dirOf(note) + '/' : ''}${stem}${ext}`))
  const pick = (list: string[]) => (list.length === 1 ? list[0]! : stem !== null ? (list.filter(paired).length === 1 ? list.filter(paired)[0]! : null) : null)

  const same = pick(files.filter((f) => baseOf(f).toLowerCase() === name.toLowerCase() && f !== missing))
  if (same) return { at: 'moved', to: same }
  if (stem === null) return { at: 'missing', create: missing, pdf: null }

  const srcs = SOURCES.map((ext) => `${stem}${ext}`)
  const bySource = files.filter((f) => /\.md$/i.test(f) && srcs.some((s) => hints.sourceOf?.(f) === `[[${s}]]`))
  if (bySource.length === 1) return { at: 'moved', to: bySource[0]! }

  // PDF 在原处就配原处；不在就找别处同名的那一份（只有一份时），它旁边的配对笔记已经在就是移走了
  const here = SOURCES.map((ext) => `${dirOf(missing) ? dirOf(missing) + '/' : ''}${stem}${ext}`).find((p) => have.has(p))
  const away = files.filter((f) => srcs.includes(baseOf(f)))
  const pdf = here ?? (away.length === 1 ? away[0]! : null)
  if (!pdf) return { at: 'missing', create: missing, pdf: null }
  const note = notePathFor(pdf)
  if (have.has(note)) return { at: 'moved', to: note }
  return { at: 'missing', create: note, pdf }
}
