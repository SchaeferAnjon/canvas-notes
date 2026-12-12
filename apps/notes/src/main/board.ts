/**
 * 白板（2026-11-21 方向 A「一份文字两种看法」）主进程这边：
 * - 旧白板（用注释存列的）第一次打开时一次转成「## 列名」写法，单独一次提交；撤回 = 文件回到转之前一个字节不差，
 *   这块白板记进 `.canvas-notes/白板旧写法.json`，以后不再自动转（还用以前的自由白板看），「⋯」里能再转；
 * - 「AI 总结的」卡还是一段普通的字的（task-5yp97 以前存的），第一次打开时一次写成 `> [!ai] AI 总结` 提示块（能选一句开旁支），
 *   单独一次提交；撤回同上，记进 `.canvas-notes/总结卡旧写法.json`，以后不再自动改；
 * - 旧写法的旁支（「#### 旁支：…」一节，task-f4tbd 12-12）：打开时先问，用户点了才一次改成挂在回答下面的 [!side] 块（@cn/format 的
 *   migrateOldSides），单独一次提交；撤销同上（点过「不改」、撤销过的记在本机，渲染进程那边，不写进库）。
 *   这三样都是「一篇改一次写法、单独一次提交、撤销回到一个字节不差」，共用 rewrite / restore 两段
 * - 工具板「数据库」：库里已有的数据库（```base 块的数据源文件夹）、各有几条；
 * - 白板上一次改两篇（卡拖进另一个标签里的文档）：一次提交、能撤回。
 */
import * as git from '@cn/git'
import { baseFoldersIn, convertBoard, convertSummaryCards, migrateOldSides, needsConvert, needsSideMigrate, needsSummaryConvert } from '@cn/format'
import { ipcMain } from 'electron'
import { readFile } from 'node:fs/promises'
import type { BoardBase, BoardConverted, SidesMigrated, SummaryConverted } from '../shared/api'
import { commitErrorText } from '../shared/git-errors'
import { titleOf } from '../shared/layout'
import type { Vault } from './vault'
import { recheckCommit } from './git-retry'
import { writeQueued } from '@cn/atomic'

export const KEEP_OLD_FILE = '.canvas-notes/白板旧写法.json'
/** 撤回过「AI 总结的」卡改写法的那几篇：以后打开不再自动改（task-5yp97） */
export const KEEP_SUMMARY_FILE = '.canvas-notes/总结卡旧写法.json'

async function readKeep(v: Vault, file = KEEP_OLD_FILE, key = '白板'): Promise<string[]> {
  try {
    const j = JSON.parse(await readFile(v.abs(file), 'utf8')) as Record<string, unknown>
    const list = j[key]
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
  } catch (e) {
    // 没有文件是没撤回过；文件坏了（手改、合并冲突）当没撤回过
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return []
    throw e
  }
}

async function writeKeep(v: Vault, list: string[], file = KEEP_OLD_FILE, key = '白板'): Promise<void> {
  await writeQueued(v.abs(file), JSON.stringify({ 版本: 1, [key]: [...new Set(list)].sort() }, null, 2) + '\n', { mkdir: true })
}

async function commit(v: Vault, paths: string[], message: string): Promise<string | null> {
  try {
    return await git.commitPaths(v.root, paths, message)
  } catch (e) {
    if (e instanceof git.GitError) throw new Error(commitErrorText(e.message))
    throw e
  }
}

/**
 * 一篇改一次写法（白板分列、总结卡、旧旁支共用）：写回（读完到写之间别处改过就不写，返回 null）；写成了再做 also（改名单），
 * 连同它的文件单独一次提交。改好了、写进文件了，只是没提交上（锁文件、没署名）：照样用新写法，提交没成功的原因交回去说一句，改动留着下次提交带上
 */
async function rewrite(v: Vault, rel: string, old: string, text: string, message: string, also?: { path: string; run: () => Promise<void> }): Promise<{ hash: string | null; commitError?: string } | null> {
  const w = await v.write(rel, text, old)
  if (!w.ok) return null
  if (also) await also.run()
  try {
    return { hash: await git.commitPaths(v.root, also ? [rel, also.path] : [rel], message) }
  } catch (e) {
    if (!(e instanceof git.GitError)) throw e
    return { hash: null, commitError: commitErrorText(e.message) }
  }
}

/**
 * 撤销改写法：文件回到改之前（一个字节不差），一次提交（keep 给了时这一篇记进那份名单，一起提交）。
 * 改完以后又改过（磁盘上不是改好的那份）就不撤，说清楚 busy 那一句
 */
