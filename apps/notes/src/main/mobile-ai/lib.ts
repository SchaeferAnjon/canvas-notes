/**
 * 手机交给 Mac 跑的整个库的命令（iPad 补齐清单 41，task-y4jsc）：整理收件箱、写这周的周记、写成文章、找重复、现在梦游。
 * 手机读不了整个库、跑不了命令行引擎，打了这几条就交给开着的 Mac（POST /v1/ask，kind 'lib'，text 是命令名），
 * 跑法和 Mac 右栏 AI 打这几条一样（renderer/AiPanel.tsx 的 tidyInbox、dreamNow、findDuplicates、写成文章，commands/run.ts 的 runWeek），
 * 话、归法、提示词、草稿放哪用同一份（shared/filing.ts、shared/cmd-run.ts、shared/cmd-lib.ts）。
 * 要改文件的先在手机上点头（AskIO.confirm，同手机全能模式那一套「等你点头」），点了才写、一次提交，手机上能撤回（changed 那一帧的提交号）：
 *   整理收件箱「同意，移过去」、写这周的周记「收下」（Mac 上这两条也是先给你看、点了才动）；
 *   写成文章照 Mac 直接新建草稿（Mac 上也不问），提交号给手机，能撤回；
 *   现在梦游的改动照旧在梦游分支上，收不收在 Mac 的梦游报告里；找重复只列出来。
 * 用到的东西从外面给（LibDeps）：真 Mac 在 index.ts 接上，测试用的假 Mac（fake-mac.ts）给假的 AI 和提交，跑的是这同一份。不碰 Electron。
 */
import type { AiChange, AiCommitFailed, CommitInfo, DreamReport, DuplicatePair } from '../../shared/api'
import { articlePrompt, draftPath, draftText, dreamSummary, GROUPS } from '../../shared/cmd-lib'
import { mergeWeek, type WeekInfo, weekNote, weekPath, weekPrompt } from '../../shared/cmd-run'
import { inboxEntry, planInBatches, placesOf } from '../../shared/filing'
import { INBOX, titleOf } from '../../shared/layout'
import type { RoleRow } from '../../shared/vault-roles'
import type { MobileAsk } from './prompt'
import type { AskIO } from './server'

/** 手机能交给 Mac 跑的几条（「在吗」里报给手机，手机只列这几条；旧的 Mac 不报，手机上变灰写「Mac 上的画布笔记版本过旧」） */
// 不翻：交给 AI 的命令名（shared/ai-cmds.ts 的 BUILTINS 的身份）
export const LIB_CMDS = ['整理收件箱', '写这周的周记', '写成文章', '找重复', '现在梦游'] as const
export type LibCmd = (typeof LIB_CMDS)[number]
export const isLibCmd = (s: unknown): s is LibCmd => typeof s === 'string' && (LIB_CMDS as readonly string[]).includes(s)

export interface LibDeps {
  /** 库里所有笔记（相对路径） */
  notes(): Promise<string[]>
  read(path: string): Promise<string>
  /** 问一次 AI（和 Mac 右栏 / 命令同一家），答完的整段 */
  ask(prompt: string, signal: AbortSignal): Promise<string>
  /** 这个库怎么分（设置 › 梦游，整理收件箱照它的去处） */
  roles(): Promise<RoleRow[]>
  /** 写、挪、一次提交（和右栏 AI 的 ai:change 同一套）；提交号给手机撤回 */
  apply(change: AiChange): Promise<CommitInfo | AiCommitFailed | null>
  dream(): Promise<DreamReport>
  duplicates(signal: AbortSignal): Promise<DuplicatePair[]>
  week(): Promise<WeekInfo>
}

/** 跑完改了的：提交号（撤回认它）和几个文件 */
export interface LibDone {
  commit?: string
}

type Say = (text: string) => void

/** 手机上「等你点头」那一步：点了「不要」、两分钟没回都当不要 */
async function agree(io: AskIO, id: string, label: string, yes: string): Promise<boolean> {
  const ok = await io.confirm({ id, label: `等你点头：${label}`, yes })
  io.step({ id, label, status: ok ? 'ok' : 'err', ...(ok ? {} : { detail: '没点头' }) })
  return ok
}

/** 写好、提交好，告诉手机改了哪几个、提交号（能撤回）；提交没成照实说 */
async function commit(deps: LibDeps, io: AskIO, change: AiChange, kinds: Record<string, string>): Promise<string | undefined> {
  const r = await deps.apply(change)
  const files = Object.entries(kinds).map(([path, kind]) => ({ path, kind }))
  if (r && 'failed' in r) {
    io.changed({ commit: null, files, failed: r.failed })
    return undefined
  }
  io.changed({ commit: r?.hash ?? null, files })
  return r?.hash
}

const bullet = (s: string) => `- ${s}`

