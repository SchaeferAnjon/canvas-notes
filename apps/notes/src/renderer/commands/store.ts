/**
 * 自己存的 AI 命令在界面这边（task-9womr）：存在库里的那几条就是 ⌘K 自定义里 kind: ai 的（.canvas-notes/命令.json，cmd-store 管写盘和撤回），
 * 只在这台 Mac 上的那几条在软件设置目录（主进程 ai/commands.json）。/ 菜单藏起的、换过的顺序也在命令.json（slash）。
 */
import { useEffect, useSyncExternalStore } from 'react'
import { type AiCmd, aiCmdJson, aiCmdOf, type SlashConfig } from '../../shared/ai-cmds'
import { skillAiCmd, skillOfCmd, type SkillFile, type SkillInfo } from '../../shared/skills'
import { addOwn, type CmdConfig, deleteOwn, type OwnCommand, updateOwn } from '../../shared/commands'
import { cmdConfig, updateCmds, useCmds } from '../search/cmd-store'

let local: AiCmd[] = []
let loaded = false
let version = 0
const subs = new Set<() => void>()
const emit = () => {
  version++
  for (const s of subs) s()
}

async function loadLocal() {
  if (loaded) return
  loaded = true
  local = await window.cn.aiCmdLocal()
  emit()
}

/** 只在这台 Mac 上的那几条变了（选中小条要重画） */
export function onLocalAiCmds(cb: () => void): () => void {
  subs.add(cb)
  void loadLocal()
  return () => subs.delete(cb)
}

function useLocal(): AiCmd[] {
  useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => version,
  )
  useEffect(() => void loadLocal(), [])
  return local
}

// ---------------------------------------------------------------- 技能（task-1n6dq）：库里 .claude/skills，和「我的命令」合成一套
let skills: SkillInfo[] = []
let skillsLoaded = false
async function loadSkills() {
  if (skillsLoaded) return
  skillsLoaded = true
  window.cn.skills.onChanged((list) => {
    skills = list
    emit()
  })
  skills = await window.cn.skills.list()
  emit()
}

/** 技能（关掉的也在，设置里要列） */
export function useSkills(): SkillInfo[] {
  useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => version,
  )
  useEffect(() => void loadSkills(), [])
  return skills
}
export const skillsNow = () => skills
/** 开着的技能当成自己的命令（/ 菜单、⌘K、选中小条都认） */
export const skillCmds = (): AiCmd[] => skills.filter((x) => x.skill.enabled).map((x) => skillAiCmd(x.skill))

/** 库里那份里的 AI 命令 */
export const vaultAiCmds = (cfg: CmdConfig): AiCmd[] => cfg.own.flatMap((o) => aiCmdOf(o, 'vault') ?? [])

/** 自己的 AI 命令（库里的在前）和 / 菜单的藏起、顺序 */
export function useAiCmds(): { mine: AiCmd[]; slash: SlashConfig } {
  const cfg = useCmds()
  const loc = useLocal()
  useEffect(() => void loadSkills(), [])
  const sk = skillCmds()
  const ids = new Set(sk.map((c) => c.id))
  // 旧命令改成技能以后编号不变：命令.json 里同一个编号的那条不再列（还没拿掉的那一会儿不重复）
  return { mine: [...sk, ...vaultAiCmds(cfg).filter((c) => !ids.has(c.id)), ...loc], slash: cfg.slash }
}

/** 只在这台 Mac 上的那几条（App 交给 ⌘K 的命令表） */
export const useLocalAiCmds = (): AiCmd[] => useLocal()
export const localAiCmds = () => local

/** 只在这台 Mac 上的那几条整份换掉（撤回用） */
export const setLocalAiCmds = (list: AiCmd[]) => setLocal(list)

async function setLocal(list: AiCmd[]) {
  local = list
  emit()
  local = await window.cn.aiCmdSetLocal(list.map(aiCmdJson))
  emit()
}

