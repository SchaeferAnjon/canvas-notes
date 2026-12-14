/**
 * 同步冲突（task-urq7b，方案页「合并方案.html」做法 1，规则 ~/.dispatch/run/cn-dispatcher/queue/urq7b-sync-spec.md）。库和内容都是编的。
 * 两个库互相推拉：「测试库」是这台 Mac（软件开着），「ipad」是另一台（git 命令行，署名照 iPad 版）。远程是临时目录里的裸仓库。
 * 1. 两边改了同一句、同一笔：点「同步」→ 不退回、推上去；只写真变了的文件（本机没推的 6 份 PDF 一个字节不碰、修改时间不变，
 *    搜索不重读它们，量出来）→ 底栏「冲突 · 1」→ 列表 → 那一篇顶上提示条 → 解决页一段一段勾、笔迹三选一 → 完成合并：
 *    原处写成勾的样子、副本进废纸篓、记录删掉、提交、马上推 → 另一台拉下来跟着变。
 * 2. 应用的状态文件：翻页（读到哪.json 变了）底栏不说没提交；以前同步出的「读到哪（iPhone 上的一版）.json」打开库时合回去、副本进回收处。
 * SHOT_DIR 给了时截浅色（薄荷）、深色（深湖）各一套，和方案页的示意并排比。
 */