/** 跑一条；回答的字一段段交给 say。抛错就是这一问出错（手机上那一条写原因） */
export async function runLib(q: MobileAsk, say: Say, signal: AbortSignal, io: AskIO, deps: LibDeps): Promise<LibDone> {
  const name = q.text.trim()
  if (!isLibCmd(name)) throw new Error(`Mac 上没有「/${name}」`)
  const step = (id: string, label: string) => io.step({ id, label, status: 'ok' })

  if (name === '找重复') {
    io.step({ id: 'dup', label: '正在查找重复', status: 'run' })
    const pairs = await deps.duplicates(signal)
    io.step({ id: 'dup', label: `比较了库中的笔记`, status: 'ok' })
    if (!pairs.length) return say('没找到重复的。'), {}
    say([`找到 ${pairs.length} 对可能重复的内容，相似度高的在前：`, '', ...pairs.slice(0, 50).map((p) => bullet(`[[${titleOf(p.a)}]] · [[${titleOf(p.b)}]] · ${Math.round(p.score * 100)}%${p.why ? ` · ${p.why}` : ''}`)), ...(pairs.length > 50 ? ['', `另有 ${pairs.length - 50} 对，在 Mac 上查看全部。`] : [])].join('\n'))
    return {}
  }

  if (name === '现在梦游') {
    io.step({ id: 'dream', label: '正在梦游', status: 'run' })
    const report = await deps.dream()
    io.step({ id: 'dream', label: '梦游完成', status: 'ok' })
    say(dreamSummary(report, GROUPS).text)
    return {}
  }

  if (name === '整理收件箱') {
    const all = await deps.notes()
    const inbox = all.filter((p) => p.startsWith(INBOX + '/') && p.toLowerCase().endsWith('.md'))
    if (!inbox.length) return say('收件箱是空的，没有要整理的。'), {}
    const entries = await Promise.all(inbox.map(async (p) => inboxEntry(p, await deps.read(p))))
    step('read', `读了收件箱 ${inbox.length} 条`)
    const notes: string[] = []
    let failed: unknown = null
    const ask = async (prompt: string) => {
      if (failed) throw failed
      try {
        return await deps.ask(prompt, signal)
      } catch (e) {
        failed = e
        throw e
      }
    }
    const plans = await planInBatches(entries, placesOf(all, await deps.roles()), ask, (n) => notes.push(n), 'move', { parallel: 1 })
    if (failed) throw failed
    if (!plans.length && notes.length) throw new Error(notes.join('\n'))
    const stay = inbox.length - plans.length
    if (!plans.length) return say('这几条都没把握放哪，先留在收件箱。'), {}
    const moves = plans.map((p) => ({ path: p.path, to: p.folder }))
    say([`将 ${plans.length} 条移到以下位置${stay ? `，${stay} 条拿不准留在收件箱` : ''}：`, ...(notes.length ? ['', ...notes] : []), '', ...moves.map((m) => bullet(`《${titleOf(m.path)}》→ ${m.to}`))].join('\n'))
    if (!(await agree(io, 'move', `移动 ${moves.length} 条`, '同意，移过去'))) return say('\n\n已取消，收件箱没动。'), {}
    const kinds: Record<string, string> = {}
    for (const m of moves) kinds[`${m.to}/${m.path.split('/').pop()}`] = '移动'
    const hash = await commit(deps, io, { message: `/整理收件箱 · ${moves.length} 条`, moves: moves.map((m) => ({ from: m.path, toFolder: m.to })) }, kinds)
    say(`\n\n已移动 ${moves.length} 条`)
    return hash ? { commit: hash } : {}
  }

  if (name === '写这周的周记') {
    const w = await deps.week()
    const books = w.books.filter((b) => b.kind === 'book').length
    const pdfs = w.books.length - books
    step('read', `读了这周改过的 ${w.notes.length} 篇笔记${books ? `、${books} 本书的新划线` : ''}${pdfs ? `、${pdfs} 份 PDF 中提问过的` : ''}${w.had !== null ? '和这周已经写的周记' : ''}`)
    const body = await deps.ask(weekPrompt(w, w.had), signal)
    if (!body.trim()) throw new Error('AI 这次没写出来。再试一次。')
    const path = weekPath(w.week)
    const title = `${w.week} 周记`
    const after = w.had === null ? weekNote(w, body) : mergeWeek(w.had, body)
    if (w.had !== null && after === w.had) return say(`这周的「${title}」里已全部写到，没有要添加的。`), {}
    say([w.had === null ? `将新建「${title}」：` : `这周已经有「${title}」：新的事并进那一篇，原来写的一个字不动。`, '', body.trim()].join('\n'))
    if (!(await agree(io, 'week', w.had === null ? `新建「${title}」` : `并进「${title}」`, '收下'))) return say('\n\n已取消，没有写入。'), {}
    const hash = await commit(deps, io, { message: `/写这周的周记 · ${w.week}`, writes: [{ path, text: after, ...(w.had === null ? { create: true } : {}) }] }, { [path]: w.had === null ? '新' : '改' })
    say(`\n\n已写入「${title}」`)
    return hash ? { commit: hash } : {}
  }

  // 写成文章：手机上开着的那块白板（或那一篇）
  const at = q.source && q.source.kind === 'note' ? q.source.path : null
  if (!at) throw new Error('先打开一块白板或一篇笔记')
  // 手机带来的是它屏幕上那一份（还没同步过来的改动也在），没带再读 Mac 这边的
  const text = q.source?.kind === 'note' && q.source.text ? q.source.text : await deps.read(at)
  step('read', `读了 ${at}`)
  const article = await deps.ask(articlePrompt(at, text), signal)
  if (!/^#{1,6}\s+\S/m.test(article)) throw new Error('AI 本次未写成文章，未新建任何文件。')
  const want = draftPath(at)
  const r = await deps.apply({ message: `/写成文章 · ${titleOf(at)}`, writes: [{ path: want, text: draftText(at, article), create: true }] })
  if (r && 'failed' in r) {
    io.changed({ commit: null, files: [{ path: want, kind: '新' }], failed: r.failed })
    return {}
  }
  const path = r?.files?.find((f) => f.path.endsWith('.md'))?.path ?? want
  io.changed({ commit: r?.hash ?? null, files: [{ path, kind: '新' }] })
  const words = article.replace(/\s/g, '').length
  say(`已新建《${titleOf(path)}》，约 ${words} 字。\n\n${article.split('\n').filter((l) => l.trim() && !l.startsWith('#')).slice(0, 3).join('\n')}`)
  return r?.hash ? { commit: r.hash } : {}
}