/** 新命令的编号（own- 开头，⌘K、快捷键、/ 菜单顺序都认它） */
export const newCmdId = () => `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/**
 * 存成技能（task-1n6dq）：写进库里 .claude/skills/<slug>/SKILL.md（一次提交）；原来是命令.json 里的旧命令就从那里拿掉（编号不变，
 * / 菜单的藏起、顺序、选中小条照旧认它）；改了名字（slug）的文件夹挪过去、全局技能文件夹里的链接跟着换。返回那次提交（撤销用）
 */
export async function saveSkill(c: AiCmd, o: { slug: string; description: string; files?: SkillFile[]; checks?: string[]; run?: 'chat' | 'cmd'; bridge?: boolean }): Promise<string | null> {
  const before = skills.find((x) => x.skill.meta.id === c.id)?.skill ?? null
  const skill = skillOfCmd(c, { ...o, base: before, files: o.files ? o.files.map((f) => ({ path: f.path })) : undefined })
  const { hash } = await window.cn.skills.save(skill, before?.slug ?? null, o.files?.filter((f) => f.content !== undefined))
  if (cmdConfig().own.some((x) => x.id === c.id)) await updateCmds((cfg) => ({ ...cfg, own: cfg.own.filter((x) => x.id !== c.id) }))
  if (local.some((x) => x.id === c.id)) await setLocal(local.filter((x) => x.id !== c.id))
  return hash
}

/** 存一条（新的或改过的）：库里的放进 ⌘K「让AI做」那一组；换了存在哪的，原来那份里的拿掉 */
export async function saveAiCmd(c: AiCmd): Promise<void> {
  // 技能：写回它自己的 SKILL.md（选中小条、快捷回复里改了设置也一样）
  if (c.skill) return void (await saveSkill(c, { slug: c.skill.slug, description: c.skill.description }))
  const inVault = (cfg: CmdConfig) => cfg.own.some((o) => o.id === c.id)
  const inLocal = local.some((x) => x.id === c.id)
  if (c.store === 'vault') {
    if (inLocal) await setLocal(local.filter((x) => x.id !== c.id))
    // 改的时候拿掉了的那几样（不再当快捷回复、提示词改回规矩）写成 undefined：updateOwn 是合进原来那条，不写就还留着旧的
    const own = { prompt: undefined, out: undefined, from: undefined, reply: undefined, ...aiCmdJson(c) } as OwnCommand
    // 分组只写这一条（addOwn 自己带上它）：别的命令这里拿不到它们那一组，写进去会全落到「软件」组
    await updateCmds((cfg) => (inVault(cfg) ? updateOwn(cfg, [], own, 'ai') : addOwn(cfg, [], own, 'ai')))
  } else {
    await updateCmds((cfg) => (inVault(cfg) ? deleteOwn(cfg, c.id) : cfg))
    await setLocal(inLocal ? local.map((x) => (x.id === c.id ? c : x)) : [...local, c])
  }
}

/** 删掉一条（连同它在 ⌘K 哪组、别名、快捷键、/ 菜单的藏起和顺序）；返回撤回要用的 */
export async function deleteAiCmd(c: AiCmd): Promise<() => Promise<void>> {
  if (c.skill) {
    const { hash } = await window.cn.skills.remove(c.skill.slug)
    return async () => void (hash && (await window.cn.skills.undo(hash)))
  }
  if (c.store === 'local') {
    const before = local
    await setLocal(local.filter((x) => x.id !== c.id))
    await updateSlash((s) => ({ hidden: s.hidden.filter((x) => x !== c.id), order: s.order.filter((x) => x !== c.id) }))
    return () => setLocal(before)
  }
  const before = await updateCmds((cfg) => {
    const next = deleteOwn(cfg, c.id)
    return { ...next, slash: { hidden: next.slash.hidden.filter((x) => x !== c.id), order: next.slash.order.filter((x) => x !== c.id) } }
  })
  return async () => void (await updateCmds(() => before))
}

/** / 菜单藏起、换顺序；返回撤回要用的 */
export async function updateSlash(fn: (s: SlashConfig) => SlashConfig): Promise<() => Promise<void>> {
  const before = await updateCmds((cfg) => ({ ...cfg, slash: fn(cfg.slash) }))
  return async () => void (await updateCmds((cfg) => ({ ...cfg, slash: before.slash })))
}