import { _electron as electron, expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import electronPath from 'electron'
import { openNote, pane, rmRoot } from './app'
import { CLOCK } from './clock'

const SHOTS = process.env.SHOT_DIR
const NOTE = '项目/学习计划/调研/情绪识别调研.md'
const INK = '附件/项目/学习计划/调研/情绪识别调研/笔迹.ink'
const READ_AT = '.canvas-notes/读到哪.json'
const BASE = `# 情绪识别调研

## 要读的论文

- 多模态情绪识别综述
- 可穿戴设备上的压力检测

## 手写

（见白板）

## 下一步

先把数据集下下来。
`
const MAC_TEXT = BASE.replace('（见白板）', '- 先看公开数据集的标注方式\n- 心率变异性按 60 秒一个窗口算')
const PAD_TEXT = BASE.replace('（见白板）', '（这一段是 iPad 上的手写，见白板）\n- 周五前问导师要不要加皮肤电')
const s = (id: string, c: string, t: number) => `{"id":"${id}","g":"g1","pen":"pen","c":"${c}","t":${t},"p":"0,0,250,500,0;300,200,250,500,8"}`
const ink = (c1: string, t1: number) => ['{"ink":1}', '{"g":"g1","x":40,"y":60}', s('s1', c1, t1), s('s2', '#1d2421', 1), s('s3', '#1d2421', 1)].join('\n') + '\n'
const readAt = (files: Record<string, number>) => JSON.stringify({ files: Object.fromEntries(Object.entries(files).map(([k, at]) => [k, { page: 3, at, by: 'canvas-notes' }])) }, null, 2) + '\n'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' })
function put(dir: string, rel: string, text: string | Buffer) {
  mkdirSync(dirname(join(dir, rel)), { recursive: true })
  writeFileSync(join(dir, rel), text)
}
function mtimes(dir: string): Map<string, number> {
  const m = new Map<string, number>()
  for (const f of readdirSync(dir, { recursive: true }) as string[]) {
    if (f === '.git' || f.startsWith('.git/') || f.startsWith('.canvas-notes/回收')) continue
    const st = statSync(join(dir, f))
    if (st.isFile()) m.set(f, st.mtimeMs)
  }
  return m
}
const changed = (x: Map<string, number>, y: Map<string, number>) => [...new Set([...x.keys(), ...y.keys()])].filter((k) => x.get(k) !== y.get(k)).sort()

interface World {
  root: string
  bare: string
  mac: string
  pad: string
}

/** 分叉点：两台都有；之后两边各改了同一句、同一笔，各翻了一份 PDF；Mac 另有 6 份 PDF 没推（量同步动不动它们） */
function world(): World {
  const root = mkdtempSync(join(tmpdir(), 'cn-urq7b-'))
  const bare = join(root, 'remote.git')
  const mac = join(root, '测试库')
  const pad = join(root, 'ipad')
  sh(root, 'init', '-q', '--bare', '-b', 'main', bare)
  sh(root, 'clone', '-q', bare, mac)
  sh(mac, 'config', 'user.name', 'Test')
  sh(mac, 'config', 'user.email', 'test@example.com')
  put(mac, NOTE, BASE)
  put(mac, INK, ink('#1d2421', 1))
  put(mac, READ_AT, readAt({ '课程/讲义.pdf': 1000 }))
  sh(mac, 'add', '-A')
  sh(mac, 'commit', '-q', '-m', '分叉点')
  sh(mac, 'push', '-q', '-u', 'origin', 'main')
  sh(root, 'clone', '-q', bare, pad)
  sh(pad, 'config', 'user.name', '小明（iPad）')
  sh(pad, 'config', 'user.email', 'ipad@canvas-notes.local')
  // iPad：手写那一句换成自己的，s1 改成红色，翻了另一份 PDF，新写一篇
  put(pad, NOTE, PAD_TEXT)
  put(pad, INK, ink('#9f2323', 5))
  put(pad, READ_AT, readAt({ '课程/讲义.pdf': 1000, '课程/论文.pdf': 3000 }))
  put(pad, '收件箱/iPad 上写的.md', '# iPad 上写的\n\n地铁上记的一句。\n')
  sh(pad, 'add', '-A')
  sh(pad, 'commit', '-q', '-m', 'iPad：更新 2 个文件')
  sh(pad, 'push', '-q')
  // Mac：同一句换成 AI 转的字，s1 改成绿色，讲义翻到后面，另有 6 份 PDF（本机加的、没推）
  put(mac, NOTE, MAC_TEXT)
  put(mac, INK, ink('#12805a', 3))
  sh(mac, 'add', '-A')
  sh(mac, 'commit', '-q', '-m', 'AI 把手写转成文字')
  for (let i = 1; i <= 6; i++) put(mac, `阅读/资料 ${i}.pdf`, `%PDF-1.4\n% 编的第 ${i} 份\n%%EOF\n`)
  put(mac, READ_AT, readAt({ '课程/讲义.pdf': 2000 }))
  sh(mac, 'add', '-A')
  sh(mac, 'commit', '-q', '-m', '新增 6 个文件：阅读/资料')
  return { root, bare, mac, pad }
}

async function open(w: World, skin: 'mint' | 'petrol') {
  const userData = join(w.root, 'user-data')
  mkdirSync(userData, { recursive: true })
  mkdirSync(join(w.root, 'trash'), { recursive: true })
  // 打开时不先拉（好量点「同步」那一次）；自动同步 30 分钟一次（提交后 2 秒内推，规则第七节）。
  // 大模型（bge-m3）的假下载推到测试以后（CN_EMBED_DELAY_MS）：不然打开 3 秒多它就「下好」、另起一份索引接手算向量，
  // 同步后那几篇的进度报在「建索引」那条上，查询那份只报 ready 0/0，下面量「只算变了的几篇」时等不到（大模型接手由 h7oy8-embed-model 测）
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' }, sync: { autoMinutes: 30, pullOnOpen: false } }))
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [join(__dirname, '../out/main/index.js')],
    env: { ...process.env, ...CLOCK, CN_VAULT: w.mac, CN_USER_DATA: userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: join(w.root, 'trash'), CN_ICLOUD_CONTAINER: join(w.root, 'icloud'), CN_SYNC_SOON_MS: '300', CN_EMBED_DELAY_MS: '600000' },
  })
  const page = await app.firstWindow()
  await expect(page.locator('.vault b')).toHaveText('测试库')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  return { app, page }
}

type Status = { phase: string; done: number; total: number; files: number }
type Win = { cnSearch: { status(): Promise<Status>; onStatus(cb: (s: Status) => void): () => void }; seen: Status[] }

