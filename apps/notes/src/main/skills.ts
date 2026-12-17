/**
 * 技能（task-1n6dq）在主进程这一半：库里 .claude/skills/<名字>/ 的读写、每次保存一次提交（版本就是提交）、版本历史和恢复，
 * 和「在其他项目中也能用」：在用户的全局技能文件夹（默认 ~/.claude/skills，Claude Code 官方的个人技能位置）里建一个指向库里那份的链接，
 * VS Code、终端里在别的项目开 Claude Code 也能用（用户 12-14 定：默认打开，关了才只留在库里）。
 * - 全局文件夹里已经有同名的（用户自己的文件、文件夹、或指向别处的链接）：不覆盖、不建链接，详情页写「已有同名技能，未挂出」；
 * - 删除、改名、关掉开关时链接跟着删、跟着改；打开库时查一遍，指向这个库的技能文件夹、库里却没有了的链接清掉。
 *   只清自己建的：判断依据是链接目标在这个库的技能文件夹里；用户自己放的文件和链接一律不碰。
 * 测试一律用假的全局文件夹（CN_CLAUDE_SKILLS_DIR），测试模式下没给时用设置目录里的一个文件夹，绝不碰真的 ~/.claude。
 */
import { ipcMain, shell } from 'electron'
import { type Dirent, existsSync } from 'node:fs'
import { lstat, mkdir, readdir, readFile, readlink, rm, rename, symlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { atomicWrite, writeQueued } from '@cn/atomic'
import * as git from '@cn/git'
import { parseSkillMd, type Skill, SKILL_FILE, skillDir, type SkillFile, type SkillInfo, type SkillLink, skillMd, SKILLS_DIR, slugProblem } from '../shared/skills'
import { tv } from '../shared/i18n'
import type { Vault } from './vault'


/** 用户的全局技能文件夹 */
export function globalSkillsDir(userData: string): string {
  if (process.env.CN_CLAUDE_SKILLS_DIR) return process.env.CN_CLAUDE_SKILLS_DIR
  // 测试模式没给假的：放进软件自己的设置目录，真的 ~/.claude 一律不碰
  if (process.env.CN_E2E === '1') return join(userData, 'claude-skills')
  const cfg = process.env.CLAUDE_CONFIG_DIR
  return join(cfg && isAbsolute(cfg) ? cfg : join(homedir(), '.claude'), 'skills')
}

const MAX_FILE = 400_000

/** 技能文件夹里的别的文件（不含 SKILL.md，不进 . 开头的） */
async function listFiles(dir: string, base = ''): Promise<string[]> {
  let ents: Dirent[]
  try {
    ents = await readdir(join(dir, base), { withFileTypes: true })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  const out: string[] = []
  for (const e of ents) {
    if (e.name.startsWith('.')) continue
    const rel = base ? `${base}/${e.name}` : e.name
    if (e.isDirectory()) out.push(...(await listFiles(dir, rel)))
    else if (e.isFile() && rel !== SKILL_FILE) out.push(rel)
  }
  return out.sort()
}

/** 库里所有的技能（读不出、不是技能的跳过） */
export async function readSkills(vault: Vault): Promise<Skill[]> {
  const root = vault.abs(SKILLS_DIR)
  let ents: Dirent[]
  try {
    ents = await readdir(root, { withFileTypes: true })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  const out: Skill[] = []
  for (const e of ents) {
    if (e.name.startsWith('.') || !(e.isDirectory() || e.isSymbolicLink())) continue
    const text = await readFile(join(root, e.name, SKILL_FILE), 'utf8').catch(() => null)
    if (text === null) continue
    const s = parseSkillMd(e.name, text, (await listFiles(join(root, e.name))).map((path) => ({ path })))
    if (s) out.push(s)
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'zh'))
}

/** 课件桥（第二期 A 路）：这个技能在库里、保存时开着「课件桥」就是它（它做的课件打开就能用三样），不然是 null */
export async function bridgeSkill(vault: Vault, slug: string): Promise<Skill | null> {
  if (slugProblem(slug)) return null
  const text = await readFile(vault.abs(`${skillDir(slug)}/${SKILL_FILE}`), 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null
    throw e
  })
  const s = text === null ? null : parseSkillMd(slug, text)
  return s?.meta.bridge ? s : null
}

/** 「在其他项目中也能用」关掉的那几个，按库记在这台 Mac 上（全局技能文件夹是每台 Mac 自己的） */
export class LinkPrefs {
  constructor(private file: string) {}
  private async all(): Promise<Record<string, string[]>> {
    try {
      const o = JSON.parse(await readFile(this.file, 'utf8')) as { off?: Record<string, string[]> }
      return o.off && typeof o.off === 'object' ? o.off : {}
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return {}
      throw e
    }
  }
  async off(root: string): Promise<Set<string>> {
    return new Set((await this.all())[root] ?? [])
  }
  async set(root: string, slug: string, on: boolean, rename?: string) {
    const all = await this.all()
    const cur = new Set(all[root] ?? [])
    if (rename) cur.delete(rename)
    if (on) cur.delete(slug)
    else cur.add(slug)
    all[root] = [...cur]
    await writeQueued(this.file, JSON.stringify({ off: all }, null, 2) + '\n', { mkdir: true })
  }
}

/** 这个路径（全局文件夹里的一项）是不是我们建的、指向这个库的技能文件夹的链接：是就给它指向哪 */
async function ourLink(p: string, vaultSkills: string): Promise<string | null> {
  const st = await lstat(p).catch(() => null)
  if (!st?.isSymbolicLink()) return null
  const to = resolve(dirname(p), await readlink(p))
  return to.startsWith(vaultSkills + sep) ? to : null
}

/**
 * 照库里现在的技能和开关把全局文件夹里的链接摆对：该有的建上，改了名的换掉，库里没了的、关掉的拿掉；
 * 同名的别人的东西不碰（记成 taken）。返回每个技能的样子
 */
export async function syncLinks(o: { vault: Vault; global: string; prefs: LinkPrefs; skills?: Skill[] }): Promise<Map<string, SkillLink>> {
  const skills = o.skills ?? (await readSkills(o.vault))
  const vaultSkills = resolve(o.vault.abs(SKILLS_DIR))
  const off = await o.prefs.off(o.vault.root)
  const want = new Map(skills.filter((s) => !off.has(s.slug)).map((s) => [s.slug, join(vaultSkills, s.slug)]))
  const out = new Map<string, SkillLink>()
  // 先清：全局文件夹里指向这个库、但库里没有了或关掉了的链接（别的一律不碰）
  const ents = await readdir(o.global).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return [] as string[]
    throw e
  })
  for (const name of ents) {
    const p = join(o.global, name)
    const to = await ourLink(p, vaultSkills)
    if (!to) continue
    if (want.get(name) !== to || !existsSync(to)) await rm(p, { force: true })
  }
  for (const s of skills) {
    if (off.has(s.slug)) {
      out.set(s.slug, 'off')
      continue
    }
    const p = join(o.global, s.slug)
    const target = want.get(s.slug)!
    const st = await lstat(p).catch(() => null)
    if (!st) {
      await mkdir(o.global, { recursive: true })
      await symlink(target, p, 'dir')
      out.set(s.slug, 'linked')
    } else out.set(s.slug, (await ourLink(p, vaultSkills)) === target ? 'linked' : 'taken')
  }
  return out
}

