/**
 * 一次提交是谁、在哪台设备上改的，历史里那一行怎么写（task-uqgdc，iPad 历史设计稿 11-25 第 2、3 件：Mac、iPad、iPhone 三处一模一样）。
 * iPhone / iPad 那份照搬在 apps/apple/CanvasCore/Sources/CanvasCore/Vault/HistoryText.swift，对照样例 apps/apple/test/history-fixtures.test.ts。
 *
 * 认法只看提交里已经有的东西，不往提交里加新记号：
 * - 谁：说明前缀「AI：」是 AI，「梦游：」「收下梦游」是梦游，「自动化「」是自动化，别的是你（byOf，最近列表也用这一个）。
 * - 哪台：手机版提交的说明前面是「iPad：」「iPhone：」、署名后面是「（iPad）」「（iPhone）」（TodoShared/SyncModel.swift），都没有是 Mac。
 */

/** 谁改的：you 你自己、ai-chat 画布笔记里的 AI、dream 梦游、automation 自动化 */
export type CommitBy = 'you' | 'ai-chat' | 'dream' | 'automation'
export type Device = 'Mac' | 'iPad' | 'iPhone'

export function byOf(subject: string): CommitBy {
  if (/^AI：/.test(subject)) return 'ai-chat'
  if (/^(梦游：|收下梦游|撤回梦游|撤销梦游)/.test(subject)) return 'dream' // 「撤回梦游」是 2026-12-09 以前的写法
  if (/^(撤回|撤销)?自动化「/.test(subject)) return 'automation'
  return 'you'
}

export interface CommitWho {
  by: CommitBy
  device: Device
  /** 历史里那一行的说明：去掉「iPad：」「AI：」「梦游：」这种前缀，只改了一个文件的写成「更新《Lecture05 笔记》」 */
  text: string
}

const DEVICE_PREFIX = /^(iPad|iPhone)：/
const DEVICE_AUTHOR = /（(iPad|iPhone)）\s*$/

export function commitWho(subject: string, author: string): CommitWho {
  const pre = subject.match(DEVICE_PREFIX)?.[1] ?? author.match(DEVICE_AUTHOR)?.[1]
  const device: Device = pre === 'iPad' || pre === 'iPhone' ? pre : 'Mac'
  const rest = subject.replace(DEVICE_PREFIX, '')
  const by = byOf(rest)
  return { by, device, text: shortSubject(rest.replace(/^(AI|梦游)：/, '')) }
}

/**
 * 只改了一个文件的自动提交说明（packages/git 的 describeChanges「更新 1 个文件：课程/ecp/Lecture05 笔记」）写成「更新《Lecture05 笔记》」；
 * 别的照原样（几个文件的、AI 和梦游自己写的、恢复、撤销）
 */
export function shortSubject(s: string): string {
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1)
  const m = s.match(/^(更新|新增|删除) 1 个文件：([^；]+)$/)
  if (m) return base(m[2]!) ? `${m[1]}《${base(m[2]!)}》` : s
  // 历史里恢复一篇（「恢复：课程/ecp/Lecture05 笔记.md（3780a15 那一版）」）和撤销它：「恢复《Lecture05 笔记》到 3780a15 那一版」；
  // 恢复一个文件夹（「恢复：课程/ecp（3 个文件）」）照原样
  const r = s.match(/^(撤销)?恢复：([^（）；]+?)(?:（([0-9a-f]{7,40}) 那一版）)?$/)
  if (!r || !/\.[A-Za-z0-9]{1,6}$/.test(r[2]!)) return s
  const name = base(r[2]!).replace(/\.md$/i, '')
  return `${r[1] ?? ''}恢复《${name}》${r[3] ? `到 ${r[3]} 那一版` : ''}`
}

/**
 * 按天分组：days 是每一项那天零点起的毫秒（本地时间），同一天的挨着放；回每组的头一项下标和个数。
 * 组名在界面里拼（dayTitle：「今天 · 11月25日」「周一 · 11月23日」「11月16日」）
 */
export function dayGroups(times: readonly number[]): { start: number; count: number; day: number }[] {
  const out: { start: number; count: number; day: number }[] = []
  times.forEach((ms, i) => {
    const d = new Date(ms)
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
    const last = out[out.length - 1]
    if (last && last.day === day) last.count++
    else out.push({ start: i, count: 1, day })
  })
  return out
}


export type RowKind = 'mine' | 'folder' | 'gear'
const isKeep = (p: string) => /(^|\/)\.gitkeep$/.test(p)

/**
 * 一次提交里列哪些文件（历史栏）：藏着设置文件时只列用户自己的；只建了空文件夹那次（只有 .gitkeep）列成「课程/ecpc/」一行。
 * 设置文件也列出来时，自己的文件在前，文件夹、设置文件排在后面（git 按路径排，.canvas-notes 会跑到最前）。
 * internal：软件自己的文件（主进程照 @cn/git 的 isInternalPath 标好，界面不另写名单）
 */
export function historyRows<F extends { path: string; internal?: boolean }>(files: readonly F[], hide: boolean): (F & { kind: RowKind })[] {
  const rows = files.map((f) => ({ ...f, kind: (isKeep(f.path) ? 'folder' : f.internal ? 'gear' : 'mine') as RowKind }))
  const mine = rows.filter((r) => r.kind === 'mine')
  if (!hide) return [...mine, ...rows.filter((r) => r.kind === 'folder'), ...rows.filter((r) => r.kind === 'gear')]
  return mine.length ? mine : rows.filter((r) => r.kind === 'folder')
}