const shot = async (page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }) => {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), ...(clip ? { clip } : {}) })
}

for (const skin of ['mint', 'petrol'] as const) {
  test(`两边改了同一句、同一笔（${skin}）：同步不退回、只写变了的文件、不重建索引；底栏冲突 · 1 → 列表 → 提示条 → 一段一段勾、笔迹三选一 → 完成合并，另一台跟着变`, async () => {
    test.setTimeout(420_000)
    const w = world()
    const { app, page } = await open(w, skin)
    try {
      // 搜索先把库建完一遍（6 份 PDF 读字、几篇笔记算向量），之后记下每一次状态
      await expect.poll(() => page.evaluate(() => (window as unknown as Win).cnSearch.status().then((x) => x.phase)), { timeout: 90_000 }).toBe('ready')
      await page.evaluate(() => {
        const win = window as unknown as Win
        win.seen = []
        win.cnSearch.onStatus((x) => win.seen.push(x))
      })
      const before = mtimes(w.mac)
      const bar = page.locator('footer.status')
      const box = (await bar.boundingBox())!
      const barClip = { x: 0, y: box.y - 6, width: 760, height: box.height + 12 }
      await shot(page, `${skin}-bar-before`, barClip)

      // 真点：底栏「都提交了」→ 弹层里「同步」
      await page.getByTestId('git-changed').click()
      await page.getByRole('button', { name: '同步', exact: true }).click()
      await expect(page.getByTestId('sync-conflicts')).toHaveText('冲突 · 1', { timeout: 60_000 })
      // 推上去了：远程有 Mac 的提交和这一次的「同步冲突」。底栏在同步途中就跟着刷新（task-9qvqk），「1 个冲突」拉完就出来、推还在后面：等推完
      await expect.poll(() => sh(w.bare, 'log', '--format=%s', 'main'), { timeout: 60_000 }).toContain('新增 6 个文件：阅读/资料')
      const remote = sh(w.bare, 'log', '--format=%s', 'main')
      expect(remote).toMatch(/^同步冲突：情绪识别调研，这台的另存成「情绪识别调研（Mac \d\d-\d\d \d\d-\d\d）\.md」；情绪识别调研的笔迹，这台的另存了一份$/m)

      // 只写了真变了的：冲突那篇、副本、笔迹、两条冲突记录、读到哪（按条合）、iPad 新写的那篇；6 份 PDF 一个没碰
      const after = mtimes(w.mac)
      const touched = changed(before, after)
      const copy = touched.find((p) => /情绪识别调研（Mac .*）\.md$/.test(p))!
      expect(copy).toBeTruthy()
      expect(touched.filter((p) => !p.startsWith('.canvas-notes/冲突/'))).toEqual([NOTE, copy, '收件箱/iPad 上写的.md', READ_AT, INK].sort())
      expect(touched.filter((p) => p.startsWith('.canvas-notes/冲突/'))).toHaveLength(3)
      expect(JSON.parse(readFileSync(join(w.mac, READ_AT), 'utf8')).files).toEqual({ '课程/讲义.pdf': { page: 3, at: 2000, by: 'canvas-notes' }, '课程/论文.pdf': { page: 3, at: 3000, by: 'canvas-notes' } })
      expect(readFileSync(join(w.mac, NOTE), 'utf8')).toBe(PAD_TEXT)
      expect(readFileSync(join(w.mac, copy), 'utf8')).toBe(MAC_TEXT)
      await shot(page, `${skin}-bar-after`, barClip)
      // 点「1 个冲突」：列表
      await page.getByTestId('sync-conflicts').click()
      const row = page.getByTestId('conflict-row')
      await expect(row).toHaveCount(1)
      await expect(row).toContainText('情绪识别调研')
      await expect(row).toContainText(/本机 \d+月\d+日 \d\d:\d\d · iPad \d+月\d+日 \d\d:\d\d/)
      await expect(page.locator('.cf-list .cf-rest')).toContainText('其余改动已同步 · 今天')
      await shot(page, `${skin}-bar-pop`, { x: 0, y: box.y - 170, width: 760, height: box.height + 176 })
      await page.keyboard.press('Escape')

      // 打开那一篇：顶上一条提示
      await openNote(page, '情绪识别调研')
      const banner = page.getByTestId('conflict-banner')
      await expect(banner).toContainText(/冲突 · 本机 .* · iPad /)
      await shot(page, `${skin}-banner`)
      await banner.getByRole('button', { name: '解决冲突' }).click()
      const view = page.getByTestId('conflict-view')
      await expect(view).toBeVisible()
      await expect(view.locator('.cf-head h3')).toHaveText('解决冲突 · 情绪识别调研')
      await expect(view.locator('.cf-head .s')).toHaveText(/^1 处不一样 · 其余 \d+ 段两边相同$/)
      await expect(view.getByTestId('conflict-left')).toContainText('先看公开数据集的标注方式')
      await expect(view.getByTestId('conflict-right')).toContainText('周五前问导师要不要加皮肤电')
      await expect(view.getByTestId('conflict-said')).toHaveText('勾了两边：两段都留，本机的在前')
      await expect(view.getByTestId('conflict-whole-ink').getByRole('radio', { name: '都保留' })).toHaveAttribute('aria-checked', 'true')
      await shot(page, `${skin}-way1`)

      // 一段一段勾：右边那块不要；笔迹选 iPad 的
      await view.getByTestId('conflict-right').locator('input').click()
      await expect(view.getByTestId('conflict-said')).toHaveText('只勾了本机的')
      await view.getByTestId('conflict-whole-ink').getByRole('radio', { name: 'iPad 的' }).click()
      await shot(page, `${skin}-way1-picked`)
      await view.getByTestId('conflict-finish').click()
      await expect(view).toBeHidden()
      await expect(page.getByTestId('conflict-banner')).toBeHidden()
      await expect(page.getByTestId('sync-conflicts')).toBeHidden({ timeout: 20_000 })

      // 写回：原处是勾的样子（这台的），笔迹是 iPad 那一版，副本进了废纸篓，记录没了；提交、推上去
      expect(readFileSync(join(w.mac, NOTE), 'utf8')).toBe(MAC_TEXT)
      expect(readFileSync(join(w.mac, INK), 'utf8')).toBe(ink('#9f2323', 5))
      expect(existsSync(join(w.mac, copy))).toBe(false)
      expect(readdirSync(join(w.root, 'trash')).some((f) => f.endsWith(copy.slice(copy.lastIndexOf('/') + 1)))).toBe(true)
      expect(existsSync(join(w.mac, '.canvas-notes/冲突')) ? readdirSync(join(w.mac, '.canvas-notes/冲突')) : []).toEqual([])
      await expect.poll(() => sh(w.bare, 'log', '-1', '--format=%s', 'main').trim(), { timeout: 30_000 }).toBe('解决冲突：情绪识别调研')
      await expect(pane(page).locator('.cm-content')).toContainText('先看公开数据集的标注方式')
      await shot(page, `${skin}-resolved`)

      // 搜索：等它把变了的那几篇（冲突那篇、副本、iPad 新写的、合好的那篇）算完，量同步以来读了几份 PDF、算了几篇。
      // 放在最后等：这台 Mac 同时跑好几条线时负载到过 500 以上（14 核），文件监听和本机模型算向量要一两分钟，12-10 有两次 60 秒没等到
      const waitFrom = Date.now()
      await expect.poll(() => page.evaluate(() => (window as unknown as Win).seen.some((x) => x.phase === 'embed' && x.total > 0)), { timeout: 180_000 }).toBe(true)
      await expect.poll(() => page.evaluate(() => (window as unknown as Win).cnSearch.status().then((x) => x.phase)), { timeout: 60_000 }).toBe('ready')
      const seen = await page.evaluate(() => (window as unknown as Win).seen)
      const pdfRead = Math.max(0, ...seen.filter((x) => x.phase === 'text').map((x) => x.total))
      const embedded = Math.max(0, ...seen.filter((x) => x.phase === 'embed').map((x) => x.total))
      console.log(`[索引] 等了 ${Math.round((Date.now() - waitFrom) / 1000)} 秒；同步以后读了 ${pdfRead} 份 PDF 的字，算了 ${embedded} 段向量；状态 ${seen.length} 次：${seen.map((x) => `${x.phase}${x.total ? ` ${x.done}/${x.total}` : ''}`).join(' → ')}`)
      expect(pdfRead).toBe(0)

      // 另一台拉下来跟着变
      sh(w.pad, 'pull', '-q')
      expect(readFileSync(join(w.pad, NOTE), 'utf8')).toBe(MAC_TEXT)
      expect(readFileSync(join(w.pad, INK), 'utf8')).toBe(ink('#9f2323', 5))
      expect(existsSync(join(w.pad, copy))).toBe(false)
      expect(existsSync(join(w.pad, '.canvas-notes/冲突')) ? readdirSync(join(w.pad, '.canvas-notes/冲突')) : []).toEqual([])
    } finally {
      await app.close()
      rmRoot(w.root)
    }
  })
}

