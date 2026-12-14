// 白板手写转成文字（task-276m4）主进程这边：
// - 交给识别的图：白底黑色、每笔一样粗（1 点、2 倍像素），不照真实笔宽和颜色（识别评估 41mg 3.2）；
// - Vision 后备：细线认一遍，认出来没汉字再只开英文、正常粗细认一遍（41mg 3.1）；
// - 交给 AI 的话：不用被 Opus 5.5 拦过的说法（实测见下面「提示词」那一组）；读回答；
// - AI 调 board_ink_to_text：一块一张卡，位置行记 ink-from，笔迹文件一个字节不动；转过的不再转
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodePoints, groupStrokeIds, inkSig, inkSourceOf, splitDoc } from '@cn/format'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, shell: {}, app: { getPath: () => tmpdir(), getVersion: () => '0', isPackaged: false } }))

const { inkLines, inkReadPng, takenOnBoard } = await import('../src/main/agent/board-ink')
const { INK_PROMPT, readAnswer, visionRead } = await import('../src/main/ink-read')
const { runTool } = await import('../src/main/agent/tools')
const { inkBlocksToRead } = await import('../src/main/ink-text')
const { Vault } = await import('../src/main/vault')

const bases: string[] = []
afterEach(() => {
  for (const b of bases.splice(0)) rmSync(b, { recursive: true, force: true })
})

const pt = (x: number, y: number, w = 3.4) => ({ x, y, w, f: 0.5, t: 0, az: 0, al: Math.PI / 2, h: w, o: 1 })
const stroke = (id: string, g: string, pts: [number, number][], c = '#1e4aa4') => `{"id":"${id}","g":"${g}","pen":"pen","c":"${c}","p":"${encodePoints(pts.map(([x, y]) => pt(x, y, 6.8)))}"}`
/** 一横（100 长）和一竖，一组；另一组离得远 */
const INK = ['{"ink":1}', '{"g":"g1","x":100,"y":100}', stroke('a1', 'g1', [[0, 0], [100, 0]]), stroke('a2', 'g1', [[50, -20], [50, 30]]), '{"g":"g2","x":900,"y":700}', stroke('b1', 'g2', [[0, 0], [60, 0]]), ''].join('\n')
const BOARD_MD = ['---', 'type: board', '---', '', '<!-- card id=d1 x=1200 y=80 -->', '甲', ''].join('\n')

/** PNG 解开成灰度（只认我们自己写的 8 位 RGB、不隔行） */
function pixels(png: Buffer): { w: number; h: number; at(x: number, y: number): number } {
  const w = png.readUInt32BE(16)
  const h = png.readUInt32BE(20)
  let i = 8
  const parts: Buffer[] = []
  while (i < png.length) {
    const len = png.readUInt32BE(i)
    if (png.toString('ascii', i + 4, i + 8) === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + len))
    i += 12 + len
  }
  const raw = inflateSync(Buffer.concat(parts))
  const row = w * 3 + 1
  return { w, h, at: (x, y) => raw[y * row + 1 + x * 3]! }
}

describe('交给识别的图', () => {
  const lines = inkLines(INK, new Map()).filter((l) => l.g === 'g1')

  it('白底黑色、每笔 1 点粗（2 倍像素约 2 像素），不照笔宽 6.8 和蓝色画', () => {
    const p = pixels(inkReadPng(lines)!)
    // 四周空 16 点、2 倍像素：横线在 y = (0 - (-20) + 16) × 2 = 72 附近
    const col = 2 * (16 + 20)
    let dark = 0
    for (let y = 0; y < p.h; y++) if (p.at(2 * 16 + 20, y) < 128) dark++
    expect(dark).toBeGreaterThanOrEqual(2)
    expect(dark).toBeLessThanOrEqual(3)
    // 黑的（不是蓝）：最深的那一点 R 通道接近 0
    let min = 255
    for (let y = col - 4; y <= col + 4; y++) min = Math.min(min, p.at(2 * 16 + 20, y))
    expect(min).toBeLessThan(40)
  })

  it('同一笔给 2.8 点粗（Vision 只认英文那一遍）：比细线粗', () => {
    const p = pixels(inkReadPng(lines, { width: 2.8 })!)
    let dark = 0
    for (let y = 0; y < p.h; y++) if (p.at(2 * 16 + 20, y) < 128) dark++
    expect(dark).toBeGreaterThanOrEqual(5)
  })

  it('一笔都没有：null', () => {
    expect(inkReadPng([])).toBeNull()
  })
})

