/**
 * 用技能（task-1n6dq 第二期）在界面这边记着的两样：
 * - 文件夹的默认技能（设置 › 个性化 › 文件夹指令里设的，存在 .AI 指令.md 开头）：右键「使用技能 ›」、/ 菜单排第一要同步拿到，这里记一份，个性化一变重读；
 * - 右键「使用技能 ›」选了的那一个：交给右栏 AI，问框里放好「/技能 @这一篇」等用户按回车（AiPanel 接）。
 */
import { useEffect, useSyncExternalStore } from 'react'
import { folderChain } from '../../shared/personal'

let folders: { folder: string; slug: string; on: boolean }[] = []
let loaded = false
let ver = 0
const subs = new Set<() => void>()
const emit = () => {
  ver++
  subs.forEach((s) => s())
}

async function load() {
  const snap = await window.cn.personal.get()
  folders = snap.folders.flatMap((f) => (f.skill ? [{ folder: f.folder, slug: f.skill, on: f.on }] : []))
  emit()
}

function prime() {
  if (loaded) return
  loaded = true
  void load().catch(() => (loaded = false))
  window.cn.personal.onChanged(() => void load().catch(() => undefined))
}

/** 这一篇往上最近一层设了默认技能的文件夹（文件夹指令关着的那一层不算）：{ folder, slug }；没有是 null */
export function defaultSkillOf(path: string | null | undefined): { folder: string; slug: string } | null {
  prime()
  for (const f of folderChain(path).reverse()) {
    const hit = folders.find((x) => x.folder === f)
    if (hit?.on) return { folder: f, slug: hit.slug }
  }
  return null
}

/** 把这个技能设成默认的那几个文件夹（技能详情页「默认用在」） */
export function foldersOf(slug: string): string[] {
  prime()
  return folders.filter((x) => x.slug === slug).map((x) => x.folder)
}

/** 默认技能变了要重画的（/ 菜单） */
export function useFolderSkills(): number {
  prime()
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => ver,
  )
}

// ---------------------------------------------------------------- 右键「使用技能 ›」交给右栏 AI

export interface SkillAsk {
  /** 技能的中文名（/ 后面那个） */
  name: string
  /** 用在哪一篇 */
  path: string
  seq: number
}
let ask: SkillAsk | null = null
let seq = 0
const askSubs = new Set<() => void>()

export function askWithSkill(name: string, path: string) {
  ask = { name, path, seq: ++seq }
  askSubs.forEach((s) => s())
}

export const useSkillAsk = (): SkillAsk | null =>
  useSyncExternalStore(
    (cb) => {
      askSubs.add(cb)
      return () => askSubs.delete(cb)
    },
    () => ask,
  )

// ---------------------------------------------------------------- 使用记录（设置里那一行、详情页「用过」）

let uses: Awaited<ReturnType<typeof window.cnSkillUse.list>> = []
let usesVer = 0
let usesPrimed = false
const useSubs = new Set<() => void>()
async function loadUses() {
  uses = await window.cnSkillUse.list()
  usesVer++
  useSubs.forEach((s) => s())
}

/** 这个库的使用记录（新的在前）：打开设置时读一次，技能一变（收下改进、梦游收下）重读 */
export function useSkillUses(): typeof uses {
  if (!usesPrimed) {
    usesPrimed = true
    window.cn.skills.onChanged(() => void loadUses())
  }
  useSyncExternalStore(
    (cb) => {
      useSubs.add(cb)
      return () => useSubs.delete(cb)
    },
    () => usesVer,
  )
  useEffect(() => void loadUses(), [])
  return uses
}
