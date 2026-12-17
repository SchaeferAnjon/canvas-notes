/**
 * 梦游：在单独的分支 dream/MM-DD 上整理，每条建议是分支上的一个提交，用户逐条收下（cherry-pick）或丢掉。
 * 用 git worktree 在临时目录检出这个分支，不碰用户正在用的工作目录。
 * 每一步做不做、一晚最多几处、能动哪些文件夹照设置 › 梦游（shared/dream-settings.ts，默认 收件箱/、阅读/、剪藏/、周记/）；
 * 能动的文件夹以外、用户自己写的作品一个字都不改（每次提交前检查）。
 * 归类和改名例外：收件箱里的东西可以挪出去（课程/、项目/、生活/、写作/），改名时别的笔记里指向它的 [[旧名]] 跟着换，
 * 这两样提交前也逐个核对（挪的源头在收件箱、别处只多了换名的双链）。
 * 可视化也是例外（dream-viz.ts）：今天卡得最久的几处各做一个 HTML 放进课程文件夹、挂到读 PDF 笔记那一段的脚上，只动这两个文件。
 * 这里不依赖 Electron：路径和 AI 都由调用方给，单元测试直接跑。
 */
import { mkdtemp, mkdir, readFile, rm, stat, utimes } from 'node:fs/promises'
import { menuKey } from './commands'
import { basename, dirname, extname, join } from 'node:path'
import { decodeNote, encodeNote, isAppFile, merge3Fine, readProps } from '@cn/format'
import * as git from '@cn/git'
import type { DreamGroup, DreamItem, DreamReport, DreamStepInfo, DuplicatePair } from '../shared/api'
import { INBOX, previewOf, titleOf } from '../shared/layout'
import { catName } from '../shared/categories'
import { VIDEO_FOLDER, videoAt } from '../shared/video'
import { BRAND } from '../shared/brand'
import { duplicatesOf, isAutoSummary, type LinkCand, linkCandidates, linkRanked } from './duplicates'
import { type JudgeAsk, judgeLinks, type Related, stripShared } from './dream-links'
import { ensureBlocks, type WikiFind, wikiLinks, type WikiVec } from './dream-wiki'
export { DreamInterrupted } from './dream-links'
import { oldImagesOnBranch } from './dream-attach'
import { makeDreamViz } from './dream-viz'
import { skillDream } from './dream-skill'
import type { SkillUse } from '../shared/skill-use'
import { brokenInVault, brokenItem } from './dream-broken'
import { movedText, relinkText } from './dream-file'
import { FILE_BATCH, type FileMode, type FileStay, inboxEntry, parsePlan, placesOf, planInBatches, redoPrompt, targetOf, type FilePlan } from '../shared/filing'
import { DEFAULT_DREAM, type DreamSettings, filesOn, inDreamFolders, weekOn } from '../shared/dream-settings'
import { entryHome, inboxFolders, isFolderNote, nativeVault, needsConfirm, type Role, roleOf, type RoleRow, roleTicked, rowOf } from '../shared/vault-roles'
import { isDreamPage, isEntryPage } from '../shared/wiki-entry'
import { parseWeek, type WeekLine, weekMarkdown, weekPrompt } from '../shared/dream-week'
import { shortSay } from '../shared/dream-say'
import { bodyStart, dupSay, firstBodyLine, lineAt, plainLine, sameSentences } from '../shared/dream-line'
import { rolesAt } from './dream-roles'
import { entrySectionOnTake, entryStep, type EntryStepOptions, type Held, hideHeld, releaseHeld, staleByTimeline } from './dream-entry'
import { findClashes } from './dream-clash'
import { DreamMeter } from './dream-log'
import { whenAt } from './dream-when'
import { rankTimelines, storeTimelines, thingsTonight, timelineId } from './dream-timeline'
import { loadTimelines } from './dream-timeline-store'
import { atomicWrite } from '@cn/atomic'
import { dropExcluded, loadQueue, recordNight, saveQueue, UNSURE_FILE } from './dream-queue'
import { nightOf } from './dream-ledger'
import { promptNow, withCustom } from './personal'

/** 梦游默认能动的：收件箱、阅读（微信读书同步的书摘 2026-11-18 起在这里）、剪藏、周记；设置 › 梦游 里能改 */
export const DREAM_FOLDERS = DEFAULT_DREAM.folders
/** 一晚最多补几处双链、列几对可能重复的默认值（导入几百条旧笔记时不铺满报告） */
export const LINK_MAX = DEFAULT_DREAM.linkMax
export const DUP_MAX = DEFAULT_DREAM.dupMax
/** 一晚最多列几篇有失效链接的（一篇一条） */
const BROKEN_MAX = 50
const allowedDefault = (p: string) => inDreamFolders(DEFAULT_DREAM, p)
/** 本机比出来的（不问 AI）那几条的「谁做的」 */
export const LOCAL_BY = '本机比对'

export type Ask = (system: string, prompt: string) => Promise<string>

/** 梦游的系统提示：设置 › 个性化「梦游」那一段（能改、能关），后面接自定义指令（「用于」勾着梦游时） */
const dreamSystem = () => withCustom(promptNow('dream'), 'dream')

export interface DreamOptions {
  /** 库的根目录（用户正在用的工作目录） */
  root: string
  /** 临时检出放在这个目录下面 */
  scratch: string
  ask: Ask
  trigger: DreamReport['trigger']
  now?: Date
  /** 梦游用的哪家哪个模型（「Claude Code · Opus 5.5」），写进可视化那一条（CN-54） */
  by?: string
  /** 补双链、找重复这两样重活怎么算；不给就在这个进程里算（单元测试） */
  similar?: Similar
  /** 设置 › 梦游：哪几样做、一晚最多几处、能动哪些文件夹；不给是默认（全做） */
  settings?: DreamSettings
  /** 补双链、复查、AI 认重复用谁判（设置 › 梦游「AI 判断」）；不给就用 ask */
  judge?: JudgeAsk
  /** 判断那一项写的「谁判的」 */
  judgeBy?: string
  /** 同时判几篇（命令行默认 4） */
  judgeParallel?: number
  /** 这一路判断的线（Haiku 0.85） */
  judgeLine?: import('./dream-judge').JudgeLine
  /** 判断进度存哪（每个库一份）；不给不存（单元测试） */
  ledgerFile?: string
  /** 这晚的日志（每次问 AI 一行：用途、模型、用时、结果条数）；不给不记（单元测试） */
  logFile?: string
  /** 睡眠、退出时停下：判完的记着，下次接着 */
  signal?: AbortSignal
  /**
   * 跑到哪一步（task-k0v8u 首页梦游卡四步打勾）：0 读取、1 查找链接、2 检查冲突、3 写入梦游分支，给的是开始的那一步；
   * info 是到这时已经知道的数（读完以后有读了几篇、几篇有改动，检查完冲突有几处），读完那一刻再报一次 0
   */
  onStep?: (n: number, info?: DreamStepInfo) => void
  /** 「几篇有改动」从什么时候算：上一次梦游开始的时候；不给算最近 7 天 */
  since?: Date
  /** 技能可以这样改（task-1n6dq 第二期）：这个库的使用记录和用过的依据（软件设置目录里的）；不给不做 */
  skills?: { uses: SkillUse[]; spent: string[] }
}

/** since 以来 rev 上的提交改过的笔记有几篇（只数 notes 里的） */
async function changedNotes(dir: string, rev: string, since: Date, notes: ReadonlySet<string>): Promise<number> {
  const out = await git.git(dir, ['log', rev, `--since=${since.toISOString()}`, '--format=', '--name-only', '--no-renames'])
  return new Set(out.split('\n').filter((p) => notes.has(p))).size
}

/** 补双链、找重复：几千篇的库要算几分钟 */
export interface Similar {
  links(texts: [string, string][], loose: string[]): Promise<LinkCand[]>
  duplicates(docs: { id: string; text: string }[]): Promise<DuplicatePair[]>
  /** 补双链找候选的关键词那一路：每篇前 k 篇 */
  ranked?(texts: [string, string][], loose: string[], k: number): Promise<LinkCand[]>
  /** 向量那一路（搜索索引里的段向量）；索引没建好给 null */
  related?: Related
  /** Wiki 化找候选的名字、标题、关键词三路（全库每一段）：几千篇的库放到单独的进程里算 */
  wiki?: WikiFind
  /** Wiki 化找候选的向量那一路：每句在全库最像的几段 */
  passages?: WikiVec
}

const inProcess: Similar = {
  links: async (texts, loose) => linkCandidates(texts, loose),
  duplicates: async (docs) => duplicatesOf(docs),
  ranked: async (texts, loose, k) => linkRanked(texts, loose, k),
}

const pad = (n: number) => String(n).padStart(2, '0')