describe('Vision 后备', () => {
  const lines = inkLines(INK, new Map()).filter((l) => l.g === 'g1')

  it('认出来有汉字：只认一遍（中文、英文一起）', async () => {
    const calls: (readonly string[] | undefined)[] = []
    const r = await visionRead(lines, async (_p, langs) => (calls.push(langs), '牛二 F=ma'))
    expect(r).toBe('牛二 F=ma')
    expect(calls).toEqual([undefined])
  })

  it('没汉字：只开英文再认一遍，用它的结果；图换成正常粗细', async () => {
    const ink: number[] = []
    const calls: (readonly string[] | undefined)[] = []
    const r = await visionRead(lines, async (p, langs) => {
      calls.push(langs)
      const px = pixels(readFileSync(p))
      let n = 0
      for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) if (px.at(x, y) < 128) n++
      ink.push(n)
      return langs ? 'Valhalla' : 'Valhallo'
    })
    expect(r).toBe('Valhalla')
    expect(calls).toEqual([undefined, ['en-US']])
    // 英文那一遍的线粗（2.8 点）：墨多一倍以上
    expect(ink[1]!).toBeGreaterThan(ink[0]! * 2)
  })

  it('英文那一遍什么都没认出：用第一遍的', async () => {
    expect(await visionRead(lines, async (_p, langs) => (langs ? '' : '12:30'))).toBe('12:30')
  })
})

describe('提示词和读回答', () => {
  // 2026-12-14 实测（claude 2.1.346，照 claudeArgs「只聊天」带一张图，scripts 在交付页「准确率」一节）：
  // 这一版提示词 Opus 5.5 中文 3 张、混排 2 张、公式 2 张、英文 1 张全部照常回答，没有一张被拦（评估时第一版中文两批被拦）；Sonnet 同样 8 张都答了。
  // CN_REAL_AI=1 时下面那一条真问一次 Opus（花钱，平时不跑）
  it('不用被 Opus 拦过的说法（「原样」「看不清的字写最可能的那个」），要识别、要 LaTeX、没字给 <none>', () => {
    expect(INK_PROMPT).not.toMatch(/原样|看不清的字/)
    expect(INK_PROMPT).toMatch(/^识别图里的手写字，输出识别结果/)
    expect(INK_PROMPT).toContain('LaTeX')
    expect(INK_PROMPT).toContain('<none>')
  })

  it('读回答：去掉代码块、「识别结果：」开头；<none> 是没字', () => {
    expect(readAnswer('```\n牛二 $F=ma$\n```')).toBe('牛二 $F=ma$')
    expect(readAnswer('识别结果：\nHello')).toBe('Hello')
    expect(readAnswer('<none>')).toBe('')
    expect(readAnswer('  \n')).toBe('')
  })

  it.runIf(process.env.CN_REAL_AI === '1')(
    '真问 Opus 5.5 一次：中文手写不被拦，答出字',
    async () => {
      const { claudeEngine } = await import('@cn/ai-engines')
      const { INK_SYSTEM } = await import('../src/main/ink-read')
      const png = inkReadPng(lines4zh())!
      const r = await claudeEngine().run({ prompt: INK_PROMPT, system: INK_SYSTEM, cwd: tmpdir(), signal: AbortSignal.timeout(120_000), onText: () => undefined, model: 'claude-opus-5-5', images: [{ mime: 'image/png', data: png.toString('base64'), path: '' }] })
      expect(readAnswer(r.text)).not.toBe('')
      expect(r.text).not.toMatch(/internal reasoning|内部推理|can't help|无法/i)
    },
    180_000,
  )
})

/** 「十」字两笔（真问 Opus 那一条用） */
function lines4zh() {
  const ink = ['{"ink":1}', '{"g":"z1","x":0,"y":0}', stroke('z1a', 'z1', [[0, 40], [80, 40]]), stroke('z1b', 'z1', [[40, 0], [40, 90]]), ''].join('\n')
  return inkLines(ink, new Map())
}

function vaultWith(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'cn-ink-text-'))
  bases.push(root)
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true })
    writeFileSync(join(root, p), t)
  }
  execFileSync('git', ['init', '-q', '-b', 'main', root])
  return new Vault(root)
}

