/**
 * 往笔记里插东西的测试矩阵（task-b9xuk「插入场景泛化」）共用：照用户真实的视频笔记写的样本、四种光标位置、插完的六项检查、结果记成一张表。
 *
 * 样本（照用户截图 555 / 556 的样子，全是编的）：标题、视频卡、三张时刻卡（图 + 时刻 + 前后几行双语字幕），
 * 卡和卡之间夹着自己写的字，有两张卡紧挨着（块缝）；一个小标题、一张图、一大段 `> [!ai]` AI 回答（里面有列表）、一段字、一个表格、最后一句。
 * 光标四种：AI 回答块里、表格格子里、两张时刻卡之间的块缝、文末。
 * 检查六项（checkInsert）：
 *   1 不劈开别的块：样本里每一块原样还在（连续一段）
 *   2 不出空缝、缝不撑高：两张卡片类块之间没有空段落；编辑器里卡和卡的间距不比插之前最大的那道大
 *   3 光标落在刚插进来那块后面，不落在两张卡之间的缝里（记下这一刻不动光标：只看不在缝里）；编辑器有焦点时真打一个字看它落在哪
 *   4 时刻按时间排
 *   5 一条不丢：插进来的在编辑器里、文件里都在
 *   6 编辑器存盘不盖掉：插完在别处打几个字、等存盘，再读文件，两样都在
 *   7 插对地方：紧跟在光标（拖进来的是松手处，「+」是指着的）那一块后面（任务书六项以外加的一项：用户说的「插到奇怪的地方」）
 * CN_MATRIX_OUT=<文件夹>：每一格的结果追加进 <文件夹>/<入口>.json（交付页那张表用）；CN_SHOTS=<文件夹>：每一格插完截一张中间栏。
 */
import { expect, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pane, type Running, waitSaved } from './app'
import { FAKE_VIDEO_ID, LINES } from './fixtures/fake-video'

export const VKEY = `youtube:${FAKE_VIDEO_ID}`
export const ATT = `附件/视频/youtube-${FAKE_VIDEO_ID}`
export const IMG = '附件/图/坐标网格.jpg'
export const POSITIONS = ['块里', '格子里', '块缝', '文末'] as const
export type Pos = (typeof POSITIONS)[number]
/** 交付页上的说法 */
export const POS_NAME: Record<Pos, string> = { 块里: 'AI 回答块里', 格子里: '表格格子里', 块缝: '两张卡之间的块缝', 文末: '文末' }
/** 每个位置一篇（同一份样本），插的时候互不影响 */
export const noteOf = (pos: Pos) => `插入-${pos}.md`
export const titleOf = (pos: Pos) => `插入-${pos}`

const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`

/** 一张时刻卡：和 shared/video.ts 的 momentMd 同一个写法（注释、截图、带时间的链接、前后两句双语字幕，当前那句加粗） */
export function momentBlock(base: string, t: number): string {
  const cur = Math.floor(t / 3)
  const around = [cur - 2, cur - 1, cur, cur + 1, cur + 2].filter((i) => i >= 0 && i < LINES.length)
  return [
    `<!-- moment video=${VKEY} t=${t} -->`,
    `![${fmt(t)}](${ATT}/${fmt(t).replace(':', '-')}.jpg)`,
    `[▶ ${fmt(t)} · Linear transformations and matrices](${base}/watch?v=${FAKE_VIDEO_ID}&t=${t}s)`,
    ...around.map((i) => {
      const s = `${fmt(i * 3)} ${LINES[i]} / 译文：${LINES[i]}`
      return i === cur ? `> **${s}**` : `> ${s}`
    }),
  ].join('\n')
}

export const AI_ANSWER = [
  '> [!ai] AI 回答 · Claude Code · Opus 5.5',
  '> 矩阵的两列就是 i-hat 和 j-hat 变换以后落到的地方。',
  '>',
  '> 任何一个向量都能写成 x 倍 i-hat 加 y 倍 j-hat，所以只要知道这两个落点，整张网格去哪就都定了。',
  '>',
  '> - 网格线变完还是平行、等距',
  '> - 原点不动',
].join('\n')

export const TABLE = ['| 向量 | 落点 |', '| --- | --- |', '| i-hat | (1, -2) |', '| j-hat | (3, 0) |'].join('\n')

/** 样本的每一块（第一块是标题）；块和块之间空一行 */
export function sampleBlocks(base: string, title: string): string[] {
  return [
    `# ${title}`,
    [`<!-- video video=${VKEY} -->`, `[Linear transformations and matrices](${base}/watch?v=${FAKE_VIDEO_ID})`, '3Blue1Brown · 00:24'].join('\n'),
    momentBlock(base, 3),
    '我的想法：矩阵就是记下基向量落到哪。',
    momentBlock(base, 9),
    momentBlock(base, 15),
    '## AI 讲解',
    `![坐标网格](${IMG})`,
    AI_ANSWER,
    '我自己的总结：先看 i-hat，再看 j-hat。',
    TABLE,
    '最后一句：下次看 3D 的情况。',
  ]
}

