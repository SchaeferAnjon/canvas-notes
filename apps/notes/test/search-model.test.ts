// 真的本机小模型（multilingual-e5-small）：模型在 apps/notes/resources/models/（pnpm install 时 scripts/fetch-model.mjs 下好），不联网。
// 1000 篇的测速：CN_BENCH=1 npx vitest run apps/notes/test/search-model.test.ts
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { makeBigVault } from '../e2e/fixtures/big-vault'
import { makeMeaningVault, MISSED, RELATED, UNRELATED } from '../e2e/fixtures/meaning-vault'
import { e5Embedder, type Embedder } from '../src/main/search/embedder'
import { FILLER, Indexer } from '../src/main/search/indexer'
import { readPdfText } from '../src/main/search/pdf-read'
import { Vault } from '../src/main/vault'

const MODEL = join(__dirname, '../resources/models/multilingual-e5-small')
const have = existsSync(join(MODEL, 'onnx', 'model_quantized.onnx'))
if (!have) console.warn(`没有本机模型（${MODEL}），跑一次 node apps/notes/scripts/fetch-model.mjs`)

describe.skipIf(!have)('本机小模型按意思找', () => {
  let root: string
  let e5: Embedder
  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'cn-e5-'))
    e5 = await e5Embedder(MODEL)
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('「矩阵怎么变换」找到写「线性映射」的那篇，「去哪玩」找到爬山', async () => {
    const vault = join(root, '库')
    const put = (p: string, t: string) => {
      mkdirSync(join(vault, p, '..'), { recursive: true })
      writeFileSync(join(vault, p), t)
    }
    put('课程/线性代数/第3讲 笔记.md', '# 线性映射\n\n满足 T(u+v)=T(u)+T(v) 和 T(cv)=cT(v) 的映射叫线性映射，每个线性映射在一组基下都能写成一个矩阵。\n')
    put('生活/周末.md', '周末去爬山，带上水和三明治，山顶看日落。\n')
    put('生活/购物.md', '今天的购物清单：牛奶、鸡蛋、面包。\n')
    put('项目/周报.md', '这周把登录页改完了，下周做支付。\n')
    const ix = new Indexer({ root: vault, userData: join(root, 'ud'), indexDir: join(root, 'ud', 'search'), embedder: e5, readPdf: readPdfText, onStatus: () => undefined })
    await ix.scan()
    expect((await ix.meaning('矩阵怎么变换'))[0]!.path).toBe('课程/线性代数/第3讲 笔记.md')
    expect((await ix.meaning('周末去哪玩'))[0]!.path).toBe('生活/周末.md')
    // 第 4 轮收紧门槛后「买菜」配购物清单只比套话高 0.035，和不沾边的分不开，一条不出（见 indexer MEANING）
    expect(await ix.meaning('买菜')).toEqual([])
    // 不沾边的不硬凑：问线性代数时购物清单不在结果里
    expect((await ix.meaning('矩阵怎么变换')).map((h) => h.path)).not.toContain('生活/购物.md')
  })

  // 每台 Mac 算出一样的向量（task-7nt4e）：onnxruntime 在有 SME 的芯片（M4 起）上默认用 KleidiAI 算 int8 矩阵乘，同一句话的向量和 M1 到 M3 差到 0.002，
  // 意思相近的门槛（indexer MEANING，M3 上量的）在 M4 上偏 0.01 多，「how to write an essay」列出了不沾边的讲义。embedder 关了 KleidiAI；
  // 下面的数是 M3 Max 上算的，M4 上算的得一样（没关时 M4 上第一个数是 0.005548）。只认 Apple 芯片的 Mac（别的 CPU 走别的算法，数本来就不一样）
  it.runIf(process.platform === 'darwin' && process.arch === 'arm64')('每台 Mac 上同一句话算出的向量一样（M4 不走 KleidiAI 的另一套算法）', async () => {
    const [q] = await e5.embed(['how to write an essay'], 'query')
    const [p] = await e5.embed(['# 雅思写作 Task 2\n\n开头一段改写题目、表明立场；主体两段各一个论点加例子；结尾总结。'], 'passage')
    const dot = q!.reduce((s, x, k) => s + x * p![k]!, 0)
    const near = (got: Float32Array, want: number[]) => want.forEach((w, k) => expect(got[k], `第 ${k} 维`).toBeCloseTo(w, 5))
    near(q!, [0.003688, -0.038874, -0.060284, -0.095536, 0.034132, -0.03191])
    near(p!, [0.042265, -0.032195, -0.033976, -0.065683, 0.058297, -0.005693])
    // 没关 KleidiAI 时 M4 上是 0.82183
    expect(dot).toBeCloseTo(0.828051, 5)
  })

  it('第 2 轮：索引还没建完时搜一篇笔记的名字，那篇还没算进来，几十篇只写「随便写点。」的不沾边笔记也不算意思相近', async () => {
    const vault = join(root, '杂库')
    const put = (p: string, t: string) => {
      mkdirSync(join(vault, p, '..'), { recursive: true })
      writeFileSync(join(vault, p), t)
    }
    put('随手记.md', '# 随手记\n\n正文。\n')
    for (let i = 0; i < 40; i++) put(`杂/笔记${i}.md`, `# 笔记${i}\n\n` + '随便写点。\n'.repeat(30))
    // 第二次建索引时卡住（模拟大库建到一半：新的那篇还没算进来）
    let hold: Promise<void> | null = null
    let release = () => {}
    const gated: Embedder = { ...e5, embed: async (t, k) => (k === 'passage' && hold && t.some((x) => x.includes('核和像')) && (await hold), e5.embed(t, k)) }
    let phase = ''
    const ix = new Indexer({ root: vault, userData: join(root, 'ud3'), indexDir: join(root, 'ud3', 'search'), embedder: gated, readPdf: readPdfText, onStatus: (s) => (phase = s.phase) })
    await ix.scan()
    put('线性代数复习.md', '# 线性代数复习\n\n核和像。\n')
    hold = new Promise<void>((r) => (release = r))
    const building = ix.scan()
    await expect.poll(() => phase).toBe('embed')
    // 建到一半：「线性代数复习」还不在索引里，不沾边的不拿来凑
    expect(await ix.meaning('线性代数复习')).toEqual([])
    hold = null
    release()
    await building
    // 建完：最像的就是那篇，不沾边的照样不在
    const hits = await ix.meaning('线性代数复习')
    expect(hits[0]!.path).toBe('线性代数复习.md')
    expect(hits.filter((h) => h.path.startsWith('杂/'))).toEqual([])
  }, 60_000)

  it('第 3 轮：意思相近「有把握」（sure）才能当 ⌘K 回车的默认：不沾边的词列出来也不带 sure，沾边的带', async () => {
    const vault = join(root, '门槛库')
    const put = (p: string, t: string) => {
      mkdirSync(join(vault, p, '..'), { recursive: true })
      writeFileSync(join(vault, p), t)
    }
    put('随手记.md', '# 随手记\n\n正文。\n')
    put('readme.md', '# readme\n\n说明。\n')
    put('Node.js.md', '# Node.js\n\n事件循环。\n')
    put('v0.4.0 发版.md', '# v0.4.0 发版\n\n清单。\n')
    put('课程/线性代数/第3讲 笔记.md', '# 线性映射\n\n满足 T(u+v)=T(u)+T(v) 和 T(cv)=cT(v) 的映射叫线性映射，每个线性映射在一组基下都能写成一个矩阵。\n')
    put('生活/周末.md', '周末去爬山，带上水和三明治，山顶看日落。\n')
    put('项目/周报.md', '这周把登录页改完了，下周做支付。\n')
    for (let i = 0; i < 40; i++) put(`杂/笔记${i}.md`, `# 笔记${i}\n\n` + '随便写点。\n'.repeat(30))
    const ix = new Indexer({ root: vault, userData: join(root, 'ud4'), indexDir: join(root, 'ud4', 'search'), embedder: e5, readPdf: readPdfText, onStatus: () => undefined })
    await ix.scan()
    // 报告里回车打开了《readme》《随手记》《v0.4.0 发版》的几个词：照样可以列，但一条都不带 sure
    for (const q of ['特斯拉股价', '老布什abc', '没有这个qq', '股票', '篮球比赛'])
      expect((await ix.meaning(q)).filter((h) => h.sure).map((h) => h.path), q).toEqual([])
    for (const [q, path] of [
      ['矩阵怎么变换', '课程/线性代数/第3讲 笔记.md'],
      ['周末去哪玩', '生活/周末.md'],
      ['发版清单', 'v0.4.0 发版.md'],
      ['javascript 事件循环', 'Node.js.md'],
      ['支付功能进度', '项目/周报.md'],
    ]) {
      const hits = await ix.meaning(q!)
      expect(hits[0], q).toMatchObject({ path, sure: true })
    }
  }, 60_000)

  /** 像用户真库的样本（e2e/fixtures/meaning-vault.ts），noise 篇乱词笔记垫底：每个查询的意思相近和文字结果 */
  async function sample(name: string, noise: number) {
    const vault = join(root, name)
    makeMeaningVault(vault)
    if (noise) makeBigVault(join(vault, '旧库'), noise)
    const ix = new Indexer({ root: vault, userData: join(root, `${name}-ud`), indexDir: join(root, `${name}-ud`, 'search'), embedder: e5, readPdf: readPdfText, onStatus: () => undefined })
    await ix.scan()
    const v = new Vault(vault)
    return async (q: string) => ({
      meaning: (await ix.meaning(q)).map((h) => h.path),
      text: [...(await v.search(q)).map((h) => h.path), ...ix.pdfSearch(q).map((h) => h.path)],
    })
  }

  it('第 4 轮：门槛收紧。不沾边的意思相近一条不出，沾边的出最该出的那篇，每个词最多 5 条', async () => {
    const find = await sample('像真库', 0)
    for (const q of UNRELATED) expect((await find(q)).meaning, q).toEqual([])
    for (const [q, want] of RELATED) {
      const r = await find(q)
      expect(r.meaning.length, q).toBeLessThanOrEqual(5)
      if (MISSED.includes(q)) {
        // 认不出来的宁可一条不出，也不拿不沾边的凑
        expect(r.meaning, q).toEqual([])
        continue
      }
      // 文字搜索已经找到的，意思相近不再列（⌘K 里去重），也算找到了
      expect([...r.meaning, ...r.text].some((p) => want.split('|').includes(p)), `${q} → ${want}：${r.meaning.join('、')}`).toBe(true)
    }
  }, 120_000)

  it('第 4 轮：库里再垫 500 篇乱词笔记，不沾边的照样一条不出', async () => {
    const find = await sample('乱词库', 500)
    for (const q of UNRELATED) expect((await find(q)).meaning, q).toEqual([])
    for (const [q] of RELATED) expect((await find(q)).meaning.length, q).toBeLessThanOrEqual(5)
  }, 300_000)

  // 重新量门槛时打表：CN_MEASURE=1 npx vitest run apps/notes/test/search-model.test.ts -t 量门槛
  it.skipIf(!process.env.CN_MEASURE)('量门槛：每个查询最像的几篇比套话高多少', async () => {
    const vault = join(root, '量')
    makeMeaningVault(vault)
    const ix = new Indexer({ root: vault, userData: join(root, '量-ud'), indexDir: join(root, '量-ud', 's'), embedder: e5, readPdf: readPdfText, meaning: { limit: 3, near: 1, over: -1, spread: -1 }, onStatus: () => undefined })
    await ix.scan()
    const fv = await e5.embed(FILLER, 'passage')
    const rows = []
    for (const q of [...RELATED.map(([q]) => q), ...UNRELATED]) {
      const [qv] = await e5.embed([q], 'query')
      const filler = fv.reduce((s, f) => s + f.reduce((a, x, k) => a + x * qv![k]!, 0), 0) / fv.length
      const hits = await ix.meaning(q)
      rows.push([q, hits[0]?.path, hits[0]?.score.toFixed(3), hits.map((h) => (h.score - filler).toFixed(3)).join(' ')])
    }
    const now = await sample('量-现在', 0)
    let out = '查询\t最像的\t分数\t前三减套话\t现在出几条\n'
    for (const r of rows) out += [...r, (await now(r[0]!)).meaning.length].join('\t') + '\n'
    process.stdout.write(out)
  }, 120_000)

  it.skipIf(!process.env.CN_BENCH)('1000 篇：建索引多久、查一次多久', async () => {
    const vault = join(root, '大库')
    makeBigVault(vault, 1000)
    let chunks = 0
    const ix = new Indexer({
      root: vault,
      userData: join(root, 'ud2'),
      indexDir: join(root, 'ud2', 'search'),
      embedder: e5,
      readPdf: readPdfText,
      onStatus: (s) => {
        if (s.phase === 'embed') chunks = s.total
      },
    })
    const t0 = performance.now()
    await ix.scan()
    const build = performance.now() - t0
    const qs = ['矩阵怎么变换', '冰岛自驾看极光', '怎么管理时间', '写作习惯', '编程里的函数测试', '读书笔记怎么做', '会议记录', '产品设计灵感']
    await ix.meaning('热身')
    const times: number[] = []
    for (let i = 0; i < 5; i++)
      for (const q of qs) {
        const t = performance.now()
        await ix.meaning(q)
        times.push(performance.now() - t)
      }
    times.sort((a, b) => a - b)
    const t1 = performance.now()
    const ix2 = new Indexer({ root: vault, userData: join(root, 'ud2'), indexDir: join(root, 'ud2', 'search'), embedder: e5, readPdf: readPdfText, onStatus: () => undefined })
    await ix2.scan()
    const reopen = performance.now() - t1
    console.log(
      `1000 篇（${chunks} 段）：建索引 ${(build / 1000).toFixed(1)} 秒；查一次中位数 ${times[times.length >> 1]!.toFixed(1)} ms，最慢 ${times[times.length - 1]!.toFixed(1)} ms；重开（都没变）${reopen.toFixed(0)} ms`,
    )
    expect(ix.state.files).toBeGreaterThanOrEqual(1000)
  }, 600_000)
})
