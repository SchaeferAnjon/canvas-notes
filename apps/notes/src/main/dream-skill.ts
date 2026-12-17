/**
 * 梦游「技能可以这样改」（task-1n6dq 第二期，设计页第 5 节）：看每个技能最近做出的东西用户事后自己改了哪里（使用记录 + 之后的提交），
 * 至少两份被手改过就问一次 AI 有没有一条以后每次都该照做的；有就在梦游分支上把 SKILL.md 记成新的一版（一条建议一个提交），
 * 报告里「技能」一组：一句标题、一句依据，打开是「现在的 · v3」「收下后 · v4」两列对比；收下就是这一版进库，丢掉的那一批依据不再提。
 * 梦游只动这一个 SKILL.md（提交前核对），做好的产出一个字不动。不依赖 Electron，单元测试直接跑。
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicWrite } from '@cn/atomic'
import * as git from '@cn/git'
import type { DreamItem } from '../shared/api'
import { DREAM_MIN_EDITS, type HandEdit, MACHINE_SUBJECT, parseSkillDream, type SkillUse, skillDreamPrompt } from '../shared/skill-use'
import { existsSync } from 'node:fs'
import { parseSkillMd, skillMd, skillPath, slugProblem } from '../shared/skills'
import { tv } from '../shared/i18n'

/**
 * 一次用技能做出的东西，之后用户自己改过的提交（新的在前）：从做好那次提交往后（没有提交照时间），只看产出的那几个文件，
 * 软件自己的提交（AI、梦游、技能）不算
 */
export async function handCommits(root: string, u: SkillUse): Promise<string[]> {
  const files = u.out.filter((p) => existsSync(join(root, p)))
  if (!files.length) return []
  const range = u.commit ? [`${u.commit}..HEAD`] : [`--since=${new Date(u.at).toISOString()}`, 'HEAD']
  const out = await git.git(root, ['log', '--format=%H%x1f%s', ...range, '--', ...files]).catch(() => '')
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\x1f') as [string, string])
    .filter(([, s]) => !MACHINE_SUBJECT.test(s))
    .map(([h]) => h)
}

/** 梦游的依据：这个技能每次用的产出被手改过的那几次（spent 里的不算），带 diff（从做好那一版到用户最后一次改） */
export async function handEdits(dir: string, uses: readonly SkillUse[], spent: ReadonlySet<string>): Promise<HandEdit[]> {
  const out: HandEdit[] = []
  for (const u of uses) {
    if (spent.has(u.id) || !u.out.length) continue
    const commits = await handCommits(dir, u)
    if (!commits.length) continue
    const from = u.commit ?? `${commits[commits.length - 1]}^`
    const diff = await git.git(dir, ['diff', '--no-color', '-U2', from, commits[0]!, '--', ...u.out]).catch(() => '')
    if (diff.trim()) out.push({ use: u, files: u.out, commits, diff })
  }
  return out
}

export interface SkillDreamOptions {
  /** 梦游的临时检出（dream 分支） */
  wt: string
  uses: readonly SkillUse[]
  /** 收下、丢掉过的建议用过的那几次 */
  spent: readonly string[]
  ask(system: string, prompt: string): Promise<string>
  system: string
  by?: string
  /** 一晚最多几条 */
  max?: number
  /** 提交（只许动 ok 里那几个） */
  commit(message: string, ok: ReadonlySet<string>): Promise<string>
  notes: string[]
}

export async function skillDream(o: SkillDreamOptions): Promise<Omit<DreamItem, 'id' | 'group' | 'state'>[]> {
  const spent = new Set(o.spent)
  const out: Omit<DreamItem, 'id' | 'group' | 'state'>[] = []
  const slugs = [...new Set(o.uses.map((u) => u.slug))].filter((s) => !slugProblem(s))
  for (const slug of slugs) {
    if (out.length >= (o.max ?? 3)) break
    const path = skillPath(slug)
    const text = await readFile(join(o.wt, path), 'utf8').catch(() => null)
    const skill = text === null ? null : parseSkillMd(slug, text)
    if (!skill?.enabled) continue
    // 新的在前，最多看 6 份
    const uses = o.uses.filter((u) => u.slug === slug).sort((a, b) => b.at - a.at).slice(0, 6)
    const edits = await handEdits(o.wt, uses, spent)
    if (edits.length < DREAM_MIN_EDITS) continue
    try {
      const got = parseSkillDream(await o.ask(o.system, skillDreamPrompt({ skill, edits })), skill)
      if (!got) continue
      await atomicWrite(join(o.wt, path), skillMd(got.next))
      await git.git(o.wt, ['add', '--', path])
      // 不翻：提交说明写进库，跟库语言；收下后版本历史里写「梦游建议」
      const c = await o.commit(tv('技能：梦游建议「{name}」{title}（v{n}）', { name: skill.name, title: got.title, n: got.next.version }), new Set([path]))
      out.push({
        title: `${skill.name} · ${got.title}`,
        // 左栏第二行是依据（设计页：一句标题、一句依据）；AI 没给依据时写版本
        sub: got.why || `v${skill.version} → v${got.next.version}`,
        why: `${got.why}${got.why ? '。' : ''}${tv('收下后技能记为 v{n}，下次使用时生效，已生成的文件不变', { n: got.next.version })}`,
        // 中间那句写依据（设计页「依据：……」），标题已经在上面
        say: got.why || got.title,
        ...(o.by ? { by: o.by } : {}),
        commit: c,
        files: [path],
        changes: [{ path, text: got.title }],
        skill: { slug, name: skill.name, from: skill.version, to: got.next.version, uses: edits.map((e) => e.use.id) },
      })
    } catch (e) {
      o.notes.push(tv('技能「{name}」的建议没写成：{err}', { name: skill.name, err: (e as Error).message }))
    }
  }
  return out
}
