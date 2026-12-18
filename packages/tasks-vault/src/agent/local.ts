/**
 * 画布今日在这台 Mac 上的几样东西放在哪、叫什么：设置目录、用哪个库、本机叫什么。画布今日主进程和命令 canvas-today
 * （画布今日没开着时自己读写）用同一份，两边算出来一样。纯 Node，不碰 Electron。
 */
import { deviceDir } from '@cn/tasks'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'

/** 画布今日的设置目录（测试用 CT_USER_DATA 换） */
export const todayDataDir = (env: NodeJS.ProcessEnv = process.env, home = homedir()): string => env.CT_USER_DATA || join(home, 'Library/Application Support/canvas-today')

/**
 * 画布笔记的设置目录；对外接口的开关、钥匙、调用记录和写文件的锁都在这里。
 * 测试换目录：CT_NOTES_DATA（画布今日测试里用的，main/settings.ts 的 notesDataDir 同一个）、CN_USER_DATA（画布笔记和它的小程序用的）
 */
export const notesDataDirOf = (env: NodeJS.ProcessEnv = process.env, home = homedir()): string => env.CT_NOTES_DATA || env.CN_USER_DATA || join(home, 'Library/Application Support/canvas-notes')

/** 本机名字（提醒记录、「最近删除」按它分文件）：CT_DEVICE → 电脑名 → 主机名 */
export function deviceName(env: NodeJS.ProcessEnv = process.env): string {
  if (env.CT_DEVICE) return deviceDir(env.CT_DEVICE)
  try {
    return deviceDir(execFileSync('scutil', ['--get', 'ComputerName'], { encoding: 'utf8', timeout: 2000 }).trim())
  } catch {
    return deviceDir(hostname().replace(/\.local$/, ''))
  }
}

function readJson(path: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(readFileSync(path, 'utf8')) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return null
    throw e
  }
}

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory()

/** 用哪个库（和画布今日 main/index.ts 的 vaultDir 同一个顺序）：测试指定的 → 在画布今日里自己选过的 → 画布笔记上次打开的 → 画布今日上次的 */
export function todayVault(o: { env?: NodeJS.ProcessEnv; todayDir: string; notesDir: string | null }): string | null {
  const env = o.env ?? process.env
  const own = readJson(join(o.todayDir, 'settings.json')) ?? {}
  const notes = o.notesDir ? readJson(join(o.notesDir, 'settings.json')) : null
  const last = typeof own.lastVault === 'string' ? own.lastVault : undefined
  const candidates = [env.CT_VAULT, own.vaultChosen === true ? last : undefined, typeof notes?.lastVault === 'string' ? notes.lastVault : undefined, last]
  return candidates.find((d): d is string => !!d && isDir(d)) ?? null
}