export const sampleDoc = (base: string, title: string) => sampleBlocks(base, title).join('\n\n') + '\n'

/** 库里的文件：四篇样本 + 时刻截图 + 那张图 */
export function sampleVault(base: string, jpg: Buffer, extra: Record<string, string | Buffer> = {}): Record<string, string | Buffer> {
  const files: Record<string, string | Buffer> = { [IMG]: jpg, ...extra }
  for (const t of [3, 9, 15]) files[`${ATT}/${fmt(t).replace(':', '-')}.jpg`] = jpg
  for (const p of POSITIONS) files[noteOf(p)] = sampleDoc(base, titleOf(p))
  return files
}

// ---------------------------------------------------------------- 编辑器

type Snap = {
  text: string
  head: number
  /** 相邻两块卡片类块之间那几行空行画出来一共多高（像素） */
  gaps: { a: string; b: string; px: number; at: number }[]
  /** 光标画在哪（竖直方向） */
  caret: { top: number; bottom: number } | null
  focus: boolean
  /** 焦点在哪张表格的格子里（那张表格在编辑器里的起点）；不在格子里是 null */
  cellAt: number | null
}

/** 一块是什么：卡片类（视频卡、时刻、问答、提示块 / 引用、图、表格、白板卡、数据库）还是正文 */
export function kindOf(block: string): string {
  const first = block.split('\n')[0]!.trim()
  if (/^<!--\s*video\b/.test(first)) return '视频卡'
  if (/^<!--\s*moment-ask\b/.test(first)) return '问答'
  if (/^<!--\s*moment\b/.test(first)) return '时刻'
  if (/^>\s*\[!/.test(first)) return '提示块'
  if (/^>/.test(first)) return '引用'
  if (/^!\[[^\]]*\]\([^)]*\)$/.test(first) && block.split('\n').length === 1) return '图'
  if (/^\|/.test(first)) return '表格'
  if (/^```\s*base\b/.test(first)) return '数据库'
  if (/^!?\[\[[^\]]+\]\]$/.test(first) && block.split('\n').length === 1) return '嵌入'
  if (/^(\*\*\*|---|___)$/.test(first)) return '分隔线'
  if (/^```/.test(first)) return '代码'
  if (/^#{1,6}\s/.test(first)) return '标题'
  if (/^\s*([-*+]|\d+\.)\s/.test(first)) return '列表'
  return '正文'
}
export const isCard = (kind: string) => !['正文', '标题', '列表'].includes(kind)

