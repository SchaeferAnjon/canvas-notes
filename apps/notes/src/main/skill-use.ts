/**
 * 用技能和越用越好在主进程这一半（task-1n6dq 第二期 B 路，纯函数在 shared/skill-use.ts）：
 * - 使用记录：每次用技能记一条，存在软件设置目录 skills/uses/<库>.json（每台 Mac 自己的，不进库、文件树里看不到）；
 *   梦游「技能可以这样改」收下、丢掉过的那几次（spent）也记在这里，同一批依据不再提；
 * - 「改进技能…」收下：写 SKILL.md（和改了的模板），一次提交「技能：改进「实验课件」（v3）」，版本历史里写得出是怎么来的；
 * - 详情页「用过」：每次用在哪、谁做的、反馈，事后用户手改过产出的标出来（查做好那次提交以后的提交，软件自己的不算）；
 * - 文件夹的默认技能：往上找最近一层 .AI 指令.md 开头写的「技能:」；
 * - 「Claude Code 里已有的」：全局技能文件夹里不是画布笔记挂的那几个（只读），「导入到库…」拷进库、一次提交，原处那份移到废纸篓、换成指向库里的链接。
 */
import { type BrowserWindow, dialog, ipcMain } from 'electron'
import { createHash } from 'node:crypto'
import { type Dirent, existsSync } from 'node:fs'
import { lstat, readdir, readFile, readlink, stat, symlink } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { atomicCopy, atomicWrite, writeQueued } from '@cn/atomic'
import * as git from '@cn/git'
import { cleanUse, type ExternalSkill, type SkillUse, USES_MAX } from '../shared/skill-use'
import { parseSkillMd, type Skill, SKILL_FILE, skillDir, type SkillFile, skillMd, SKILLS_DIR, slugProblem } from '../shared/skills'
import { tv } from '../shared/i18n'
import { folderSkillFor } from './personal'
import { globalSkillsDir, readSkills } from './skills'
import { handCommits } from './dream-skill'
import type { Vault } from './vault'

const vaultKey = (root: string) => createHash('sha1').update(root).digest('hex').slice(0, 16)

interface UseFile {
  uses: SkillUse[]
  /** 梦游建议收下、丢掉过的那几次用（id）：同一批依据不再提 */
  spent: string[]
}

/** 一个库的使用记录（读写都排队，文件不大） */
export class UseLog {
  constructor(private file: string) {}
  async read(): Promise<UseFile> {
    try {
      const o = JSON.parse(await readFile(this.file, 'utf8')) as Partial<UseFile>
      return { uses: Array.isArray(o.uses) ? o.uses : [], spent: Array.isArray(o.spent) ? o.spent.filter((x): x is string => typeof x === 'string') : [] }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return { uses: [], spent: [] }
      throw e
    }
  }
  private chain: Promise<unknown> = Promise.resolve()
  /** 改一下再写回去（一次一个） */
  change<T>(f: (o: UseFile) => T): Promise<T> {
    const run = this.chain.then(async () => {
      const o = await this.read()
      const out = f(o)
      o.uses = o.uses.slice(-USES_MAX)
      await writeQueued(this.file, JSON.stringify(o) + '\n', { mkdir: true })
      return out
    })
    this.chain = run.catch(() => undefined)
    return run
  }
}

export const useLogOf = (userData: string, root: string) => new UseLog(join(userData, 'skills', 'uses', `${vaultKey(root)}.json`))

const MAX_FILE = 400_000
const safeRel = (p: string) => !!p && !p.startsWith('/') && !p.split(/[\\/]/).some((x) => x === '..' || x === '' || x.startsWith('.')) && p !== SKILL_FILE

/** 技能文件夹里的文本文件（模板、脚本、参考资料）带全文；太大的、读不出字的不带 */
async function skillFiles(v: Vault, s: Skill): Promise<SkillFile[]> {
  const out: SkillFile[] = []
  for (const f of s.files) {
    const text = await readFile(v.abs(`${skillDir(s.slug)}/${f.path}`), 'utf8').catch(() => null)
    if (text !== null && text.length <= 60_000 && !text.includes('\u0000')) out.push({ path: f.path, content: text })
  }
  return out
}

async function readDesc(dir: string): Promise<string> {
  const text = await readFile(join(dir, SKILL_FILE), 'utf8').catch(() => '')
  const m = /^description:\s*(.+)$/m.exec(/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '')
  if (!m) return ''
  const raw = m[1]!.trim()
  try {
    return raw.startsWith('"') ? (JSON.parse(raw) as string) : raw.replace(/^'|'$/g, '')
  } catch {
    return raw
  }
}