/** 这周（from 以后，毫秒）写的行：照 git blame 每行是哪次提交写的；空行、标题、属性、代码块不算，太短的不算；按时间先后，最多 150 行 */
async function weekLines(wt: string, paths: string[], texts: ReadonlyMap<string, string>, from: number): Promise<WeekLine[]> {
  const out: Omit<WeekLine, 'n'>[] = []
  for (const p of paths) {
    const lt = await git.lineTimes(wt, p)
    if (!lt) continue
    const fm = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(texts.get(p) ?? '')
    const skip = fm ? fm[0].split('\n').length - 1 : 0
    let fence = false
    lt.lines.forEach((raw, i) => {
      if (/^\s*(```|~~~)/.test(raw)) fence = !fence
      const at = lt.at[i]!
      if (i < skip || fence || at < from || /^\s*#{1,6}\s/.test(raw)) return
      const text = plainLine(raw)
      if ((text.match(/\p{Script=Han}/gu) ?? []).length < 4 && text.length < 12) return
      const d = new Date(at)
      out.push({ day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, path: p, line: i + 1, text: text.length > 240 ? text.slice(0, 240) : text, when: at })
    })
  }
  return out
    .sort((a, b) => a.when - b.when || a.path.localeCompare(b.path) || a.line - b.line)
    .slice(-150)
    .map((l, k) => ({ ...l, n: k + 1 }))
}

/** ISO 周：2026-W46 */
export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - day)
  const y = t.getUTCFullYear()
  const week = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86400_000 + 1) / 7)
  return `${y}-W${pad(week)}`
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
}

async function branchExists(root: string, name: string): Promise<boolean> {
  try {
    await git.git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`])
    return true
  } catch (e) {
    if (e instanceof git.GitError) return false
    throw e
  }
}

const head = async (dir: string) => (await git.git(dir, ['rev-parse', 'HEAD'])).trim()

/** 提交前检查：暂存区里每个路径（挪动的新旧两头都算）都在梦游能动的文件夹里（allowed，照设置），或者是核对过的那几个（ok） */
async function commitChecked(wt: string, message: string, ok: ReadonlySet<string> = new Set(), allowed: (p: string) => boolean = allowedDefault): Promise<string> {
  const staged = (await git.git(wt, ['diff', '--cached', '--name-only', '--no-renames', '-z'])).split('\0').filter(Boolean)
  const bad = staged.filter((p) => !allowed(p) && !ok.has(p))
  if (bad.length) {
    await git.git(wt, ['reset', '-q', '--hard', 'HEAD'])
    throw new Error(`梦游想改你写的文件，已拦下：${bad.join('、')}`)
  }
  if (!staged.length) throw new Error('这一条没有改动')
  await git.git(wt, ['commit', '-q', '-m', message])
  return head(wt)
}

async function readText(p: string): Promise<string> {
  return decodeNote(await readFile(p)).text
}

/** 在文件末尾加一行，沿用文件原来的 BOM 和换行 */
async function appendLine(p: string, line: string) {
  const { text, meta } = decodeNote(await readFile(p))
  const next = text.endsWith('\n') ? `${text}\n${line}\n` : `${text}\n\n${line}`
  await atomicWrite(p, encodeNote(next, meta))
}

function parseJsonBlock(reply: string): unknown {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(reply) ?? /(\[[\s\S]*\])/.exec(reply)
  if (!m) throw new Error('AI 没给出能用的整理方案')
  return JSON.parse(m[1]!)
}

let seq = 0
const newId = () => `${Date.now().toString(36)}${(seq++).toString(36)}`

/**
 * 上次梦游被打断（⌘Q、崩溃）留下的 dream/ 分支和它的临时检出：报告没存下，界面上看不到也没人清，下次只好改叫 dream/11-17-2。
 * 下次梦游前清掉；keep 是还开着的那份报告的分支（里面的条目还能收下）。返回清掉的分支
 */
export async function clearStrayDreams(root: string, keep: string | null): Promise<string[]> {
  const out = await git.git(root, ['worktree', 'list', '--porcelain'])
  for (const block of out.split('\n\n')) {
    const path = /^worktree (.+)$/m.exec(block)?.[1]
    const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1]
    if (!path || !branch?.startsWith('dream/') || branch === keep) continue
    await git.git(root, ['worktree', 'remove', '--force', path]).catch(() => undefined)
    await rm(path, { recursive: true, force: true })
  }
  await git.git(root, ['worktree', 'prune']).catch(() => undefined)
  const stray = (await git.git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/dream/'])).split('\n').filter((b) => b && b !== keep)
  for (const b of stray) await git.git(root, ['branch', '-D', b])
  return stray
}

/** 跑一次梦游，返回报告。改动都在新分支上，当前分支只多一次「先把没提交的改动提交掉」 */
export async function runDream(o: DreamOptions): Promise<DreamReport> {
  const similar = o.similar ?? inProcess
  const set = o.settings ?? DEFAULT_DREAM
  /**
   * 这个库怎么分（task-h7oy8，.canvas-notes/梦游.md，没有就照推断）：读到库里的文件以后填。
   * 能改字的地方：角色对应的分类勾着的文件夹；表里没有的路径（画布笔记自己的库里还没建的分类）照分类名
   */
  let rows: RoleRow[] = []
  const allowed = (p: string) => !!roleTicked(rows, set.folders, p) || (!rowOf(rows, p) && inDreamFolders(set, p))
  const check = (m: string, ok?: ReadonlySet<string>) => commitChecked(wt, m, ok, allowed)
  const { root } = o
  // 每次问 AI 数一次、记一行日志（task-k0v8u 统计弹层）：梦游的那一家和判断的那一家各记各的模型
  const meter = new DreamMeter(o.logFile)
  const ask = meter.wrap(o.ask, o.by ?? 'AI')
  const judgeAsk: JudgeAsk = meter.wrap(o.judge ?? ((s: string, p: string) => o.ask(s, p)), o.judgeBy ?? o.by ?? 'AI')
  const now = o.now ?? new Date()
  // 给了「现在」（测试模式 CN_DREAM_NOW）：报告的时间也照它，用时照真时间算
  const t0 = Date.now()
  const started = o.now ? o.now.getTime() : t0

  // 1. 用户没提交的改动先提交，梦游从一个干净的提交出发
  const pending = await git.status(root)
  if (pending.length) await git.commitAll(root, git.describeChanges(pending))
  const base = await git.currentBranch(root)
  const baseCommit = await head(root).catch(() => {
    throw new Error('库里还没有任何提交，没法梦游')
  })

  // 2. 新分支 + 临时检出
  o.onStep?.(0)
  let branch = `dream/${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  for (let n = 2; await branchExists(root, branch); n++) branch = `dream/${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${n}`
  await mkdir(o.scratch, { recursive: true })
  const wt = await mkdtemp(join(o.scratch, 'dream-'))
  await git.git(root, ['worktree', 'add', '-q', '-b', branch, wt, baseCommit])

  const report: DreamReport = { branch, base, baseCommit, started, finished: 0, trigger: o.trigger, items: [], notes: [], closed: false }
  /** 提交的顺序（cherry-pick 按这个顺序最不容易冲突） */
  const commitItems: DreamItem[] = []
  /** 这晚 AI 那一句截短了几条、原话核对不上作废了几处（统计弹层） */
  let cut = 0
  let voided = 0
  let skippedNotes = 0
  let excludedClash = 0
  let lineWhen: ReturnType<typeof whenAt> = whenAt(root, baseCommit, new Map())
  const add = (group: DreamGroup, it: Omit<DreamItem, 'id' | 'group' | 'state'>) => {
    const item: DreamItem = { id: newId(), group, state: 'pending', ...it }
    // AI 的一句：一律在这里截到 20 字以内（task-k0v8u），截了的记一条
    if (item.say !== undefined) {
      const s = shortSay(item.say)
      if (s) {
        item.say = s.say
        if (s.cut) cut++
      } else delete item.say
    }
    report.items.push(item)
    if (item.commit) commitItems.push(item)
    return item
  }

  try {
    const allFiles = (await git.git(wt, ['ls-files', '-z'])).split('\0').filter(Boolean)
    // 笔记：软件自己的、隐藏的、白板笔迹这些不算（@cn/format 的 isAppFile）：不送给 AI、不进报告。
    // allFiles 照留着看库的样子（空文件夹的 .gitkeep 也算一个文件夹）
    const notesAll = allFiles.filter((f) => !isAppFile(f))
    const files = notesAll.filter((f) => f.endsWith('.md'))
    const texts = new Map<string, string>()
    for (const f of files) texts.set(f, await readText(join(wt, f)))
    // 首页梦游卡「读取 36 篇 · 9 篇有改动」：有改动的是上次梦游以来（没有上次算最近 7 天）提交里改过的笔记
    report.scan = { read: files.length, changed: await changedNotes(wt, baseCommit, o.since ?? new Date(now.getTime() - 7 * 86400_000), new Set(files)) }
    o.onStep?.(0, { ...report.scan })
    // 每句话是哪天写的（task-k0v8u）：照出发的那次提交逐行查 git 历史，正文里自己写的时间优先
    lineWhen = whenAt(wt, baseCommit, texts)
    const roles = await rolesAt(wt, allFiles, texts)
    rows = roles.rows
    ;(report as DreamReportInternal).roleRows = rows
    report.roles = { guess: needsConfirm(roles), guessed: roles.guessed }
    // 2b. 老图挪进各篇自己的附件文件夹（最先做：用的是还没挪动的路径；收件箱里的那几篇等归类以后再挪）。
    // 例外：改的是引用这些图的那几篇里的链接（在哪个文件夹都改），提交前逐个核对
    if (set.steps.attach) {
      try {
        const it = await oldImagesOnBranch(wt, files, texts, check)
        if (it) add('attach', it)
      } catch (e) {
        report.notes.push(`旧图片未移动：${(e as Error).message}`)
      }
    }
    // 补双链补在这几种角色的文件夹里的笔记末尾：角色对应的分类勾着的（默认 收件箱、阅读、剪藏，日记跟着周记）；周记角色只放小结
    const loose = files.filter((f) => roleTicked(rows, set.folders, f) && roleOf(rows, f) !== 'weekly')
    // 不在可整理的文件夹里的几篇（统计弹层「跳过」）
    skippedNotes = files.filter((f) => !allowed(f)).length

    // 3. 本周小结（新文件，和别的提交互不相干）
    const week = isoWeek(now)
    // 写在周记角色的文件夹里（10-Journal/02weekly）；画布笔记自己的库没有时建「周记」，别人的库没有就不写（不另起一套文件夹）
    const weekDir = rows.find((r) => r.role === 'weekly')?.folder ?? (nativeVault(rows) ? catName('周记') : null)
    const weekPath = `${weekDir}/${week}.md`
    if (weekOn(set) && !weekDir) report.notes.push('本周小结没写：这个库没有周记角色的文件夹（设置 › 梦游「库结构」里把一个文件夹设成周记）')
    if (weekOn(set) && weekDir && !texts.has(weekPath) && !(await exists(join(wt, weekPath)))) {
      try {
        const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
        const commits = (await git.log(wt, 200)).filter((c) => Date.parse(c.date) >= monday.getTime())
        if (commits.length) {
          // task-k0v8u：每天写的几句原话（AI 按编号挑、软件逐字核对），加 AI 一句；这周改过的行照 git blame（每行是哪次提交写的）
          const changed = [...new Set(commits.flatMap((c) => c.files.map((f) => f.path)))].filter((p) => p.endsWith('.md') && !isAppFile(p) && texts.has(p) && !p.startsWith(weekDir + '/') && !isDreamPage(texts.get(p)))
          const lines = await weekLines(wt, changed, texts, monday.getTime())
          const reply = lines.length ? await ask(dreamSystem(), weekPrompt(week, lines)) : ''
          const draft = reply.trim() ? parseWeek(reply, lines) : null
          if (reply.trim() && !draft) report.notes.push('本周小结没写成：AI 引的原话和这周的行对不上')
          if (draft) {
            cut += draft.cut ? 1 : 0
            voided += draft.voided
          }
          if (draft) {
            const created = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
            const by = o.by ?? ''
            await mkdir(join(wt, weekDir), { recursive: true })
            await atomicWrite(join(wt, weekPath), weekMarkdown(weekPath, { week, created, say: draft.say, by, days: draft.days }))
            await git.git(wt, ['add', '--', weekPath])
            const c = await check(`梦游：写了本周小结 ${weekPath}`)
            const n = draft.days.reduce((k, d) => k + d.quotes.length, 0)
            add('week', {
              title: `${weekDir.split('/').pop()} ${week}`,
              sub: `${n} 处引用 · 新建`,
              why: '这周每天写的几句原话，已由应用逐字核对；收下前可修改，你写的正文不会更改',
              say: draft.say,
              ...(by ? { by } : {}),
              commit: c,
              files: [weekPath],
              changes: [{ path: weekPath, text: `新建 ${weekPath}` }],
              week: { days: draft.days },
            })
          }
        }
      } catch (e) {
        report.notes.push(`本周小结没写成：${(e as Error).message}`)
      }
    }

    o.onStep?.(1, { ...report.scan })
    // 4. 补双链（task-h7oy8 新底层，dream-links.ts）：三路找候选、AI 一篇一问判、原话核对、过线才提；拿不准的单列一组，
    // 已有的「相关：」一起复查。判过的记在进度里，一晚问到上限就停，剩下的下一晚接着
    let aiDups: DreamItem[] = []
    // 4a. Wiki 化（设计页 24-梦游底层 W 节）：A 里提到的东西原地链到 B 的整篇、那一节、那一段；先做，补双链那一步不再重复提这几对
    let wikiPairs = new Set<string>()
    let wikiLinked = 0
    if (set.steps.link && loose.length) {
      try {
        const w = await wikiLinks({
          wt,
          texts,
          stripped: stripShared(texts),
          loose,
          set,
          ask: judgeAsk,
          by: o.judgeBy ?? o.by ?? 'AI',
          ...(o.judgeLine ? { line: o.judgeLine } : {}),
          ...(o.ledgerFile ? { ledgerFile: o.ledgerFile } : {}),
          now,
          parallel: o.judgeParallel ?? 4,
          ...(o.signal ? { signal: o.signal } : {}),
          ...(similar.wiki ? { find: similar.wiki } : {}),
          ...(similar.passages ? { vec: similar.passages } : {}),
          commit: (m, ok) => check(m, ok),
          add,
          notes: report.notes,
        })
        report.wiki = w.stats
        wikiPairs = w.pairs
        wikiLinked = w.stats.link
      } catch (e) {
        if (o.signal?.aborted) throw e
        report.notes.push(`Wiki 链接这一步没做成：${(e as Error).message}`)
      }
    }
    // 4b. 词条页（task-k0v8u，dream-entry.ts）：建议的那几个起草好、写在分支上（报告里的预览就是建出来的样子，收下才建）；
    // 链回的几处判好、收下词条以后才出现；库里梦游建的词条页查一遍已过时，旧写法给新写法
    /** 词条页那几样的参数：第 7 步排完时间线再用一次（被后来的说法替代的标已过时） */
    let entryOpts: EntryStepOptions | null = null
    if (set.steps.link) {
      const held: Held = {}
      try {
        await entryStep((entryOpts = {
          wt,
          texts,
          report,
          ask: o.judge ?? ((s, p) => ask(s, p)),
          by: o.judgeBy ?? o.by ?? 'AI',
          ...(o.judgeLine ? { pass: o.judgeLine.pass } : {}),
          roles: { rows, ...(report.roles ? { guessed: report.roles.guessed } : {}) },
          commit: (m, ok) => check(m, ok),
          add,
          hold: (id, it) => {
            ;(held[id] ??= []).push(it)
            commitItems.push(it)
          },
          committed: (it) => commitItems.push(it),
          count: (c) => {
            cut += c.cut ?? 0
            voided += c.voided ?? 0
          },
          notes: report.notes,
          now,
        }))
      } catch (e) {
        if (o.signal?.aborted) throw e
        report.notes.push(`词条页这一步没做成：${(e as Error).message}`)
      }
      if (Object.keys(held).length) (report as DreamReportInternal).held = held
    }
    if (set.steps.link && loose.length) {
      const got = await judgeLinks({
        wikiPairs,
        linkRoom: Math.max(0, set.linkMax - wikiLinked),
        wt,
        texts,
        loose,
        set,
        ask: judgeAsk,
        by: o.judgeBy ?? o.by ?? 'AI',
        ...(similar.ranked ? { ranked: similar.ranked } : {}),
        ...(similar.related ? { related: similar.related } : {}),
        ...(o.ledgerFile ? { ledgerFile: o.ledgerFile } : {}),
        now,
        skip: (p, q) => skipPair(roleOf(rows, p), roleOf(rows, q)),
        parallel: o.judgeParallel ?? 4,
        ...(o.judgeLine ? { line: o.judgeLine } : {}),
        ...(o.signal ? { signal: o.signal } : {}),
        commit: (m) => check(m),
        add,
        notes: report.notes,
      })
      report.judge = got.stats
      aiDups = got.dups
    }

    o.onStep?.(2, { ...report.scan })
    // 4b. 检查冲突（task-k0v8u）：同一件事先后写了不一样的说法、旧说法有一处没跟着改；只提醒，没有提交。
    // 整个库都读（不改字，不受「能动哪些文件夹」管）；判的是设置 › 梦游「AI 判断」那一家
    if (set.steps.clash) {
      try {
        const got = await findClashes({
          wt,
          rev: baseCommit,
          texts,
          now,
          max: set.clashMax,
          ask: judgeAsk,
          by: o.judgeBy ?? o.by ?? 'AI',
          ...(o.ledgerFile ? { ledgerFile: o.ledgerFile } : {}),
          ...(similar.wiki ? { find: similar.wiki } : {}),
          ...(similar.passages ? { vec: similar.passages } : {}),
          ...(o.signal ? { signal: o.signal } : {}),
          when: lineWhen.when,
          notes: report.notes,
        })
        for (const it of got.items) add('clash', it)
        voided += got.stats.voided
        excludedClash += got.stats.excluded
      } catch (e) {
        if (o.signal?.aborted) throw e
        report.notes.push(`检查冲突这一步没做成：${(e as Error).message}`)
      }
    }

    // 5. 可能重复：只提醒，不改文件，没有提交；最像的 dupMax 对
    const dups = set.steps.dup ? (await similar.duplicates([...texts].map(([id, text]) => ({ id, text })))).sort((a, b) => b.score - a.score) : []
    // 字面重复的那对以本机比出来的为准；AI 认出的（换了语言、换了说法的）补在后面，一共最多 dupMax 对
    const literalKey = new Set(dups.map((d) => [d.a, d.b].sort().join('\0')))
    const ai = set.steps.dup ? aiDups.filter((i) => !literalKey.has([...i.files].sort().join('\0'))) : []
    const all = dups.length + ai.length
    for (const raw of dups.slice(0, set.dupMax)) {
      // 收件箱里那篇放前面（「巴塞罗那三日 ≈ 巴塞罗那三日攻略」：新记的那篇和库里已有的那篇比）
      const inboxOf = (p: string) => inboxFolders(rows).some((f) => p.startsWith(f + '/'))
      const d = inboxOf(raw.b) && !inboxOf(raw.a) ? { ...raw, a: raw.b, b: raw.a } : raw
      // 一样的几句、各自多出来的（task-k0v8u，本机逐句比，不问 AI）
      const same = sameSentences(texts.get(d.a) ?? '', texts.get(d.b) ?? '')
      add('dup', {
        title: `${titleOf(d.a)} + ${titleOf(d.b)}`,
        sub: `相似度 ${Math.round(d.score * 100)}%`,
        why: `${d.why}。不删除也不修改任何一篇，由你决定保留哪篇`,
        say: dupSay(same),
        by: LOCAL_BY,
        dup: same,
        commit: null,
        files: [d.a, d.b],
      })
    }
    for (const { id: _i, group: _g, state: _s, ...it } of ai.slice(0, Math.max(0, set.dupMax - dups.length))) add('dup', it)
    // ui-text-keep：「找重复」是斜杠命令名
    if (all > set.dupMax) report.notes.push(`还有 ${all - set.dupMax} 对可能重复的没列出来，${menuKey('search') ?? '搜索框'}「找重复」可查看全部`)

    // 5a. 同一个视频记散在两篇以上（CN-80）：提醒合成一篇；只是提醒，不改文件
    for (const g of set.steps.video ? sameVideoNotes(texts) : []) {
      add('dup', {
        title: g.files.map((f) => titleOf(f)).join(' + '),
        sub: `同一个视频《${g.title}》 · 可以合成一篇`,
        why: `这 ${g.files.length} 篇都记着《${g.title}》的时刻或问答。合并成一篇后，这个视频的笔记只在一处；不删除也不修改任何一篇，由你合并`,
        commit: null,
        files: g.files,
      })
    }

    // 5a2. 失效链接：指着库里没有的笔记、附件的链接（[[x]]、![[x]]、[[x|别名]]、[[x#标题]]、[[x#^块]]、[字](x.md)），一篇一条；
    // 只是提醒，不改文件，没有提交；整个库都查（不改字，不受「能动哪些文件夹」管）
    if (set.steps.broken) {
      // 文件名单照分支上现在的（前面挪老图已经把图挪了地方、链接跟着改了，开头那份名单是挪之前的）
      const now = (await git.git(wt, ['ls-files', '-z'])).split('\0').filter((f) => f && !isAppFile(f))
      const broken = brokenInVault(texts, now)
      for (const b of broken.slice(0, BROKEN_MAX)) add('broken', brokenItem(b.path, b.links))
      if (broken.length > BROKEN_MAX) report.notes.push(`失效链接还有 ${broken.length - BROKEN_MAX} 篇没列出`)
    }

    // 5b. 可视化：今天卡得最久的几处（挪动之前做，挂的是笔记现在的路径）。例外：挂在课程里读 PDF 的笔记上，提交前核对只动了那两个文件
    if (set.steps.viz) for (const it of await makeDreamViz({ wt, texts, ask, now, max: set.vizMax, notes: report.notes, commit: check, ...(o.by ? { by: o.by } : {}) })) add('viz', it)
    // 5c. 技能可以这样改（task-1n6dq 第二期）：用户事后手改技能产出的地方，起草一版技能。例外：只动那个技能的 SKILL.md，提交前核对
    if (set.steps.skill && o.skills?.uses.length)
      for (const it of await skillDream({ wt, uses: o.skills.uses, spent: o.skills.spent, ask, system: dreamSystem(), ...(o.by ? { by: o.by } : {}), commit: check, notes: report.notes })) add('skill', it)

    o.onStep?.(3, { ...report.scan, clashes: report.items.filter((i) => i.group === 'clash').length })
    // 6. 归类和改名（挪动放最后：前面补双链改的是挪动前的路径）。两个开关各管一样：只挪不改名、只在原处改名
    const mode: FileMode | null = !filesOn(set) ? null : set.steps.file && set.steps.rename ? 'both' : set.steps.file ? 'move' : 'rename'
    // 来源是所有收件箱角色的文件夹（00-Inbox、Inbox、收件箱）。收件箱/待办.md 是画布今日和左边「待办」格的收件箱（task-pd1d1）、
    // 文件夹自己的说明（README、xx-MOC）：不归类、不改名
    const inboxes = inboxFolders(rows)
    const inInbox = (p: string) => inboxes.some((d) => p.startsWith(d + '/'))
    // 以前建在收件箱里的词条页（梦游建的，类型: 词条）：不交给 AI 归，下面单给一条「挪进 词条/」
    const entryPages = mode ? notesAll.filter((p) => inInbox(p) && p.endsWith('.md') && isEntryPage(texts.get(p))) : []
    // 收件箱/.首页.json（文件夹首页的设置）这类软件自己的文件不归类：notesAll 里没有
    const inboxAll = mode ? notesAll.filter((p) => inInbox(p) && p !== `${INBOX}/待办.md` && !entryPages.includes(p) && !(p.endsWith('.md') && isFolderNote(p, texts.get(p)))) : []
    // 6a. 词条页现在放库最外层的「词条/」（库里认得出的词条 / MOC / Wiki 文件夹优先）：收件箱里已有的给一条挪的建议，收下才挪，提到它的链接跟着改（同归类那一套）
    if (mode && mode !== 'rename' && entryPages.length) {
      const home = entryHome({ rows, ...(report.roles ? { guessed: report.roles.guessed } : {}) })
      const fresh = !allFiles.some((f) => f.startsWith(home + '/'))
      for (const path of entryPages) {
        try {
          const it = await fileOne(wt, { path, folder: home, name: null, why: `词条页以后都放在「${home}/」，这篇之前建在收件箱中；移过去后，提到它的链接随之更新`, fresh }, texts, allowed)
          add('file', { ...it, sub: `移到 ${home}/` })
        } catch (e) {
          report.notes.push(`词条页「${titleOf(path)}」未移动：${(e as Error).message}`)
        }
      }
    }
    if (mode && inboxAll.length) {
      try {
        // 归法和 /整理收件箱 是同一份（shared/filing.ts）：去处照这个库的分法，给 AI 每个文件夹的角色和几篇例子；
        // 一批多少条、同时问几批能用环境变量调（导几百条时试）
        const entries = inboxAll.map((p) => inboxEntry(p, texts.get(p)))
        const stays: FileStay[] = []
        const plans = await planInBatches(entries, placesOf(allFiles, rows), (p) => ask(dreamSystem(), p), (n) => report.notes.push(n), mode, {
          batch: Number(process.env.CN_DREAM_BATCH) || FILE_BATCH,
          parallel: Number(process.env.CN_DREAM_PARALLEL) || 3,
          stays,
        })
        for (const plan of plans) {
          const it = await fileOne(wt, plan, texts, allowed)
          // 去处、新名字是梦游那一家 AI 定的：中间 AI 一句右边写它的模型
          add('file', { ...it, ...(o.by ? { by: o.by } : {}) })
        }
        report.stay = inboxAll.length - plans.length
        if (stays.length) report.stayWhy = stays
      } catch (e) {
        report.notes.push(`收件箱没归类：${(e as Error).message}`)
      }
    }

    // 7. 时间线（task-k0v8u，用户定「每晚梦游时排好存起来」）：这晚的冲突、建议的词条、已有时间线里句子改过的那几件各排一条，
    // 存进库里 .canvas-notes/梦游/时间线.json，一次提交；冲突那条记下它的时间线
    try {
      const existing = await loadTimelines(root)
      const things = thingsTonight(report.items, existing, texts)
      const got = await rankTimelines(things, {
        wt,
        existing,
        ...(o.ledgerFile ? { ledgerFile: o.ledgerFile } : {}),
        texts,
        now,
        ask: judgeAsk,
        ...(similar.wiki ? { find: similar.wiki } : {}),
        ...(similar.passages ? { vec: similar.passages } : {}),
        ...(o.signal ? { signal: o.signal } : {}),
        when: lineWhen.when,
        notes: report.notes,
      })
      await storeTimelines(root, got.timelines, `梦游：排好时间线（${got.timelines.map((t) => t.name).join('、')}）`)
      for (const it of report.items) {
        if (!it.clash) continue
        const t = [...got.timelines, ...existing].find((x) => x.id === timelineId(it.clash!.topic))
        if (t) it.clash.timeline = t.id
      }
      // 词条页里被时间线上后来的说法替代了的那几句：标已过时（task-k0v8u，不多问 AI）
      if (entryOpts) await staleByTimeline(entryOpts, [...got.timelines, ...existing.filter((x) => !got.timelines.some((y) => y.id === x.id))])
    } catch (e) {
      if (o.signal?.aborted) throw e
      report.notes.push(`时间线没排成：${(e as Error).message}`)
    }
  } catch (e) {
    await closeDream(root, report, wt).catch(() => undefined)
    throw e
  }

  // 待定一晚列多少（用户 11-27 晚定）：每篇最多 1 条、一晚最多 5 条，把握高的在前；扣着的词条链回一起算。
  // 没列上的排到下一晚（用户 12-13 定，dream-queue.ts）：连着 3 晚没列上的记进「已排除」，已排除的不再列
  const held = (report as DreamReportInternal).held
  const queue = await loadQueue(root)
  const queueWas = JSON.stringify(queue)
  dropExcluded(queue, report.items, held)
  const unsurePool = [...report.items, ...Object.values(held ?? {}).flat()].filter((i) => i.group === 'unsure')
  capUnsure(report.items, held)
  const listed = new Set([...report.items, ...Object.values(held ?? {}).flat()].filter((i) => i.group === 'unsure'))
  const queued = recordNight(queue, unsurePool, listed, nightOf(now), Date.now())
  // 没有待定、账没变的晚上不写；写了和时间线一样单独一次提交（工作区照旧干净，收下、撤回不夹带它）
  if (JSON.stringify(queue) !== queueWas) {
    await saveQueue(root, queue)
    await git.commitPaths(root, [UNSURE_FILE], queued.waiting ? `梦游：${queued.waiting} 条待定排到下一晚` : '梦游：记下这晚列过的待定')
  }
  const unsureLeft = queued.waiting

  // 列表按设计稿分组：归类和改名、双链、重复、小结；cherry-pick 按提交顺序
  const order: DreamGroup[] = ['clash', 'attach', 'file', 'viz', 'skill', 'link', 'unsure', 'recheck', 'alias', 'entry', 'dup', 'broken', 'week']
  report.items.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
  report.finished = started + (Date.now() - t0)
  // 统计弹层（task-k0v8u）：问 AI 几次（按模型）、用时、已排除几对、引用校验失败几处、跳过几篇、说明截短几条
  report.stats = {
    calls: meter.calls,
    byModel: meter.byModel(),
    ms: report.finished - started,
    excluded: (report.judge?.skipped ?? 0) + (report.wiki?.skipped ?? 0) + excludedClash + queued.excluded,
    voided: voided + (report.judge?.voided ?? 0) + (report.wiki?.voided ?? 0),
    skipped: skippedNotes,
    cut,
    unsureLeft,
  }
  await meter.flush()
  if (o.logFile) (report as DreamReportInternal).logFile = o.logFile
  ;(report as DreamReportInternal).worktree = wt
  ;(report as DreamReportInternal).commitOrder = commitItems.map((i) => i.id)
  ;(report as DreamReportInternal).tip = await head(wt)
  await closeIfDone(root, report)
  return report
}

/** 待定每篇最多几条、一晚最多几条（用户 11-27 晚定） */
export const UNSURE_PER_NOTE = 1
export const UNSURE_MAX = 5

/**
 * 待定的上限：补双链判断、Wiki 化（报告里的）和词条链回（held，收下词条才出来）三路合起来按把握从高到低排，
 * 每篇（A 那篇）留 UNSURE_PER_NOTE 条、一共 UNSURE_MAX 条，别的拿掉（报告里的照把握排好）。返回拿掉了几条（统计「待定排到下一晚」）。
 * 拿掉的那几条在梦游分支上的提交照旧留着，不收下就不进正文（和丢掉一样）；判过的结果在梦游进度里，下一晚照记账重算
 */
export function capUnsure(items: DreamItem[], held?: Record<string, DreamItem[]>): number {
  const pool = [...items.filter((i) => i.group === 'unsure'), ...Object.values(held ?? {}).flat().filter((i) => i.group === 'unsure')]
  const noteOf = (i: DreamItem) => i.judged?.a.path ?? i.own?.path ?? i.files[0] ?? ''
  const conf = (i: DreamItem) => i.judged?.confidence ?? 0
  const ranked = pool.map((it, k) => ({ it, k })).sort((a, b) => conf(b.it) - conf(a.it) || a.k - b.k)
  const keep = new Set<DreamItem>()
  const per = new Map<string, number>()
  for (const { it } of ranked) {
    if (keep.size >= UNSURE_MAX) break
    const n = per.get(noteOf(it)) ?? 0
    if (n >= UNSURE_PER_NOTE) continue
    per.set(noteOf(it), n + 1)
    keep.add(it)
  }
  // 报告里的：拿掉没留下的，留下的照把握排（放回原来待定那几格的位置）
  const slots = items.map((i, k) => (i.group === 'unsure' ? k : -1)).filter((k) => k >= 0)
  const kept = ranked.map((x) => x.it).filter((i) => keep.has(i) && items.includes(i))
  const out: DreamItem[] = []
  let s = 0
  items.forEach((i, k) => {
    if (i.group !== 'unsure') out.push(i)
    else if (slots[s++] === k && kept.length) out.push(kept.shift()!)
  })
  items.splice(0, items.length, ...out)
  for (const list of Object.values(held ?? {})) {
    const next = list.filter((i) => i.group !== 'unsure' || keep.has(i))
    list.splice(0, list.length, ...next)
  }
  return pool.length - keep.size
}

/** 存盘用的报告多三项：临时检出在哪、提交顺序、分支最后一次提交（分支删了也能接着重做） */
export interface DreamReportInternal extends DreamReport {
  /** 这次照的分法（重做归类时用同一份去处） */
  roleRows?: RoleRow[]
  worktree?: string
  commitOrder?: string[]
  tip?: string
  /** 收下词条以后才出现的链回（dream-entry.ts，task-k0v8u） */
  held?: Held
  /** 这晚的日志文件（统计弹层「查看日志」显示它） */
  logFile?: string
}

/** 还有没处理的提交吗 */
const hasPendingCommits = (r: DreamReport) => r.items.some((i) => i.commit && i.state === 'pending')

/** 删掉临时检出和梦游分支 */
async function closeDream(root: string, r: DreamReport, wt?: string) {
  const dir = wt ?? (r as DreamReportInternal).worktree
  if (dir) {
    await git.git(root, ['worktree', 'remove', '--force', dir]).catch(() => undefined)
    await rm(dir, { recursive: true, force: true })
    await git.git(root, ['worktree', 'prune']).catch(() => undefined)
  }
  if (await branchExists(root, r.branch)) await git.git(root, ['branch', '-D', r.branch])
  r.closed = true
}

/** 提交都处理完了就删分支和临时检出（可能重复那几条只是提醒，不用等） */
export async function closeIfDone(root: string, r: DreamReport) {
  if (!r.closed && !hasPendingCommits(r)) await closeDream(root, r)
}

function find(r: DreamReport, id: string): DreamItem {
  const it = r.items.find((i) => i.id === id)
  if (!it) throw new Error('报告里没有这一条')
  return it
}

/**
 * 挪动不算改过：收下（或撤回）前记下每个文件原来位置的修改时间，挪完以后新位置设回去。
 * 不然 cherry-pick 把文件写在新位置、修改时间成了现在：导进来的几百条旧笔记收下后全算「这周动过的」、不进归档。
 */
async function keepTimes(root: string, moves: { from: string; to: string }[]): Promise<() => Promise<void>> {
  const times: [string, Date][] = []
  for (const m of moves) {
    try {
      times.push([m.to, (await stat(join(root, m.from))).mtime])
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }
  return async () => {
    for (const [p, t] of times) {
      try {
        await utimes(join(root, p), t, t)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      }
    }
  }
}

/**
 * cherry-pick 一个提交。git 合不上的文件再用 merge3Fine 合一次：同一行两边改的不是同一处、两边都只往末尾加了几行（用户末尾打了一句、
 * 梦游补「相关：[[…]]」）都合得上，合上了照常提交（说明、作者用原来那次的）。这次的改动 main 上已经有了也算收下（不多一次空提交）。
 * 合不上就退回到 pick 之前，返回为什么（「此笔记已删除」）；title 是这一条的标题，原因里的文件就是它时不重复写名字
 */
async function pickOne(root: string, commit: string, title: string): Promise<string | null> {
  try {
    // 不按「整个文件夹挪走了」去猜：丢掉的那几条挪动会让 git 以为 剪藏/旅行/ 整个挪回了收件箱
    // 本机改工作区的一步：不限时（半路杀掉库就停在 cherry-pick 的一半）
    await git.git(root, ['-c', 'merge.directoryRenames=false', 'cherry-pick', commit], { timeoutMs: 0 })
    return null
  } catch (e) {
    if (!(e instanceof git.GitError)) throw e
    const files = (await git.git(root, ['diff', '--name-only', '--diff-filter=U', '-z'])).split('\0').filter(Boolean)
    if (!files.length) {
      if (/empty|nothing to commit/i.test(e.stderr + e.message)) {
        await git.git(root, ['cherry-pick', '--skip'], { timeoutMs: 0 }).catch(() => git.git(root, ['cherry-pick', '--abort'], { timeoutMs: 0 }))
        return null
      }
      await git.git(root, ['cherry-pick', '--abort'], { timeoutMs: 0 })
      throw e
    }
    const name = (f: string) => (titleOf(f) === title ? '此笔记' : `「${titleOf(f)}」`)
    const merged: [string, string][] = []
    let why: string | null = null
    for (const f of files) {
      const stage = (n: number) => git.git(root, ['show', `:${n}:${f}`]).catch(() => null)
      const [base, ours, theirs] = await Promise.all([stage(1), stage(2), stage(3)])
      if (ours === null) why = `${name(f)}已删除`
      else if (base === null) why = `已有同名笔记${name(f) === '此笔记' ? '' : name(f)}`
      else if (theirs === null) why = `${name(f)}之后已修改，无法合并`
      else {
        const m = merge3Fine(base, ours, theirs)
        if (m.conflict) why = `${name(f)}中同一处之后已修改`
        else merged.push([f, m.text])
      }
      if (why) break
    }
    if (why) {
      // 退回 pick 之前没成功：照实报（以前吞掉，库就停在 cherry-pick 的半路上）
      await git.git(root, ['cherry-pick', '--abort'], { timeoutMs: 0 })
      return why
    }
    for (const [f, text] of merged) await atomicWrite(join(root, f), text)
    await git.git(root, ['add', '--', ...files])
    if (!(await git.git(root, ['diff', '--cached', '--name-only'])).trim()) {
      await git.git(root, ['cherry-pick', '--skip'])
      return null
    }
    await git.git(root, ['commit', '-q', '-C', commit])
    return null
  }
}

/** 收下一条：和一组、全部收下走同一条路；合不上就退回，说是哪条、为什么 */
export async function takeItem(root: string, r: DreamReport, id: string): Promise<void> {
  const it = find(r, id)
  if (it.state !== 'pending') return
  await takeMany(root, r, [id])
  if (it.state === 'pending' && it.conflict) throw new Error(`「${it.title}」没收下：${it.conflict}。可以丢掉这条。`)
}

export async function dropItem(root: string, r: DreamReport, id: string): Promise<void> {
  const it = find(r, id)
  if (it.state !== 'pending') return
  it.state = 'dropped'
  await closeIfDone(root, r)
}

/**
 * 这一次收下、撤回挪了哪几篇：前后比每条的状态。待看 → 收下是 from → to，收下 → 待看（撤回）是 to → from。
 * 单条收下、一组、全部收下、撤回都从这里出，开着的那篇跟过去走同一条路
 */
export function movesOf(before: Map<string, DreamItem['state']>, items: DreamItem[]): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = []
  for (const it of items) {
    if (!it.move || !it.commit || it.move.from === it.move.to) continue
    const was = before.get(it.id)
    if (was === 'pending' && it.state === 'taken') out.push({ from: it.move.from, to: it.move.to })
    else if (was === 'taken' && it.state === 'pending') out.push({ from: it.move.to, to: it.move.from })
  }
  return out
}

/**
 * 这一次收下、撤回原地改了字的几篇（补双链、挪老图改链接……，没挪走的）：开着的那篇马上拿新字重载，
 * 不等文件监听报（机器忙时监听晚到，这期间存一下会把旧链接写回去，梦游改的那行进了冲突副本）。挪了的几篇 movesOf 管
 */
export function editsOf(before: Map<string, DreamItem['state']>, items: DreamItem[]): string[] {
  const moved = new Set(movesOf(before, items).flatMap((m) => [m.from, m.to]))
  const out = new Set<string>()
  for (const it of items) {
    if (!it.commit) continue
    const was = before.get(it.id)
    if (!((was === 'pending' && it.state === 'taken') || (was === 'taken' && it.state === 'pending'))) continue
    for (const p of [...it.files, ...(it.oldImages?.moves.map((m) => m.note) ?? [])]) if (p.toLowerCase().endsWith('.md') && !moved.has(p)) out.add(p)
  }
  return [...out]
}

/**
 * 设置里选了「改完直接收下」：梦游完把有提交的几条一次收下（只提醒的留着看），记下那次提交好在报告里一键撤回。
 * 合不上的那几条照常留着待看。返回那次提交号
 */
export async function autoTake(root: string, r: DreamReport): Promise<string | null> {
  const hash = await takeMany(
    root,
    r,
    r.items.filter((i) => i.commit && i.state === 'pending').map((i) => i.id),
  )
  if (hash) r.autoTaken = hash
  return hash
}

/** 剩下的全部收下：一次提交 */
export async function takeAll(root: string, r: DreamReport): Promise<string | null> {
  return takeMany(
    root,
    r,
    r.items.filter((i) => i.state === 'pending').map((i) => i.id),
  )
}

/**
 * 收下几条（一条、一组、预览条上的「收下这 N 处」、全部收下）：用户没提交的改动先提交，再按提交顺序一条条 cherry-pick；
 * 合不上的那条退回、记下为什么（item.conflict），留着待看，别的照收（第 6 轮：以前碰到一条冲突就一条都不收，也不说是哪条）。
 * 收下的几条合成一次提交进当前分支；只收下一条、又没重做过时保留那一条自己的提交（说明就是那一条的）。返回那次提交号
 */
export async function takeMany(root: string, r: DreamReport, ids: string[]): Promise<string | null> {
  const order = (r as DreamReportInternal).commitOrder ?? r.items.map((i) => i.id)
  const rank = (i: DreamItem) => (order.includes(i.id) ? order.indexOf(i.id) : order.length)
  const items = ids
    .map((id) => find(r, id))
    .filter((i) => i.state === 'pending')
    .sort((a, b) => rank(a) - rank(b))
  if (!items.length) return null
  try {
    const ok = items.filter((i) => !i.commit)
    const real = items.filter((i) => i.commit)
    let hash: string | null = null
    // 在提交队里收：这一串 cherry-pick、reset、提交之间别的提交插不进来；库停在同步的半路上就不收（ensureReady）
    if (real.length)
      hash = await git.withCommitLock(root, async (): Promise<string | null> => {
        await git.ensureReady(root)
        let hash: string | null = null
        const pending = await git.status(root)
        if (pending.length) await git.commitAll(root, git.describeChanges(pending))
        const start = await head(root)
        const restore = await keepTimes(root, real.flatMap((i) => (i.move ? [i.move] : [])))
        for (const it of real) {
          const before = await head(root)
          let why: string | null = null
          for (const c of [it.commit!, ...(it.redoCommits ?? [])]) if ((why = await pickOne(root, c, it.title))) break
          if (!why) {
            delete it.conflict
            // Wiki 链接链到的那一段：B 里还没有块编号（加它的那一条没收）就补上
            if (it.wiki?.blocks.length && (await head(root)) !== before) await ensureBlocks(root, it)
            // 链到词条页的一句：那个词条页多一节（task-k0v8u）
            if (it.target?.entry && (await head(root)) !== before) await entrySectionOnTake(root, it)
            ok.push(it)
            continue
          }
          // 重做过的那几个提交前面的已经进来了：一起退回
          if ((await head(root)) !== before) await git.git(root, ['reset', '-q', '--hard', before], { timeoutMs: 0 })
          it.conflict = why
        }
        const taken = ok.filter((i) => i.commit)
        if ((await head(root)) !== start) {
          if (taken.length > 1 || taken.some((i) => i.redoCommits?.length)) {
            const files = taken.filter((i) => i.group === 'file').length
            const message = files === taken.length ? `收下梦游的归类和重命名：${files} 处` : `收下梦游的整理：${taken.length} 处`
            await git.git(root, ['reset', '-q', '--soft', start])
            // 导入几百条后一次收下几百个提交，机器忙时 30 秒不够
            await git.git(root, ['commit', '-q', '-m', message], { timeoutMs: 5 * 60_000 })
          }
          hash = await head(root)
        }
        await restore()
        return hash
      })
    for (const i of ok) {
      i.state = 'taken'
      if (i.commit && hash) i.taken = hash
    }
    // 收下了词条：链回的那几条这时才出现（task-k0v8u）
    releaseHeld(r, ok)
    return hash
  } finally {
    await closeIfDone(root, r)
  }
}

export async function dropMany(root: string, r: DreamReport, ids: string[]): Promise<void> {
  for (const id of ids) {
    const it = find(r, id)
    if (it.state === 'pending') it.state = 'dropped'
  }
  await closeIfDone(root, r)
}

/**
 * 撤回：taken 是收下时那次提交，再做一次反向提交，这几条回到待看（分支删了也能再收下：提交还在）；
 * 不给 taken 是撤回丢掉，这几条回到待看。返回反向提交的提交号。
 */
export async function undo(root: string, r: DreamReport, ids: string[], taken?: string): Promise<string | null> {
  const items = ids.map((id) => find(r, id))
  let hash: string | null = null
  if (taken) {
    if (!items.every((i) => i.taken === taken || (i.state === 'taken' && !i.commit))) throw new Error('这几条不是那一次收下的')
    // 收下以后在开着的那篇里接着打的字（自动存了、还没提交）：先提交，和收下时一样，不然 git revert 嫌工作区不干净撤不回
    await git.commitPending(root)
    // 收下以后那篇在外面改了名、挪走或删了：撤回找不到它，直接说清楚（不去试 revert，那样报的是「同一处又改了」）
    const gone = await goneSince(root, taken, items)
    if (gone) throw new Error(gone)
    // 挪回收件箱也不算改过
    const restore = await keepTimes(root, items.flatMap((i) => (i.move ? [{ from: i.move.to, to: i.move.from }] : [])))
    // 撤回的说明用中文；同一行收下以后又打了字（图那一行后面接着写）按字合并，改的不是同一处就撤得回
    const subject = (await git.git(root, ['log', '-1', '--format=%s', taken])).trim()
    hash = await git
      .revert(root, taken, {
        message: subject.startsWith('梦游：') ? `撤销${subject}` : subject.startsWith('收下梦游的') ? `撤销${subject.slice(2)}` : `撤销梦游：${subject}`,
        resolve: (base, ours, theirs) => {
          const m = merge3Fine(base, ours, theirs)
          return m.conflict ? null : m.text
        },
        conflict: (files) =>
          `无法撤销：${[...new Set(files.map((f) => `「${titleOf(f)}」`))].join('、')}中此次修改过的地方之后又被修改，与撤销要改的是同一处。什么都没动；要改回去，在右竖条「历史」里点开这次收下，照着对比手动改。`,
      })
      .finally(restore)
  } else if (!items.every((i) => i.state === 'dropped')) throw new Error('这几条没丢掉')
  for (const i of items) {
    i.state = 'pending'
    delete i.taken
    // 冲突里编辑过的那句撤回了（那次提交连时间线一起 revert）
    if (i.clash) delete i.clash.fixed
  }
  // 撤回了词条：还没处理的链回收起来（task-k0v8u）
  hideHeld(r, items)
  return hash
}

/**
 * 收下时挪过去的那篇，后来在外面改了名、挪走或删了（访达、同步盘）：撤回要把它挪回收件箱，却找不到它。
 * 返回说给用户的那句（它现在叫什么、在哪）；都还在原处给 null
 */
async function goneSince(root: string, taken: string, items: DreamItem[]): Promise<string | null> {
  for (const i of items) {
    if (!i.move || (await exists(join(root, i.move.to)))) continue
    // git 按内容认改名：收下那次以后，挪过去的那个文件变成了哪个
    const parts = (await git.git(root, ['diff', '-M', '--name-status', '-z', taken, 'HEAD'])).split('\0')
    let now: string | null = null
    for (let k = 0; k < parts.length; k++) {
      if (/^[RC]\d*$/.test(parts[k]!)) {
        if (parts[k + 1] === i.move.to) now = parts[k + 2]!
        k += 2
      } else if (parts[k]) k += 1
    }
    // git 只认相似度过半的：收件箱的随手记很短，外面改名时顺手添两句就认不出了。
    // 再看那次以后新出现的文件里，有没有一篇把原来那篇的字几乎都留着（同内容或改名时加了几句）
    if (!now) now = await grewInto(root, taken, i.move.to)
    const was = titleOf(i.move.to)
    // 短到底栏一行放得下（960 宽）；怎么办交给提示后面的「在历史中查看」
    if (!now) return `无法撤销：「${was}」收下后已被删除，未做任何更改`
    // 最外层写库名（CN-106）
    const where = titleOf(now) === was ? `已移到${now.includes('/') ? now.slice(0, now.lastIndexOf('/')) : basename(root)}` : `已重命名为「${titleOf(now)}」`
    return `无法撤销：「${was}」收下后${where}，未做任何更改`
  }
  return null
}

/**
 * 收下那次以后新加的文件里，哪一篇是 gone 改了名、又改了字变来的。按内容认，两种都算：
 * - 原来那篇的每一行（去掉空行）八成以上原样还在它里面（改名时在后面添了几句）；
 * - 按字比，原来正文（去掉 front matter）的字八成以上还在、顺序不变（改名时顺手改了几个字、在句子中间插了一段）。
 *   收件箱的随手记只有一两行正文，改一个字整行就不算「原样还在」了（第 6 轮）。
 * 好几篇都像时取最像的那篇；都不像是 null
 */
async function grewInto(root: string, taken: string, gone: string): Promise<string | null> {
  const lines = (t: string) => t.split('\n').map((l) => l.trim()).filter(Boolean)
  const before = await git.git(root, ['show', `${taken}:${gone}`])
  const old = lines(before)
  if (!old.length) return null
  const added = (await git.git(root, ['diff', '--no-renames', '--diff-filter=A', '--name-only', '-z', taken, 'HEAD'])).split('\0').filter((p) => p && extname(p) === extname(gone))
  let best: { path: string; share: number } | null = null
  for (const p of added) {
    const text = await git.git(root, ['show', `HEAD:${p}`])
    const now = new Set(lines(text))
    const share = Math.max(old.filter((l) => now.has(l)).length / old.length, kept(body(before), body(text)))
    if (share >= 0.8 && (!best || share > best.share)) best = { path: p, share }
  }
  return best?.path ?? null
}

/** 去掉开头的 front matter（随手记的 created: 这几行，篇篇都差不多，不拿来比像不像） */
const body = (t: string) => t.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/\s+/g, '')

/** a 的字有几成按原来的顺序还在 b 里（最长公共子序列 ÷ a 的长度）；太长的不算（撤回认改名只看短笔记，长的 git 自己认得出） */
function kept(a: string, b: string): number {
  const x = [...a]
  const y = [...b]
  if (!x.length || x.length * y.length > 4_000_000) return 0
  let prev = new Array<number>(y.length + 1).fill(0)
  for (const c of x) {
    const cur = new Array<number>(y.length + 1).fill(0)
    for (let j = 1; j <= y.length; j++) cur[j] = c === y[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, cur[j - 1]!)
    prev = cur
  }
  return prev[y.length]! / x.length
}

/** 分支和临时检出删了（都处理完以后又撤回）：按最后一次提交重新建出来，好接着重做 */
async function ensureOpen(root: string, r: DreamReportInternal, scratch: string): Promise<string> {
  if (!r.closed && r.worktree && (await exists(r.worktree))) return r.worktree
  if (!r.tip) throw new Error('这份报告太旧了，重做不了；再梦游一次')
  if (!(await branchExists(root, r.branch))) await git.git(root, ['branch', r.branch, r.tip])
  await mkdir(scratch, { recursive: true })
  const wt = await mkdtemp(join(scratch, 'dream-'))
  await git.git(root, ['worktree', 'add', '-q', wt, r.branch])
  r.worktree = wt
  r.closed = false
  return wt
}

/**
 * 跟 AI 说哪里不对：在梦游分支上按这句话重做这几条归类和改名，每条变了的是分支上一次新提交；
 * 他说留在收件箱的那条挪回去、算丢掉。返回变了几条。
 */
export async function redo(root: string, r: DreamReportInternal, ids: string[], feedback: string, ask: Ask, scratch: string): Promise<number> {
  const text = feedback.replace(/\s+/g, ' ').trim().slice(0, 500)
  if (!text) throw new Error('先说一句哪里不对')
  const items = ids.map((id) => find(r, id)).filter((i) => i.group === 'file' && i.state === 'pending' && i.move)
  if (!items.length) throw new Error('这几条没有能重做的（收下或丢掉的不重做）')
  const wt = await ensureOpen(root, r, scratch)
  const files = (await git.git(wt, ['ls-files', '-z'])).split('\0').filter(Boolean)
  const current = items.map((i) => ({ path: i.move!.from, folder: dirname(i.move!.to), name: titleOf(i.move!.to), why: i.why }))
  // 去处照梦游那晚的分法（旧报告没存：照收件箱的推断）
  const rows = r.roleRows ?? (await rolesAt(wt, files, new Map())).rows
  const places = placesOf(files, rows)
  const reply = await ask(dreamSystem(), redoPrompt(text, current, places))
  const plans = parsePlan(reply, current.map((c) => c.path), { places, stay: true })
  let changed = 0
  for (const plan of plans) {
    const it = items.find((i) => i.move!.from === plan.path)!
    const target = plan.folder === dirname(it.move!.from) ? it.move!.from : targetOf(plan)
    if (target === it.move!.to) continue
    const moved = await moveOnBranch(wt, it.move!.to, target)
    const c = await commitChecked(wt, `梦游：按你说的重做「${titleOf(plan.path)}」`, moved.ok)
    it.redoCommits = [...(it.redoCommits ?? []), c]
    it.move = { from: it.move!.from, to: moved.to }
    // 重做以后正文改了的照最后一次算（挪回收件箱、换了名都重算）
    if (moved.self || moved.others) it.edits = { self: moved.self, others: moved.others }
    else delete it.edits
    it.files = [it.move.from, moved.to]
    it.changes = [{ path: moved.to, text: `按你的要求移到 ${dirname(moved.to) === '.' ? basename(root) : dirname(moved.to)}` }]
    it.redo = text
    it.why = `你说「${text}」，${plan.why || '按你说的重做了'}`
    if (moved.to === it.move.from) {
      it.state = 'dropped'
      it.sub = '按你说的留在收件箱'
    } else {
      it.title = titleOf(moved.to)
      it.sub = `从收件箱移来 · 原名「${titleOf(it.move.from)}」`
    }
    changed++
  }
  r.tip = await head(wt)
  await closeIfDone(root, r)
  return changed
}

/**
 * 梦游对照里自己改一条归类和改名的去处（偏好「梦游挪去处可选高亮」）：folder 换文件夹（'' 是库最外层）、name 换新名字（不带扩展名），
 * 不给的那样照旧。在梦游分支上从现在的去处挪过去，一次新提交（同重做，收下时跟在后面一起合进来），提到它的 [[旧名]] 跟着换。
 * 第一次改时记下梦游原来的建议（picked）。名字重了照挪动的老规矩加序号，clash 告诉界面说一声。
 */
export async function retarget(root: string, r: DreamReportInternal, id: string, want: { folder?: string; name?: string }, scratch: string): Promise<{ to: string; clash: boolean }> {
  const it = find(r, id)
  if (it.group !== 'file' || !it.move || !it.commit) throw new Error('此条不是移动或重命名')
  if (it.state !== 'pending') throw new Error('已收下或丢掉的不能更改去处；请先撤销')
  const cur = it.move.to
  const ext = extname(cur)
  const curDir = dirname(cur) === '.' ? '' : dirname(cur)
  const folder = (want.folder ?? curDir).replace(/^\/+|\/+$/g, '')
  const name = (want.name ?? titleOf(cur)).trim().replace(/\.md$/i, '').trim()
  if (!name) throw new Error('名字不能是空的')
  if (/[/\\:]/.test(name) || name.startsWith('.')) throw new Error('名字里不能有 / \\ : ，也不能用 . 开头')
  if (folder.split('/').some((p) => p === '..' || p.startsWith('.'))) throw new Error('不能保存到此文件夹')
  const target = (folder ? `${folder}/` : '') + name + ext
  if (target === cur) return { to: cur, clash: false }
  if (target === it.move.from) throw new Error('这就是它当前的位置；不想移动就点「不要」')
  const wt = await ensureOpen(root, r, scratch)
  const moved = await moveOnBranch(wt, cur, target)
  const was = titleOf(it.move.from)
  const now = titleOf(moved.to)
  const toDir = dirname(moved.to) === '.' ? '' : dirname(moved.to)
  const fromDir = dirname(it.move.from) === '.' ? '' : dirname(it.move.from)
  const stays = toDir === fromDir
  const where = toDir || basename(root)
  const c = await commitChecked(wt, stays ? `梦游：你把「${was}」的新名字改成「${now}」` : `梦游：你把「${was}」的去处改成 ${where}${now !== was ? `，名字「${now}」` : ''}`, moved.ok)
  if (!it.picked) it.picked = { to: cur, why: it.why }
  it.redoCommits = [...(it.redoCommits ?? []), c]
  it.move = { from: it.move.from, to: moved.to }
  // 前后几次加起来：哪一次改了正文都算
  const self = !!it.edits?.self || moved.self
  const others = Math.max(it.edits?.others ?? 0, moved.others)
  if (self || others) it.edits = { self, others }
  it.files = [it.move.from, moved.to]
  const renamed = now !== was
  it.changes = [{ path: moved.to, text: stays ? `重命名为「${now}」` : `从 ${fromDir || basename(root)} 移到 ${where}${renamed ? `，重命名为「${now}」` : ''}` }]
  it.title = now
  it.sub = it.sub.startsWith('移到 ') ? `移到 ${where}/` : stays ? `重命名 · 原名「${was}」` : `从收件箱移来 · 原名「${was}」`
  it.why = `${it.picked.why}${/[。；]$/.test(it.picked.why) ? '' : '。'}你改成${stays ? `叫「${now}」` : `移到「${where}」${renamed ? `、叫「${now}」` : ''}`}，收下后按此移动。`
  r.tip = await head(wt)
  return { to: moved.to, clash: moved.to !== target }
}

/** 在梦游分支上把 cur 挪到 target（名字重了加序号），md 里的标题和相对链接跟着改，别的笔记里的 [[旧名]] 换成新名 */
async function moveOnBranch(wt: string, cur: string, target: string): Promise<{ to: string; ok: Set<string>; self: boolean; others: number }> {
  const ext = /\.[^./]+$/.exec(target)?.[0] ?? ''
  const stem = target.slice(0, target.length - ext.length)
  let to = target
  for (let n = 2; to !== cur && (await exists(join(wt, to))); n++) to = `${stem} ${n}${ext}`
  const ok = new Set([cur, to])
  /** 正文真改了的：挪的这篇自己（标题、相对链接）、别的笔记里换了 [[旧名]] 的几篇 */
  let self = false
  let others = 0
  if (to === cur) return { to, ok, self, others }
  await mkdir(dirname(join(wt, to)), { recursive: true })
  await git.git(wt, ['mv', '--', cur, to])
  if (to.endsWith('.md')) {
    const { text, meta } = decodeNote(await readFile(join(wt, to)))
    const next = movedText(text, cur, to)
    if (next !== text && !meta.readOnly) {
      await atomicWrite(join(wt, to), encodeNote(next, meta))
      await git.git(wt, ['add', '--', to])
      self = true
    }
  }
  const oldName = titleOf(cur)
  const newName = titleOf(to)
  if (oldName !== newName) {
    // 只看提到 [[旧名 的那几篇（导入几百条时一篇篇全读太慢）
    const mentions = await git.git(wt, ['grep', '-l', '-z', '-F', '-e', `[[${oldName}`, '--', '*.md']).catch((e) => {
      if (e instanceof git.GitError) return ''
      throw e
    })
    for (const f of mentions.split('\0').filter(Boolean)) {
      if (f === to) continue
      const { text, meta } = decodeNote(await readFile(join(wt, f)))
      const next = relinkText(text, oldName, newName)
      if (next === text || meta.readOnly) continue
      // 别处的笔记只许多出换名的双链：上面就是这么算出来的，所以放行
      await atomicWrite(join(wt, f), encodeNote(next, meta))
      await git.git(wt, ['add', '--', f])
      ok.add(f)
      others++
    }
  }
  return { to, ok, self, others }
}

/** 一条归类和改名：挪好、提交，返回报告里那一条。去处还在原来的文件夹里就是只改名（设置里关了归类挪动） */
async function fileOne(wt: string, plan: FilePlan, texts: Map<string, string>, allowed: (p: string) => boolean): Promise<Omit<DreamItem, 'id' | 'group' | 'state'>> {
  const moved = await moveOnBranch(wt, plan.path, targetOf(plan))
  const renamed = titleOf(moved.to) !== titleOf(plan.path)
  const stays = dirname(moved.to) === dirname(plan.path)
  const was = titleOf(plan.path)
  const now = titleOf(moved.to)
  const c = await commitChecked(wt, stays ? `梦游：「${was}」重命名为「${now}」` : `梦游：「${was}」移到 ${plan.folder}${renamed ? `，重命名为「${now}」` : ''}`, moved.ok, allowed)
  const t = texts.get(plan.path)
  // task-k0v8u：你的原句是开头第一行正文；AI 的一句（没给照 why）
  const lines = (t ?? '').split('\n')
  const first = t === undefined ? -1 : firstBodyLine(lines, bodyStart(t))
  return {
    title: now,
    ...(plan.say || plan.why ? { say: plan.say || plan.why } : {}),
    ...(first >= 0 ? { own: lineAt(plan.path, lines, first) } : {}),
    // 新建的那一层标出来（课程、项目下面新开一门课、一个项目）
    sub: stays ? `重命名 · 原名「${was}」` : `从收件箱移来 · 原名「${was}」${plan.fresh ? ' · 新建文件夹' : ''}`,
    why: (plan.why || (stays ? 'AI 读了内容，起了个一看就懂的名字' : t ? `AI 读了内容，移到「${plan.folder}」` : `按文件名移到「${plan.folder}」`)),
    commit: c,
    files: [plan.path, moved.to],
    move: { from: plan.path, to: moved.to },
    ...(moved.self || moved.others ? { edits: { self: moved.self, others: moved.others } } : {}),
    changes: [{ path: moved.to, text: stays ? `重命名为「${now}」` : `从 收件箱 移到 ${plan.folder}${renamed ? `，重命名为「${now}」` : ''}` }],
  }
}

/**
 * 同一个视频散在几篇笔记里（CN-80）：按文档里的视频卡、时刻、问答（video=<站>:<号>）和属性「视频: <网址>」认；
 * 字幕全文（素材/视频/）和软件汇总的（视频里的疑惑）不算。两篇以上才给。
 */
export function sameVideoNotes(texts: Map<string, string>): { key: string; title: string; files: string[] }[] {
  const byKey = new Map<string, { title: string; files: string[] }>()
  for (const [path, text] of texts) {
    if (path.startsWith(VIDEO_FOLDER + '/') || isAutoSummary(text)) continue
    const keys = new Set([...text.matchAll(/<!--\s*(?:video|moment|moment-ask)\s+video=(\S+)/g)].map((m) => m[1]!))
    const own = videoAt(readProps(text).find((p) => p.key === '视频')?.value)
    if (own) keys.add(own.key)
    for (const k of keys) {
      const g = byKey.get(k) ?? { title: '', files: [] }
      g.files.push(path)
      if (!g.title) g.title = /\[▶ [\d:]+ · (.+)\]\(/.exec(text)?.[1] ?? ''
      byKey.set(k, g)
    }
  }
  return [...byKey]
    .filter(([, g]) => g.files.length >= 2)
    .map(([key, g]) => ({ key, title: g.title || key, files: g.files.sort() }))
}

/**
 * 补双链不提的一对（task-h7oy8，按文件夹角色定）：两篇都是日记、周记（隔天的日记像，是因为模板和每天抄的清单，不是讲同一件事）；
 * 那篇是模板、附件、说明（不是给人读的正文）
 */
export function skipPair(a: Role | null, b: Role | null): boolean {
  const diary = (r: Role | null) => r === 'journal' || r === 'weekly'
  return (diary(a) && diary(b)) || b === 'meta' || b === 'attach'
}