test('应用的状态文件：翻页后底栏不说没提交；以前同步出的「读到哪（iPhone 上的一版）.json」打开库时合回去、副本进回收处', async () => {
  test.setTimeout(120_000)
  const w = world()
  // 照用户库：一份 11-25 同步出的副本
  put(w.mac, '.canvas-notes/读到哪（iPhone 上的一版）.json', readAt({ '课程/讲义.pdf': 500, '阅读/手机上读的.pdf': 4000 }))
  sh(w.mac, 'add', '-A')
  sh(w.mac, 'commit', '-q', '-m', '旧版同步出的副本')
  const { app, page } = await open(w, 'mint')
  try {
    await expect.poll(() => existsSync(join(w.mac, '.canvas-notes/读到哪（iPhone 上的一版）.json')), { timeout: 20_000 }).toBe(false)
    expect(JSON.parse(readFileSync(join(w.mac, READ_AT), 'utf8')).files).toEqual({ '课程/讲义.pdf': { page: 3, at: 2000, by: 'canvas-notes' }, '阅读/手机上读的.pdf': { page: 3, at: 4000, by: 'canvas-notes' } })
    const recycled = (readdirSync(join(w.mac, '.canvas-notes/回收'), { recursive: true }) as string[]).filter((f) => f.endsWith('读到哪（iPhone 上的一版）.json'))
    expect(recycled).toHaveLength(1)
    expect(readFileSync(join(w.mac, '.canvas-notes/回收/记录.txt'), 'utf8')).toContain('读到哪（iPhone 上的一版）.json 已合并到 .canvas-notes/读到哪.json')
    expect(sh(w.mac, 'log', '-1', '--format=%s')).toContain('整理：读到哪的副本合回去')
    // 翻一页：读到哪.json 变了，底栏照旧「都提交了」，弹层里不列它
    put(w.mac, READ_AT, readAt({ '课程/讲义.pdf': 9000, '阅读/手机上读的.pdf': 4000 }))
    await page.waitForTimeout(1500)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByTestId('git-changed')).toHaveText('已全部提交')
    expect(sh(w.mac, 'status', '--porcelain')).toContain('读到哪.json')
  } finally {
    await app.close()
    rmRoot(w.root)
  }
})