let skillsChanged: () => Promise<unknown> = async () => undefined
/** main/index.ts 接上技能列表变了的通知（registerSkills 那一份），梦游收下技能建议后也要通知 */
export function onSkillsChanged(f: () => Promise<unknown>) {
  skillsChanged = f
}
export const tellSkillsChanged = () => skillsChanged()

/** 整个技能文件夹拷进库：链接照指向的拷，每个文件原子写 */
async function copyTree(src: string, dest: string): Promise<void> {
  for (const name of await readdir(src)) {
    const from = join(src, name)
    if ((await stat(from)).isDirectory()) await copyTree(from, join(dest, name))
    else await atomicCopy(from, join(dest, name), { mkdir: true })
  }
}

export function registerSkillUse(d: { vault(): Vault; userData: string; trash(abs: string): Promise<void>; win(): BrowserWindow | null }) {
  const log = () => useLogOf(d.userData, d.vault().root)
  let seq = 0
  const str = (x: unknown) => {
    if (typeof x !== 'string') throw new Error('参数不对')
    return x
  }

  /** 记一次用技能；返回记下的那条 */
  ipcMain.handle('skillUse:record', async (_e, raw: unknown) => {
    const u = cleanUse(raw, `${Date.now().toString(36)}${(seq++).toString(36)}`, Date.now())
    await log().change((o) => void o.uses.push(u))
    return u
  })

  /** 这个技能用过的每一次（新的在前）；edited：之后用户手改过产出 */
  ipcMain.handle('skillUse:list', async (_e, slug: unknown) => {
    const all = (await log().read()).uses
    const list = (typeof slug === 'string' ? all.filter((u) => u.slug === slug) : all).sort((a, b) => b.at - a.at)
    const root = d.vault().root
    // 详情页只看最近的几次，查 git 也只查这几次
    return Promise.all(list.map(async (u, i) => ({ ...u, edited: i < 20 ? (await handCommits(root, u)).length > 0 : false })))
  })

  /** 点了「改进技能…」：记下说的那句；收下以后记成第几版 */
  ipcMain.handle('skillUse:feedback', async (_e, id: unknown, text: unknown, version: unknown) => {
    const i = str(id)
    const t = str(text).trim().slice(0, 500)
    await log().change((o) => {
      const u = o.uses.find((x) => x.id === i)
      if (u) u.feedback = { text: t, at: Date.now(), ...(typeof version === 'number' ? { version } : {}) }
    })
  })

  /** 交给 AI 改技能时带上的模板、脚本全文 */
  ipcMain.handle('skillUse:files', async (_e, slug: unknown) => {
    const s = str(slug)
    if (slugProblem(s)) throw new Error('参数不对')
    const v = d.vault()
    const skill = (await readSkills(v)).find((x) => x.slug === s)
    return skill ? skillFiles(v, skill) : []
  })

  /**
   * 「改进技能…」收下：写 SKILL.md 和改了的模板，一次提交「技能：改进「实验课件」（v3）」；返回提交号（撤销、恢复用）
   */
  ipcMain.handle('skillUse:improve', async (_e, raw: unknown, files: unknown) => {
    const s = raw as Skill
    if (!s || typeof s.slug !== 'string' || slugProblem(s.slug) || typeof s.version !== 'number') throw new Error('参数不对')
    const add = (Array.isArray(files) ? files : []) as SkillFile[]
    if (!add.every((f) => f && typeof f.path === 'string' && safeRel(f.path) && typeof f.content === 'string' && f.content.length <= MAX_FILE)) throw new Error('技能文件不对')
    const v = d.vault()
    const dir = skillDir(s.slug)
    const now = parseSkillMd(s.slug, await readFile(v.abs(`${dir}/${SKILL_FILE}`), 'utf8'))
    if (!now) throw new Error(tv('库里没有技能「{slug}」', { slug: s.slug }))
    // 中途改过（别处又存了一版）：不盖掉
    if (now.version + 1 !== s.version) throw new Error(tv('技能「{name}」已经是 v{n}，这次改动作废', { name: now.name, n: now.version }))
    for (const f of add) {
      if (!now.files.some((x) => x.path === f.path)) throw new Error('技能文件不对')
      await atomicWrite(v.abs(`${dir}/${f.path}`), f.content!)
    }
    const next: Skill = { ...s, files: now.files, enabled: now.enabled }
    await atomicWrite(v.abs(`${dir}/${SKILL_FILE}`), skillMd(next))
    // 不翻：提交说明写进库，跟库语言
    const hash = await git.commitPaths(v.root, [`${dir}/${SKILL_FILE}`, ...add.map((f) => `${dir}/${f.path}`)], tv('技能：改进「{name}」（v{n}）', { name: next.name, n: next.version }))
    await skillsChanged()
    return { hash }
  })

  /** 这一篇往上最近一层设了默认技能的文件夹（/ 菜单排第一、右键排第一）；没有是 null */
  ipcMain.handle('skillUse:folderSkill', (_e, path: unknown) => (typeof path === 'string' && path ? folderSkillFor(path) : null))

  /** 「Claude Code 里已有的」：全局技能文件夹里不是指向这个库的那几项（只读） */
  ipcMain.handle('skills:external', async () => {
    const g = globalSkillsDir(d.userData)
    const v = d.vault()
    const mine = resolve(v.abs(SKILLS_DIR))
    const have = new Set((await readSkills(v)).map((s) => s.slug))
    let ents: Dirent[]
    try {
      ents = await readdir(g, { withFileTypes: true })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw e
    }
    const out: ExternalSkill[] = []
    for (const e of ents) {
      if (e.name.startsWith('.')) continue
      const p = join(g, e.name)
      let link = false
      if (e.isSymbolicLink()) {
        const to = resolve(dirname(p), await readlink(p))
        if (to.startsWith(mine + sep)) continue
        link = true
      } else if (!e.isDirectory()) continue
      if (!existsSync(join(p, SKILL_FILE))) continue
      out.push({ name: e.name, description: await readDesc(p), same: have.has(e.name), link })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  })

  /**
   * 导入到库：拷进库 .claude/skills/<名字>/、一次提交；全局文件夹里原来那份移到废纸篓，原处换成指向库里这一份的链接（和存储为技能挂出去的一样）。
   * 库里已有同名的、名字不合官方规范的不导（界面上先说清楚）
   */
  ipcMain.handle('skills:import', async (_e, name: unknown) => {
    const n = str(name)
    const bad = slugProblem(n)
    if (bad) throw new Error(bad)
    const g = globalSkillsDir(d.userData)
    const v = d.vault()
    const from = join(g, n)
    const st = await lstat(from)
    const src = st.isSymbolicLink() ? resolve(g, await readlink(from)) : from
    const dest = v.abs(skillDir(n))
    if (existsSync(dest)) throw new Error(tv('库里已有技能「{slug}」', { slug: n }))
    // 导入前问一次：原来那份要移到废纸篓
    const ask: Electron.MessageBoxOptions = {
      type: 'question',
      message: tv('将「{name}」导入到库？', { name: n }),
      detail: tv('拷贝到库里的 {path}，提交一次；原来的文件夹移到废纸篓，原处换成指向库里这一份的链接，Claude Code 照常能用。', { path: skillDir(n) }),
      buttons: [tv('导入'), tv('取消')],
      defaultId: 0,
      cancelId: 1,
    }
    const w = d.win()
    const r = w ? await dialog.showMessageBox(w, ask) : await dialog.showMessageBox(ask)
    if (r.response !== 0) return { hash: null, canceled: true }
    await copyTree(src, dest)
    const files = (await readdir(dest, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => relative(v.root, join(e.parentPath, e.name)).split(sep).join('/'))
    const s = parseSkillMd(n, await readFile(join(dest, SKILL_FILE), 'utf8').catch(() => ''))
    // 不翻：提交说明写进库，跟库语言
    const hash = await git.commitPaths(v.root, files, tv('技能：导入「{name}」', { name: s?.name ?? n }))
    // 原来那份（文件夹，或用户自己的链接）移到废纸篓；原处换成指向库里的链接
    await d.trash(from)
    await symlink(dest, from, 'dir')
    await skillsChanged()
    return { hash }
  })

  return {
    /** 梦游要的：这个库的使用记录和用过的依据 */
    dreamInput: async (root: string) => useLogOf(d.userData, root).read(),
    /** 梦游里技能建议收下、丢掉（on）或撤回（off）：那几次记成用过的依据 */
    spend: (root: string, ids: readonly string[], on: boolean) =>
      useLogOf(d.userData, root).change((o) => {
        const set = new Set(o.spent)
        for (const id of ids) on ? set.add(id) : set.delete(id)
        o.spent = [...set]
      }),
  }
}