async function restore(v: Vault, rel: string, old: string, converted: string, message: string, busy: string, keep?: { file: string; key: string }): Promise<string | null> {
  const w = await v.write(rel, old, converted)
  if (!w.ok) throw new Error(busy)
  if (keep) await writeKeep(v, [...(await readKeep(v, keep.file, keep.key)), rel], keep.file, keep.key)
  return commit(v, keep ? [rel, keep.file] : [rel], message)
}

/**
 * 打开一块白板：还是旧写法就一次转好、写回、提交。没什么要转的、用户撤回过（还要旧写法）的返回 null；
 * force：「⋯」里「改成按「##」分列的写法」，撤回过的也转，并从旧写法名单里拿掉
 */
export async function convertOnOpen(v: Vault, rel: string, force = false): Promise<BoardConverted | null> {
  const { text: old, readOnly } = await v.read(rel)
  if (readOnly || !needsConvert(old)) return null
  const keep = await readKeep(v)
  if (keep.includes(rel) && !force) return null
  const r = convertBoard(old)
  if (r.text === old) return null
  const also = keep.includes(rel) ? { path: KEEP_OLD_FILE, run: () => writeKeep(v, keep.filter((p) => p !== rel)) } : undefined
  const c = await rewrite(v, rel, old, r.text, `白板改成按「##」分列：${titleOf(rel)}`, also)
  // 读完到写之间别处改过：这次不转，下次打开再说
  if (!c) return null
  return { text: r.text, old, columns: r.columns, cards: r.cards, ...c }
}

/**
 * 撤回转写法：文件回到转之前（一个字节不差），记进旧写法名单，一次提交。
 * 转完以后这块白板又改过就不撤，说清楚
 */
export async function keepOld(v: Vault, rel: string, old: string, converted: string): Promise<string | null> {
  return restore(v, rel, old, converted, `撤销：白板改成按「##」分列：${titleOf(rel)}`, `《${titleOf(rel)}》转换后又被修改，无法撤销；旧版本可在历史中搜索「白板改成按「##」分列」那一次`, { file: KEEP_OLD_FILE, key: '白板' })
}

/**
 * 打开一篇：还有以前写法的「AI 总结的」卡（编号行后面一段普通的字）就一次写成 AI 总结块、写回、单独一次提交（task-5yp97）。
 * 没什么要改、用户撤回过的返回 null。打开再保存不变那条规矩照旧：这是一次有意的改写，只做一次，转完再打开不再动
 */
export async function convertSummaryOnOpen(v: Vault, rel: string): Promise<SummaryConverted | null> {
  const { text: old, readOnly } = await v.read(rel)
  if (readOnly || !needsSummaryConvert(old)) return null
  if ((await readKeep(v, KEEP_SUMMARY_FILE, '文件')).includes(rel)) return null
  const r = convertSummaryCards(old)
  if (r.text === old) return null
  const c = await rewrite(v, rel, old, r.text, `AI 总结卡改成提示块写法：${titleOf(rel)}`)
  // 读完到写之间别处改过：这次不改，下次打开再说
  if (!c) return null
  return { text: r.text, old, cards: r.cards, ...c }
}

/** 撤回总结卡改写法：文件回到改之前（一个字节不差），记进名单以后不再自动改，一次提交；改完以后又改过就不撤，说清楚 */
export async function keepOldSummary(v: Vault, rel: string, old: string, converted: string): Promise<string | null> {
  return restore(v, rel, old, converted, `撤销：AI 总结卡改成提示块写法：${titleOf(rel)}`, `《${titleOf(rel)}》修改后又被修改，无法撤销；以前的版本可在历史中搜索「AI 总结卡改成提示块写法」那一次`, { file: KEEP_SUMMARY_FILE, key: '文件' })
}

/** 旧旁支改成新写法那次提交的说明（第一行在历史里列出来；撤销那次照它加「撤销：」） */
// 不翻：提交说明
const sidesSubject = (rel: string) => `旧旁支改成新写法：${titleOf(rel)}`

/**
 * 用户点了「改成新写法」：这一篇里旧写法的旁支（「#### 旁支：…」一节）一次改成挂在被问那条回答下面的 [!side] 块，写回、单独一次提交。
 * 没有能改的、只读、读完到写之间别处改过的返回 null
 */