describe('AI 调 board_ink_to_text：和白板上点「转成文字」同一个识别、同一种卡', () => {
  const PATH = '项目/白板.md'
  const INK_PATH = '附件/项目/白板/笔迹.ink'

  function host(v: InstanceType<typeof Vault>, read: (groups: string[]) => string) {
    const reads: string[][] = []
    const pend: { key: string; state: string; at: { x: number; y: number }; groups: string[]; body?: string }[] = []
    const h = {
      readNote: async (p: string) => (await v.read(p)).text,
      editNote: async (p: string, change: (t: string) => string) => {
        const cur = (await v.read(p)).text
        writeFileSync(join(v.root, p), change(cur))
      },
      measure: async () => ({}),
      context: async () => ({ tab: { type: 'note', path: PATH, board: true, title: '白板' }, web: { open: false } }),
      ink: {
        blocks: (p: string, groups?: string[]) => inkBlocksToRead(v, p, groups),
        read: async (_p: string, groups: string[]) => {
          reads.push(groups)
          return { text: read(groups), by: 'Claude Code · Sonnet', sig: inkSig(groupStrokeIds(readFileSync(join(v.root, INK_PATH), 'utf8'), groups)) }
        },
        taken: (p: string) => takenOnBoard(v, p),
        pending: (e: (typeof pend)[number]) => pend.push(e),
      },
    }
    return { h: h as never, reads, pend }
  }

  it('两块手写各转成一张卡：放在手写右边，位置行记 ink-from；笔迹文件一个字节不动；再调一次不再转', async () => {
    const v = vaultWith({ [PATH]: BOARD_MD, [INK_PATH]: INK })
    const { h, reads } = host(v, (g) => (g[0] === 'g1' ? '牛二 $F = ma$' : 'Valhalla'))
    const r = await runTool('board_ink_to_text', {}, h)
    expect(String(typeof r === 'string' ? r : r.text)).toContain('转成了 2 张卡')
    expect(reads).toEqual([['g1'], ['g2']])
    const md = readFileSync(join(v.root, PATH), 'utf8')
    expect(md.startsWith(BOARD_MD)).toBe(true)
    const b = splitDoc(md)
    const made = b.placed.filter((u) => inkSourceOf(u.attrs))
    expect(made.map((u) => [u.text, inkSourceOf(u.attrs)!.groups])).toEqual([
      ['牛二 $F = ma$', ['g1']],
      ['Valhalla', ['g2']],
    ])
    // g1 占 x 100–200（加上笔宽），卡在右边空 24、顶对齐
    const g1 = made[0]!.place!
    expect(g1.x).toBeGreaterThanOrEqual(200 + 24)
    expect(g1.x).toBeLessThan(200 + 24 + 8)
    expect(g1.y).toBeLessThanOrEqual(100 - 20)
    expect(readFileSync(join(v.root, INK_PATH), 'utf8')).toBe(INK)
    // 再调一次：都转过了
    const again = await runTool('board_ink_to_text', {}, h)
    expect(String(typeof again === 'string' ? again : again.text)).toContain('没有还没转成文字的手写')
    expect(readFileSync(join(v.root, PATH), 'utf8')).toBe(md)
  })

  it('只转给的那几组；认不出字的那块不写卡，照实说', async () => {
    const v = vaultWith({ [PATH]: BOARD_MD, [INK_PATH]: INK })
    const { h } = host(v, () => '')
    const r = await runTool('board_ink_to_text', { groups: ['g2'] }, h)
    expect(String(typeof r === 'string' ? r : r.text)).toContain('组 g2：未识别到文字')
    expect(readFileSync(join(v.root, PATH), 'utf8')).toBe(BOARD_MD)
  })

  it('board_list：手写那一块标着转成了哪张卡，卡片带 inkFrom', async () => {
    const v = vaultWith({ [PATH]: BOARD_MD, [INK_PATH]: INK })
    const { h } = host(v, () => '甲乙')
    await runTool('board_ink_to_text', { groups: ['g1'] }, h)
    const { contentWithInk } = await import('../src/main/note-content')
    const list = await runTool('board_list', { path: PATH }, { ...(h as object), content: (p: string) => contentWithInk(v, p) } as never)
    const j = JSON.parse(typeof list === 'string' ? list : list.text) as { cards: { id: string; inkFrom?: string[] }[]; ink: { regions: { groups: string[]; text?: string }[] } }
    const card = j.cards.find((c) => c.inkFrom)!
    expect(card.inkFrom).toEqual(['g1'])
    expect(j.ink.regions.find((x) => x.groups.includes('g1'))!.text).toBe(card.id)
    expect(j.ink.regions.find((x) => x.groups.includes('g2'))!.text).toBeUndefined()
  })
})