for (const skin of ['mint', 'petrol'] as const) {
  test(`解决页开着时 iPad 接着改了原处、同步拉了下来（${skin}）：点「完成合并」不盖掉新字，提示已重新载入、两版重读；再点才写回，新字还在（审查第 2 条）`, async () => {
    test.setTimeout(300_000)
    const w = world()
    const { app, page } = await open(w, skin)
    try {
      await page.getByTestId('git-changed').click()
      await page.getByRole('button', { name: '同步', exact: true }).click()
      await expect(page.getByTestId('sync-conflicts')).toHaveText('冲突 · 1', { timeout: 60_000 })
      await page.keyboard.press('Escape')
      await openNote(page, '情绪识别调研')
      await page.getByTestId('conflict-banner').getByRole('button', { name: '解决冲突' }).click()
      const view = page.getByTestId('conflict-view')
      await expect(view.getByTestId('conflict-right')).toContainText('周五前问导师要不要加皮肤电')
      await expect(view.getByTestId('conflict-right')).toHaveCount(1)
      await shot(page, `${skin}-review-open`)

      // 用户想一会儿：iPad 在原处末尾接着写了一段，推上去；Mac 这边同步拉下来（底栏点「同步」）。
      // 「冲突 · 1」在拉下来、记好冲突时就亮了，这次同步的提交（同步冲突：…）随后才推上去：等远程到了 Mac 这一版 iPad 再拉，
      // 不然机器忙时 iPad 拉在 Mac 推之前，自己再推就被拒（fetch first）
      await expect.poll(() => sh(w.bare, 'rev-parse', 'main').trim(), { timeout: 60_000 }).toBe(sh(w.mac, 'rev-parse', 'HEAD').trim())
      sh(w.pad, 'pull', '-q')
      put(w.pad, NOTE, readFileSync(join(w.pad, NOTE), 'utf8') + '\n周六去图书馆借那本综述（iPad 后来写的）。\n')
      sh(w.pad, 'commit', '-q', '-am', 'iPad：更新 1 个文件')
      sh(w.pad, 'push', '-q')
      await page.getByTestId('git-changed').click()
      await page.getByRole('button', { name: '同步', exact: true }).click()
      await expect.poll(() => readFileSync(join(w.mac, NOTE), 'utf8'), { timeout: 60_000 }).toContain('iPad 后来写的')
      await page.keyboard.press('Escape')
      const head = sh(w.mac, 'rev-parse', 'HEAD').trim()

      // 点「完成合并」：解决页还开着、提示重新载入，盘上的原处一个字没动、没有新提交；新写的那段出现在右边
      await view.getByTestId('conflict-finish').click()
      // 点完那一刻截一张（修前修后对照：修前这一下就写回了、iPad 新写的那段没了）
      const reloaded = page.getByText('已重新载入「情绪识别调研」：打开后有新的更改')
      await Promise.race([reloaded.waitFor({ timeout: 20_000 }), view.waitFor({ state: 'hidden', timeout: 20_000 })])
      await shot(page, `${skin}-review-clicked`)
      await expect(reloaded).toBeVisible({ timeout: 20_000 })
      await expect(view).toBeVisible()
      await expect(view.getByTestId('conflict-right').last()).toContainText('iPad 后来写的')
      expect(readFileSync(join(w.mac, NOTE), 'utf8')).toBe(readFileSync(join(w.pad, NOTE), 'utf8'))
      expect(sh(w.mac, 'rev-parse', 'HEAD').trim()).toBe(head)
      await shot(page, `${skin}-review-reloaded`)

      // 再点一次（都保留）：写回，这台的那段和 iPad 后来写的那段都在
      await view.getByTestId('conflict-finish').click()
      await expect(view).toBeHidden({ timeout: 20_000 })
      const text = readFileSync(join(w.mac, NOTE), 'utf8')
      expect(text).toContain('先看公开数据集的标注方式')
      expect(text).toContain('周五前问导师要不要加皮肤电')
      expect(text).toContain('iPad 后来写的')
      await expect.poll(() => sh(w.bare, 'log', '-1', '--format=%s', 'main').trim(), { timeout: 30_000 }).toBe('解决冲突：情绪识别调研')
      await shot(page, `${skin}-review-resolved`)
      // 解决完那一篇照常显示（以前冲突列表先刷成空、解决页再画一次时报错，整篇显示「这一块出错了」）
      await expect(page.getByText('这一块出错了')).toHaveCount(0)
      await expect(pane(page).locator('.cm-content')).toContainText('iPad 后来写的')
    } finally {
      await app.close()
      rmRoot(w.root)
    }
  })
}