/** 按空行切成块：每块的起止（文本位置）；fence 里的空行不切 */
export function blocksOf(text: string): { from: number; to: number; text: string; kind: string }[] {
  const out: { from: number; to: number; text: string; kind: string }[] = []
  const lines = text.split('\n')
  let pos = 0
  let cur: { from: number; to: number } | null = null
  let fence = false
  for (const l of lines) {
    const blank = l.trim() === ''
    if (/^\s*```/.test(l)) fence = !fence
    if (blank && !fence) {
      if (cur) out.push({ ...cur, text: text.slice(cur.from, cur.to), kind: kindOf(text.slice(cur.from, cur.to)) })
      cur = null
    } else if (cur) cur.to = pos + l.length
    else cur = { from: pos, to: pos + l.length }
    pos += l.length + 1
  }
  if (cur) out.push({ ...cur, text: text.slice(cur.from, cur.to), kind: kindOf(text.slice(cur.from, cur.to)) })
  // frontmatter 不算一块
  return out.filter((b) => !b.text.startsWith('---\n'))
}

/** 中间那篇的编辑器（表格格子里点进去时格子自己也有一个小编辑器 .cm-cellbox，不算） */
export const mainEditor = (page: Page) => pane(page).locator('.cm-editor:not(.cm-cellbox)').first()
export const mainContent = (page: Page) => mainEditor(page).locator('> .cm-scroller > .cm-content')

/** 编辑器此刻：md 原文、光标、卡片类块画在哪 */
export async function snap(page: Page): Promise<Snap> {
  const kinds = await mainEditor(page)
    .evaluate((el) => (el as HTMLElement & { cnText: string }).cnText)
  const bl = blocksOf(kinds)
  const pairs: { a: string; b: string; at: number; from: number; to: number }[] = []
  for (let i = 0; i + 1 < bl.length; i++)
    // 挂在回答下面的旁支（> [!side]，task-f4tbd）：编辑器把回答后面那个空行连同旁支画成一张卡、贴着回答，那一行的高是整张旁支卡，不是缝
    if (isCard(bl[i]!.kind) && isCard(bl[i + 1]!.kind) && !/^>\s*\[!side\]/.test(bl[i + 1]!.text)) pairs.push({ a: bl[i]!.kind, b: bl[i + 1]!.kind, at: bl[i]!.to, from: bl[i]!.to + 1, to: bl[i + 1]!.from - 1 })
  return mainContent(page).evaluate(async (el, pairs) => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const v = (el as HTMLElement & { cmTile: { view: any } }).cmTile.view
    const head = v.state.selection.main.head as number
    const c = v.coordsAtPos(head)
    // 两块卡之间的空行：一行一行量高（缝 12 像素左右，多一个空段落就多一行字高）
    const gaps = pairs.map((p) => {
      let px = 0
      for (let q = p.from; q <= p.to; ) {
        const line = v.state.doc.lineAt(q)
        px += v.lineBlockAt(line.from).height
        q = line.to + 1
      }
      return { a: p.a, b: p.b, at: p.at, px: Math.round(px) }
    })
    const box = (document.activeElement as HTMLElement | null)?.closest('.cm-cellbox')?.closest('.cm-table')
    const cellAt = box ? (v.posAtDOM(box) as number) : null
    return { text: v.state.doc.toString() as string, head, focus: v.hasFocus as boolean, caret: c ? { top: c.top, bottom: c.bottom } : null, gaps, cellAt }
  }, pairs)
}

const cardGaps = (s: Snap) => s.gaps

// ---------------------------------------------------------------- 放光标（真点）

/** 块缝那一格：真点在缝上时光标去了哪（交付页写） */
export let gapClick = ''

/** 把光标放到 pos 这一种位置：真点那一处；返回这时编辑器的样子 */
export async function placeCursor(page: Page, pos: Pos): Promise<Snap> {
  const ed = mainContent(page)
  if (pos === '块里') {
    await ed.getByText('任何一个向量都能写成').click()
    await page.keyboard.press('End')
  } else if (pos === '格子里') {
    await ed.locator('.cm-table td, .cm-table [role=cell], .cm-table .cell').filter({ hasText: '(1, -2)' }).first().click()
  } else if (pos === '块缝') {
    // 00:09 和 00:15 两张时刻卡中间那道缝：点在两张卡之间的空白里（截图 556 的位置）
    const y = await ed.evaluate(async (el, key) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const v = (el as HTMLElement & { cmTile: { view: any } }).cmTile.view
      const text = v.state.doc.toString() as string
      const at = text.indexOf(`<!-- moment video=${key} t=15 `)
      const gap = text.lastIndexOf('\n\n', at) + 1
      v.dispatch({ effects: (v.constructor as { scrollIntoView(p: number, o: object): unknown }).scrollIntoView(gap, { y: 'center' }) })
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const r = v.coordsAtPos(gap)
      return r ? (r.top + r.bottom) / 2 : null
    }, VKEY)
    if (y === null) throw new Error('块缝那一行没画出来')
    const box = (await ed.boundingBox())!
    await page.mouse.click(box.x + 60, y)
    await page.waitForTimeout(150)
    // 缝上光标不停（gap-lines.ts）：点下去光标被挪到别处。截图 556 里光标是插完以后被放进缝里的：照那个样子直接放进缝里
    gapClick = headWhere(await snap(page))
    await ed.evaluate((el, key) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const v = (el as HTMLElement & { cmTile: { view: any } }).cmTile.view
      const text = v.state.doc.toString() as string
      const at = text.indexOf(`<!-- moment video=${key} t=15 `)
      v.dispatch({ selection: { anchor: text.lastIndexOf('\n\n', at) + 1 } })
    }, VKEY)
  } else {
    await ed.getByText('最后一句：下次看 3D 的情况。').click()
    await page.keyboard.press('Meta+ArrowDown')
  }
  await page.waitForTimeout(150)
  return snap(page)
}

/** 拖东西进来时松手的地方（窗口坐标）：AI 回答块的字上、表格格子上、两张卡之间的缝上、最后一段下面 */
export async function pointOf(page: Page, pos: Pos): Promise<{ x: number; y: number }> {
  const ed = mainContent(page)
  const center = async (l: ReturnType<Page['locator']>) => {
    await l.scrollIntoViewIfNeeded()
    const b = (await l.boundingBox())!
    return { x: b.x + Math.min(40, b.width / 2), y: b.y + b.height / 2 }
  }
  if (pos === '块里') return center(ed.getByText('任何一个向量都能写成'))
  if (pos === '格子里') return center(ed.locator('.cm-table td').filter({ hasText: '(1, -2)' }).first())
  if (pos === '文末') {
    const p = await center(ed.getByText('最后一句：下次看 3D 的情况。'))
    return { x: p.x, y: p.y + 26 }
  }
  const y = await ed.evaluate(async (el, key) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const v = (el as HTMLElement & { cmTile: { view: any } }).cmTile.view
    const text = v.state.doc.toString() as string
    const gap = text.lastIndexOf('\n\n', text.indexOf(`<!-- moment video=${key} t=15 `)) + 1
    v.dispatch({ effects: (v.constructor as { scrollIntoView(p: number, o: object): unknown }).scrollIntoView(gap, { y: 'center' }) })
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const r = v.coordsAtPos(gap)
    return r ? (r.top + r.bottom) / 2 : 0
  }, VKEY)
  const box = (await ed.boundingBox())!
  return { x: box.x + 60, y }
}

/** 这个位置插进来的应该紧跟在哪一块后面：AI 回答块、表格、00:09 那张时刻卡、最后一段 */
function expectedPrev(base: string, title: string, pos: Pos): string {
  const b = sampleBlocks(base, title)
  return pos === '块里' ? AI_ANSWER : pos === '格子里' ? TABLE : pos === '块缝' ? momentBlock(base, 9) : b[b.length - 1]!
}

// ---------------------------------------------------------------- 六项检查

export interface Cell {
  entry: string
  pos: Pos | '—'
  ok: boolean
  /** 每项过没过：true / 失败那句 / null（这一格不适用） */
  checks: Record<'1' | '2' | '3' | '4' | '5' | '6' | '7', true | string | null>
  /** 插完光标在哪（大白话），交付页用 */
  caret: string
  /** 插进来那段落在哪一块后面 */
  landed: string
  /** 插之前（放好光标时）光标在哪 */
  start?: string
  /** 这一格不适用（比如这里打「/」不出菜单）：为什么 */
  na?: string
}

const short = (s: string, n = 28) => {
  const l = s.replace(/\s+/g, ' ').trim()
  return [...l].length > n ? [...l].slice(0, n).join('') + '…' : l
}

/** 两版字的差别：从哪开始、加了什么（前后各相同的部分去掉） */
export function added(before: string, after: string): { at: number; text: string } {
  let a = 0
  while (a < before.length && before[a] === after[a]) a++
  let b = 0
  while (b < before.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++
  return { at: a, text: after.slice(a, after.length - b) }
}

/**
 * 插进来的那一段（按块认）：插之后多出来的块（插之前没有、也不是原来哪一块劈开剩下的半截），从带 sig 的那块往前后接上挨着的新块
 */
export function insertedOf(before: string, now: string, has: (t: string) => boolean): { at: number; text: string } {
  const old = blocksOf(before).map((b) => b.text)
  const fresh = blocksOf(now).map((b) => ({ ...b, fresh: !old.includes(b.text) && !old.some((o) => o.includes(b.text)) }))
  let i = fresh.findIndex((b) => b.fresh && has(b.text))
  if (i < 0) i = fresh.findIndex((b) => b.fresh)
  if (i < 0) return added(before, now)
  let a = i
  let z = i
  while (a > 0 && fresh[a - 1]!.fresh) a--
  while (z + 1 < fresh.length && fresh[z + 1]!.fresh) z++
  return { at: fresh[a]!.from, text: now.slice(fresh[a]!.from, fresh[z]!.to) }
}

/** 一块的名字（交付页上写「落在哪一块后面」） */
const nameOf = (b: { kind: string; text: string }) => {
  if (b.kind === '时刻') return `时刻 ${/t=([\d.]+)/.exec(b.text)?.[1] ?? ''} 秒`
  if (b.kind === '正文' || b.kind === '标题') return `「${short(b.text.replace(/^#+\s*/, ''), 10)}」`
  return b.kind
}

const startOf = (o: { pos: string; before: Snap }) => (o.pos === '块缝' && gapClick ? `点在缝上光标去了${gapClick}，照截图 556 放回缝里：` : '') + headWhere(o.before)

/** 光标在哪（插之前，大白话）：在哪一块里、或者哪两块之间 */
export function headWhere(s: Snap): string {
  if (s.cellAt !== null) return '表格格子里（中间那篇自己的光标在' + headWhere({ ...s, cellAt: null }) + '）'
  const blocks = blocksOf(s.text)
  const inBlock = blocks.find((b) => s.head >= b.from && s.head <= b.to)
  if (inBlock) return `${nameOf(inBlock)}里${s.head === inBlock.to ? '（末尾）' : ''}`
  const before = [...blocks].reverse().find((b) => b.to < s.head)
  const after = blocks.find((b) => b.from > s.head)
  return `${before ? nameOf(before) : '开头'}和${after ? nameOf(after) : '文末'}之间的空行`
}

/** 光标在哪（大白话） */
function caretWhere(s: Snap, add: { at: number; text: string }): string {
  if (s.cellAt !== null) {
    const t = blocksOf(s.text).find((b) => b.kind === '表格' && s.cellAt! >= b.from - 1 && s.cellAt! <= b.to)
    return t && t.from >= add.at && t.to <= add.at + add.text.length ? '新插的表格格子里' : '原来那张表格的格子里'
  }
  const blocks = blocksOf(s.text)
  const inBlock = blocks.find((b) => s.head >= b.from && s.head <= b.to)
  const end = add.at + add.text.trimEnd().length
  if (inBlock) {
    const mine = inBlock.from >= add.at && inBlock.to <= add.at + add.text.length
    return mine ? `插进来那块的末尾` : `${nameOf(inBlock)}里`
  }
  const before = [...blocks].reverse().find((b) => b.to < s.head)
  const after = blocks.find((b) => b.from > s.head)
  const tag = `${before ? nameOf(before) : '开头'}和${after ? nameOf(after) : '文末'}之间的空行`
  return s.head >= end && (!after || after.from > end) ? tag : tag
}

/**
 * 插完以后的六项检查。
 * before：插之前编辑器的样子；sig：插进来的那段里一定有的字；opts.cursor：这个入口插在光标处（第 3 项才适用）；
 * opts.typeAt：第 6 项去哪打字（默认「我的想法」那段末尾）
 */
export async function checkInsert(
  run: Running,
  o: { entry: string; pos: Pos | '—'; path: string; before: Snap; sig: string | RegExp; base: string; title: string; cursor: boolean; wait?: number; at?: boolean; keep?: boolean },
): Promise<Cell> {
  const { page, vault } = run
  const has = (t: string) => (typeof o.sig === 'string' ? t.includes(o.sig) : o.sig.test(t))
  const checks: Cell['checks'] = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null }
  const file = () => readFileSync(join(vault, o.path), 'utf8')
  // 等插进来（编辑器里出现那段）
  const came = await expect
    .poll(async () => has((await snap(page)).text), { timeout: o.wait ?? 15_000 })
    .toBe(true)
    .then(
      () => true,
      () => false,
    )
  const after = await snap(page)
  if (!came) {
    checks[5] = '编辑器里没有插进来的那段'
    const cell: Cell = { entry: o.entry, pos: o.pos, ok: false, checks, caret: '—', landed: '没插进去', start: startOf(o) }
    await shoot(run, o.entry, o.pos)
    record(cell)
    return cell
  }
  await page.waitForTimeout(300)
  await waitSaved(page).catch(() => {})
  const now = await snap(page)
  const add = insertedOf(o.before.text, now.text, has)
  const disk = file()
  await shoot(run, o.entry, o.pos)

  // 1 不劈开别的块：样本里每一块原样还在
  const broken = sampleBlocks(o.base, o.title)
    .slice(1)
    .filter((b) => !disk.includes(b))
  checks[1] = broken.length ? `劈开了${[...new Set(broken.map((b) => kindOf(b)))].join('、')}（${short(broken[0]!, 16)}）` : true

  // 2 不出空缝、缝不撑高
  const blocks = blocksOf(disk)
  const lines = disk.split('\n')
  let extra: string | null = null
  for (let i = 0; i + 1 < blocks.length; i++) {
    const A = blocks[i]!
    const B = blocks[i + 1]!
    if (!isCard(A.kind) || !isCard(B.kind)) continue
    const blank = disk.slice(A.to, B.from).split('\n').length - 2
    if (blank > 1) {
      extra = `${nameOf(A)}和${nameOf(B)}之间多了 ${blank - 1} 个空段落`
      break
    }
  }
  void lines
  const base = Math.max(0, ...cardGaps(o.before).map((g) => g.px))
  const tall = cardGaps(now).find((g) => g.px > base + 8)
  checks[2] = extra ?? (tall ? `${tall.a}和${tall.b}之间的缝 ${tall.px} 像素（原来最大 ${base}）` : true)

  // 3 光标落在刚插进来那块后面，不在两张卡之间的缝里
  if (o.cursor) {
    const bl = blocksOf(now.text)
    const end = add.at + add.text.trimEnd().length
    const next = bl.find((b) => b.from >= end && !(b.from >= add.at && b.to <= add.at + add.text.length))
    const prevB = [...bl].reverse().find((b) => b.to <= now.head)
    const nextB = bl.find((b) => b.from > now.head)
    const inside = bl.find((b) => now.head >= b.from && now.head <= b.to)
    const inGap = !inside && prevB && nextB && isCard(prevB.kind) && isCard(nextB.kind)
    if (now.cellAt !== null) {
      const t = bl.find((b) => b.kind === '表格' && now.cellAt! >= b.from - 1 && now.cellAt! <= b.to)
      checks[3] = t && t.from >= add.at && t.to <= add.at + add.text.length ? true : `光标在另一张表格（${t ? short(t.text, 12) : '?'}）的格子里`
    } else if (inGap) checks[3] = `光标停在${nameOf(prevB!)}和${nameOf(nextB!)}之间的缝里`
    // 不动光标的入口（记下这一刻按时间排，和光标无关）：只看光标没停在缝里、没被带进插进来那块
    else if (o.keep) checks[3] = now.head > add.at && now.head < end ? '光标被带进了插进来那块' : true
    else if (now.head < end) checks[3] = `光标没跟到插进来那块后面（停在${caretWhere(now, add)}）`
    else if (next && now.head > next.from) checks[3] = `光标跑到了${nameOf(next)}后面`
    else checks[3] = true
  }

  // 光标真在哪：编辑器有焦点时打一个字看它落在哪（落进新插的那块里，比如新表格第一格，算光标在那块里），再退格拿掉
  let typed = ''
  if (o.cursor && (await page.evaluate(() => !!document.activeElement?.closest('.pane:not([hidden]) .cm-editor')))) {
    await page.keyboard.type('Ⓣ')
    await page.waitForTimeout(250)
    const t = (await snap(page)).text
    const i = t.indexOf('Ⓣ')
    // 落在表格行尾外面（「| a | b |Ⓣ」）不算进了表格：那是接在表格最后一行后面，表格坏了
    const tLine = i < 0 ? '' : t.slice(t.lastIndexOf('\n', i) + 1, (t.indexOf('\n', i) + 1 || t.length + 1) - 1)
    const pastRow = tLine.trimStart().startsWith('|') && !tLine.trimEnd().endsWith('|')
    const inAdd = !pastRow && i >= add.at && i <= add.at + add.text.trimEnd().length + 1
    const tb = blocksOf(t)
    const own = tb.find((b) => i >= b.from && i <= b.to)
    const around = () => {
      const p = [...tb].reverse().find((b) => b.to < own!.from)
      const n = tb.find((b) => b.from > own!.to)
      return `${p ? nameOf(p) : '开头'}和${n ? nameOf(n) : '文末'}之间`
    }
    typed = i < 0 ? '打的字不见了' : pastRow ? '打字接在了表格最后一行后面' : inAdd ? '打字进了插进来那块里' : own && own.text.trim() === 'Ⓣ' ? `打字新起了一段，在${around()}` : `打字落在${own ? nameOf(own) : '?'}里`
    if (inAdd && checks[3] !== true) checks[3] = true
    if (pastRow) checks[3] = '打的字接在了表格最后一行后面（光标不在格子里）'
    await page.keyboard.press('Backspace')
    await page.waitForTimeout(150)
  } else if (o.cursor) typed = '焦点不在文档里'

  // 4 时刻按时间排
  const ts = [...disk.matchAll(/<!--\s*moment(?:-ask)?\s+video=\S+\s+t=([\d.]+)\s*-->/g)].map((m) => Number(m[1]))
  const sorted = ts.every((t, i) => i === 0 || t >= ts[i - 1]!)
  checks[4] = /moment/.test(add.text) ? (sorted ? true : `时刻顺序乱了：${ts.map((t) => fmt(Math.round(t))).join(' → ')}`) : null

  // 5 一条不丢：编辑器里、文件里都有
  const body = add.text.trim()
  checks[5] = !has(disk) ? '文件里没有插进来的那段' : body && !disk.includes(body.split('\n')[0]!) ? '文件里插进来的那段不全' : true

  // 落在哪一块后面
  const bl = blocksOf(now.text)
  const prev = [...bl].reverse().find((b) => b.to < add.at)
  const landed = prev ? `${nameOf(prev)}后面` : '开头'
  // 7 插对地方：插在光标（松手处、指着的）那一块后面，不在别处
  if (o.pos !== '—' && o.at !== false) {
    const want = expectedPrev(o.base, o.title, o.pos)
    const wantName = nameOf({ kind: kindOf(want), text: want })
    checks[7] = prev && prev.text === want ? true : prev && want.includes(prev.text) ? `插进了${wantName}中间` : `插到了${landed}（应在${wantName}后面）`
  }
  const caret = caretWhere(now, add)

  // 6 编辑器存盘不盖掉：在「我的想法」那段末尾打几个字、等存盘（插进来那段认它第一行：上面试打字可能换掉了新表格的第一格）
  const keep = (await snap(page)).text.slice(add.at).split('\n')[0]!
  await mainContent(page).getByText('我的想法：矩阵就是记下基向量落到哪。').click()
  await page.keyboard.press('End')
  await page.keyboard.type('（补一句）')
  await waitSaved(page).catch(() => {})
  await page.waitForTimeout(1200)
  await waitSaved(page).catch(() => {})
  const disk2 = file()
  const ed2 = (await snap(page)).text
  checks[6] = !disk2.includes('（补一句）') ? '打的字没存进文件' : !disk2.includes(keep) ? '插进来的那段被存盘盖掉了' : !ed2.includes(keep) ? '编辑器里插进来的那段没了' : true

  const ok = Object.values(checks).every((c) => c === null || c === true)
  const cell: Cell = { entry: o.entry, pos: o.pos, ok, checks, caret: typed ? `${caret}（${typed}）` : caret, landed, start: startOf(o) }
  void after
  record(cell)
  return cell
}

// ---------------------------------------------------------------- 记表、截图

export function record(c: Cell) {
  const dir = process.env.CN_MATRIX_OUT
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  const f = join(dir, `${c.entry}.json`)
  let all: Cell[] = []
  try {
    all = JSON.parse(readFileSync(f, 'utf8')) as Cell[]
  } catch {
    // 第一格
  }
  all = all.filter((x) => x.pos !== c.pos)
  all.push(c)
  writeFileSync(f, JSON.stringify(all, null, 2))
}

/** 插完截一张（CN_SHOTS 给了才截）：整个窗口，右栏网页也在里面 */
export async function shoot(run: Running, entry: string, pos: string) {
  const dir = process.env.CN_SHOTS
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await run.page.waitForTimeout(300)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(dir, `${entry}-${pos}${process.env.CN_MATRIX_SKIN ? '-' + process.env.CN_MATRIX_SKIN : ''}.png`), Buffer.from(b64, 'base64'))
}

/** 一行话说这一格：交付页、报错用 */
export const cellLine = (c: Cell) =>
  c.na ? `${c.entry} × ${c.pos}：不适用 · ${c.na}` : `${c.entry} × ${c.pos}（插前光标：${c.start ?? '—'}；落在${c.landed}；插后光标：${c.caret}）：${c.ok ? '过' : '挂'}${c.ok ? '' : ' · ' + Object.entries(c.checks).filter(([, v]) => typeof v === 'string').map(([k, v]) => `${k} ${v}`).join('；')}`