/** 一个技能文件夹里所有文件（相对库）：提交时一起交 */
const inDir = (slug: string, files: readonly string[]) => [`${skillDir(slug)}/${SKILL_FILE}`, ...files.map((f) => `${skillDir(slug)}/${f}`)]

const safeRel = (p: string) => !!p && !isAbsolute(p) && !p.split(/[\\/]/).some((x) => x === '..' || x === '' || x.startsWith('.')) && p !== SKILL_FILE

export function registerSkills(d: { vault(): Vault; userData: string; send(ch: string, ...a: unknown[]): void }) {
  const prefs = new LinkPrefs(join(d.userData, 'skills', 'links.json'))
  const global = () => globalSkillsDir(d.userData)

  async function infos(): Promise<SkillInfo[]> {
    const v = d.vault()
    const skills = await readSkills(v)
    const links = await syncLinks({ vault: v, global: global(), prefs, skills })
    return skills.map((skill) => ({ skill, link: links.get(skill.slug) ?? 'off' }))
  }
  const changed = async () => {
    const list = await infos()
    d.send('skills:changed', list)
    return list
  }

  ipcMain.handle('skills:list', () => infos())

  /**
   * 保存一个技能（新建、修改、改名）：写 SKILL.md 和带的文件，一次提交「技能：新建 X」「技能：修改 X（v3）」；
   * prev 是改名前的名字（文件夹挪过去，旧链接跟着换）。全局文件夹里的链接照新的摆
   */
  ipcMain.handle('skills:save', async (_e, raw: unknown, prev: unknown, files: unknown) => {
    const s = raw as Skill
    if (!s || typeof s.slug !== 'string' || slugProblem(s.slug)) throw new Error(slugProblem(String(s?.slug ?? '')) ?? '参数不对')
    if (prev !== undefined && prev !== null && (typeof prev !== 'string' || slugProblem(prev))) throw new Error('参数不对')
    const add = (Array.isArray(files) ? files : []) as SkillFile[]
    if (!add.every((f) => f && typeof f.path === 'string' && safeRel(f.path) && typeof f.content === 'string' && f.content.length <= MAX_FILE)) throw new Error('技能文件不对')
    const v = d.vault()
    const root = v.root
    const was = typeof prev === 'string' ? prev : null
    const dest = v.abs(skillDir(s.slug))
    if ((!was || was !== s.slug) && existsSync(dest)) throw new Error(tv('库里已有技能「{slug}」', { slug: s.slug }))
    const touched: string[] = []
    if (was && was !== s.slug) {
      const from = v.abs(skillDir(was))
      const old = await listFiles(from)
      await mkdir(dirname(dest), { recursive: true })
      await rename(from, dest)
      touched.push(...inDir(was, old))
      await prefs.set(root, s.slug, !(await prefs.off(root)).has(was), was)
    }
    for (const f of add) await atomicWrite(join(dest, f.path), f.content!, { mkdir: true })
    const files2 = await listFiles(dest)
    const skill: Skill = { ...s, files: [...new Set([...files2, ...add.map((f) => f.path)])].sort().map((path) => ({ path })) }
    await atomicWrite(join(dest, SKILL_FILE), skillMd(skill), { mkdir: true })
    touched.push(...inDir(s.slug, skill.files.map((f) => f.path)))
    // 不翻：提交说明写进库，跟库语言
    const msg = was ? (was !== s.slug ? tv('技能：修改「{name}」并重命名为 {slug}（v{n}）', { name: s.name, slug: s.slug, n: s.version }) : tv('技能：修改「{name}」（v{n}）', { name: s.name, n: s.version })) : tv('技能：新建「{name}」', { name: s.name })
    const hash = await git.commitPaths(root, touched, msg)
    await changed()
    return { hash }
  })

  /** 删除一个技能：文件夹整个拿掉，一次提交（能撤销：撤销就是还原这次提交）；链接跟着删 */
  ipcMain.handle('skills:delete', async (_e, slug: unknown) => {
    if (typeof slug !== 'string' || slugProblem(slug)) throw new Error('参数不对')
    const v = d.vault()
    const dir = v.abs(skillDir(slug))
    const files = await listFiles(dir)
    const s = parseSkillMd(slug, await readFile(join(dir, SKILL_FILE), 'utf8'))
    await rm(dir, { recursive: true, force: true })
    const hash = await git.commitPaths(v.root, inDir(slug, files), tv('技能：删除「{name}」', { name: s?.name ?? slug }))
    await changed()
    return { hash }
  })

  /** 撤销刚才那次（删除、恢复、保存）：还原那次提交 */
  ipcMain.handle('skills:undo', async (_e, hash: unknown) => {
    if (typeof hash !== 'string' || !/^[0-9a-f]{7,40}$/.test(hash)) throw new Error('参数不对')
    const v = d.vault()
    await git.revert(v.root, hash)
    await changed()
  })

  /** 「在其他项目中也能用」：开了建链接，关了拿掉 */
  ipcMain.handle('skills:link', async (_e, slug: unknown, on: unknown) => {
    if (typeof slug !== 'string' || slugProblem(slug) || typeof on !== 'boolean') throw new Error('参数不对')
    await prefs.set(d.vault().root, slug, on)
    return changed()
  })

  /** 版本历史：动过这个技能文件夹的提交，新的在前；版本号从提交说明里认（没有的按先后数） */
  ipcMain.handle('skills:history', async (_e, slug: unknown) => {
    if (typeof slug !== 'string' || slugProblem(slug)) throw new Error('参数不对')
    const root = d.vault().root
    if (!(await git.git(root, ['rev-list', '-n', '1', '--all']).catch(() => '')).trim()) return []
    const out = await git.git(root, ['log', '--format=%H%x1f%ct%x1f%s', '--', skillDir(slug)])
    const rows = out.split('\n').filter(Boolean).map((l) => {
      const [hash, ct, subject] = l.split('\x1f') as [string, string, string]
      return { hash, at: Number(ct) * 1000, subject }
    })
    // 每一版的版本号：照那一版 SKILL.md 里写的
    return Promise.all(
      rows.map(async (r) => {
        const text = await git.git(root, ['show', `${r.hash}:${skillDir(slug)}/${SKILL_FILE}`]).catch(() => null)
        const s = text ? parseSkillMd(slug, text) : null
        return { ...r, version: s?.version ?? null, gone: !s }
      }),
    )
  })

  /** 某一版的 SKILL.md 全文（查看此版本） */
  ipcMain.handle('skills:show', async (_e, slug: unknown, hash: unknown) => {
    if (typeof slug !== 'string' || slugProblem(slug) || typeof hash !== 'string' || !/^[0-9a-f]{7,40}$/.test(hash)) throw new Error('参数不对')
    return git.git(d.vault().root, ['show', `${hash}:${skillDir(slug)}/${SKILL_FILE}`])
  })

  /**
   * 恢复此版本：那一版的整个文件夹拿回来（那一版没有的文件拿掉），版本号接着现在的往上加，提交一次；原来的几版都还在
   */
  ipcMain.handle('skills:restore', async (_e, slug: unknown, hash: unknown) => {
    if (typeof slug !== 'string' || slugProblem(slug) || typeof hash !== 'string' || !/^[0-9a-f]{7,40}$/.test(hash)) throw new Error('参数不对')
    const v = d.vault()
    const root = v.root
    const dir = skillDir(slug)
    const nowText = await readFile(v.abs(`${dir}/${SKILL_FILE}`), 'utf8')
    const now = parseSkillMd(slug, nowText)
    const thenText = await git.git(root, ['show', `${hash}:${dir}/${SKILL_FILE}`])
    const then = parseSkillMd(slug, thenText)
    if (!now || !then) throw new Error('那一版读不出来')
    const thenFiles = (await git.git(root, ['ls-tree', '-r', '--name-only', hash, '--', dir])).split('\n').filter(Boolean).map((p) => relative(dir, p)).filter((p) => p !== SKILL_FILE)
    const nowFiles = await listFiles(v.abs(dir))
    for (const f of nowFiles) if (!thenFiles.includes(f)) await rm(v.abs(`${dir}/${f}`), { force: true })
    for (const f of thenFiles) await atomicWrite(v.abs(`${dir}/${f}`), await git.git(root, ['show', `${hash}:${dir}/${f}`]), { mkdir: true })
    const restored: Skill = { ...then, version: now.version + 1, enabled: now.enabled, files: thenFiles.map((path) => ({ path })) }
    await atomicWrite(v.abs(`${dir}/${SKILL_FILE}`), skillMd(restored))
    const commit = await git.commitPaths(root, inDir(slug, [...new Set([...nowFiles, ...thenFiles])]), tv('技能：「{name}」恢复到 v{from}（记为 v{n}）', { name: restored.name, from: then.version, n: restored.version }))
    await changed()
    return { hash: commit, version: restored.version, from: then.version }
  })

  /** 在访达中显示 */
  ipcMain.handle('skills:reveal', (_e, slug: unknown) => {
    if (typeof slug !== 'string' || slugProblem(slug)) throw new Error('参数不对')
    shell.showItemInFolder(d.vault().abs(`${skillDir(slug)}/${SKILL_FILE}`))
  })

  return {
    /** 库里的技能变了（第二期「改进技能」收下、导入、梦游建议收下）：通知界面、摆链接 */
    changed,
    /** 打开库时：查一遍链接（库里没了的清掉，该有的建上） */
    opened: () => void changed().catch((e) => console.error('技能链接查不了', e)),
  }
}