describe('AI 调 board_ink_to_text：白板上也出「正在转换…」的卡；补写过的再转一张（task-276m4）', () => {
  const PATH = '项目/白板.md'
  const INK_PATH = '附件/项目/白板/笔迹.ink'
  const vault = () => {
    const root = mkdtempSync(join(tmpdir(), 'cn-ink-text-'))
    bases.push(root)
    mkdirSync(join(root, '项目'), { recursive: true })
    mkdirSync(join(root, '附件/项目/白板'), { recursive: true })
    writeFileSync(join(root, PATH), BOARD_MD)
    writeFileSync(join(root, INK_PATH), INK)
    execFileSync('git', ['init', '-q', '-b', 'main', root])
    return new Vault(root)
  }
  function host(v: InstanceType<typeof Vault>, read: (groups: string[]) => string) {
    const reads: string[][] = []
    const pend: { key: string; state: string; at: { x: number; y: number }; groups: string[]; body?: string }[] = []
    const plains: string[] = []
    const h = {
      readNote: async (p: string) => (await v.read(p)).text,
      editNote: async (p: string, change: (t: string) => string) => writeFileSync(join(v.root, p), change((await v.read(p)).text)),
      measure: async () => ({}),
      context: async () => ({ tab: { type: 'note', path: PATH, board: true, title: '白板' }, web: { open: false } }),
      ink: {
        blocks: (p: string, groups?: string[]) => inkBlocksToRead(v, p, groups),
        read: async (_p: string, groups: string[]) => {
          reads.push(groups)
          return { text: read(groups), by: 'Claude Code · Sonnet', sig: inkSig(groupStrokeIds(readFileSync(join(v.root, INK_PATH), 'utf8'), groups)) }
        },
        taken: (p: string) => takenOnBoard(v, p),
        pending: (e: (typeof pend)[number]) => pend.push(e),
        plain: (before: string, after: string) => plains.push(after.slice(before.length)),
      },
    }
    return { h: h as never, reads, pend, plains }
  }

  it('每一块先出 wait（定好的位置），写好卡再 done（带正文）；卡就落在 wait 那个位置', async () => {
    const v = vault()
    const { h, pend, plains } = host(v, (g) => (g[0] === 'g1' ? '牛二' : 'Valhalla'))
    await runTool('board_ink_to_text', {}, h)
    // 写进去的两张卡都报给主进程：这一轮结束不包成「AI 写的」块
    expect(plains.map((x) => x.trim().split('\n').pop())).toEqual(['牛二', 'Valhalla'])
    expect(pend.map((e) => [e.groups.join(','), e.state])).toEqual([
      ['g1', 'wait'],
      ['g1', 'done'],
      ['g2', 'wait'],
      ['g2', 'done'],
    ])
    expect(pend[1]!.body).toBe('牛二')
    const placed = splitDoc(readFileSync(join(v.root, PATH), 'utf8')).placed.filter((u) => inkSourceOf(u.attrs))
    expect(placed.map((u) => ({ x: u.place!.x, y: u.place!.y }))).toEqual([pend[0]!.at, pend[2]!.at])
  })

  it('出错、没认出字：wait 以后是 err，不写卡', async () => {
    const v = vault()
    const { h, pend } = host(v, (g) => {
      if (g[0] === 'g1') throw new Error('等了 300 秒没回应')
      return ''
    })
    const r = await runTool('board_ink_to_text', {}, h)
    expect(pend.map((e) => [e.groups.join(','), e.state])).toEqual([
      ['g1', 'wait'],
      ['g1', 'err'],
      ['g2', 'wait'],
      ['g2', 'err'],
    ])
    expect(String(typeof r === 'string' ? r : r.text)).toContain('没认成')
    expect(readFileSync(join(v.root, PATH), 'utf8')).toBe(BOARD_MD)
  })

  it('转过以后在同一组里补写一笔：再调一次只转这一组，另出一张卡，原来那张不动；没变的那组跳过', async () => {
    const v = vault()
    const { h, reads } = host(v, (g) => (g[0] === 'g1' ? (reads.length > 2 ? '牛二 F=ma' : '牛二') : 'Valhalla'))
    await runTool('board_ink_to_text', {}, h)
    const first = readFileSync(join(v.root, PATH), 'utf8')
    // iPad 同步下来：g1 多了一笔
    writeFileSync(join(v.root, INK_PATH), INK.replace('{"g":"g2"', `${stroke('a3', 'g1', [[0, 60], [80, 60]])}\n{"g":"g2"`))
    await runTool('board_ink_to_text', {}, h)
    expect(reads).toEqual([['g1'], ['g2'], ['g1']])
    const md = readFileSync(join(v.root, PATH), 'utf8')
    expect(md.startsWith(first)).toBe(true)
    expect(splitDoc(md).placed.filter((u) => inkSourceOf(u.attrs)).map((u) => u.text)).toEqual(['牛二', 'Valhalla', '牛二 F=ma'])
    // 再调：都转过了
    const again = await runTool('board_ink_to_text', {}, h)
    expect(String(typeof again === 'string' ? again : again.text)).toContain('没有还没转成文字的手写')
  })
})