export async function migrateSides(v: Vault, rel: string): Promise<SidesMigrated | null> {
  const { text: old, readOnly } = await v.read(rel)
  if (readOnly || !needsSideMigrate(old)) return null
  const r = migrateOldSides(old)
  if (!r.n) return null
  // 不翻：提交说明
  const body = [
    `${r.n} 节「#### 旁支：…」改成挂在被问那条回答下面的旁支块（> [!side]），和新记的旁支一个写法。`,
    '问题、被问那一句、回答原文、链回 AI 对话的链接照原样搬；回答头上的模型写在链接字后面。',
    ...(r.left ? [`另有 ${r.left} 节新写法放不下（带框的图、引用材料，或找不到挂在哪条回答下面），保持原样。`] : []),
  ].join('\n')
  const c = await rewrite(v, rel, old, r.text, `${sidesSubject(rel)}（${r.n} 条）\n\n${body}`)
  if (!c) return null
  return { text: r.text, old, n: r.n, ...c }
}

/** 撤销旧旁支改写法：文件回到改之前（一个字节不差），一次提交；改完以后又改过就不撤，说清楚 */
export async function restoreSides(v: Vault, rel: string, old: string, converted: string): Promise<string | null> {
  return restore(v, rel, old, converted, `撤销：${sidesSubject(rel)}`, `《${titleOf(rel)}》修改后又被修改，无法撤销；以前的版本可在历史中搜索「旧旁支改成新写法」那一次`)
}

/** 库里的数据库：数据源文件夹、名字、几条、第一个写着它的 ```base 块（放到白板上照它的列） */
export async function listBases(v: Vault): Promise<BoardBase[]> {
  const texts = await v.texts()
  const found = new Map<string, { src: string; at: string }>()
  for (const [path, text] of texts) {
    if (!text.includes('```base')) continue
    for (const m of text.matchAll(/^```base[^\n]*\n([\s\S]*?)^```/gm)) {
      for (const folder of baseFoldersIn('```base\n' + m[1] + '```')) if (!found.has(folder)) found.set(folder, { src: m[1]!.replace(/\n$/, ''), at: path })
    }
  }
  const out: BoardBase[] = []
  for (const [folder, f] of found) {
    const count = [...texts.keys()].filter((p) => p.startsWith(folder + '/') && !p.slice(folder.length + 1).includes('/')).length
    out.push({ folder, name: folder.split('/').pop()!, count, src: f.src, from: f.at })
  }
  return out.sort((a, b) => a.folder.localeCompare(b.folder, 'zh'))
}

export function registerBoard(vault: () => Vault, changed: () => void) {
  ipcMain.handle('board:convert', async (_e, path: unknown, force: unknown) => {
    if (typeof path !== 'string') throw new Error('白板路径不对')
    const r = await convertOnOpen(vault(), path, force === true)
    if (r) changed()
    return r
  })
  ipcMain.handle('board:keepOld', async (_e, path: unknown, old: unknown, converted: unknown) => {
    if (typeof path !== 'string' || typeof old !== 'string' || typeof converted !== 'string') throw new Error('撤销参数不对')
    const h = await keepOld(vault(), path, old, converted)
    changed()
    return h
  })
  ipcMain.handle('board:summaryConvert', async (_e, path: unknown) => {
    if (typeof path !== 'string') throw new Error('路径不对')
    const r = await convertSummaryOnOpen(vault(), path)
    if (r) changed()
    return r
  })
  ipcMain.handle('board:summaryKeepOld', async (_e, path: unknown, old: unknown, converted: unknown) => {
    if (typeof path !== 'string' || typeof old !== 'string' || typeof converted !== 'string') throw new Error('撤销参数不对')
    const h = await keepOldSummary(vault(), path, old, converted)
    changed()
    return h
  })
  ipcMain.handle('note:sidesMigrate', async (_e, path: unknown) => {
    if (typeof path !== 'string') throw new Error('路径不对')
    const r = await migrateSides(vault(), path)
    if (r) changed()
    return r
  })
  ipcMain.handle('note:sidesRestore', async (_e, path: unknown, old: unknown, converted: unknown) => {
    if (typeof path !== 'string' || typeof old !== 'string' || typeof converted !== 'string') throw new Error('撤销参数不对')
    const h = await restoreSides(vault(), path, old, converted)
    changed()
    return h
  })
  ipcMain.handle('board:bases', () => listBases(vault()))
  // 白板上一次改了两篇（卡拖进另一个标签里的文档）：只提交这几篇，一次
  ipcMain.handle('board:commit', async (_e, paths: unknown, message: unknown) => {
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string') || typeof message !== 'string' || !message.trim()) throw new Error('提交参数不对')
    const h = await commit(vault(), paths as string[], message)
    changed()
    return h
  })
  ipcMain.handle('board:revert', async (_e, hash: unknown) => {
    if (typeof hash !== 'string') throw new Error('提交号不对')
    const h = await git.revert(vault().root, hash)
    await recheckCommit(vault(), h)
    changed()
    return h
  })
}
