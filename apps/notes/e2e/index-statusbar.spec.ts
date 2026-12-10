// 导入一个 Obsidian 库以后在后台建搜索索引，进度写在底栏（2026-11-26 用户：「这个新建索引的时候呢，可以放在我们底部的导航栏里面，这样你可以看到进度。」）：
// 照用户的路子，新建的库里 ⌘K「导入旧笔记…」选样本库（e2e/fixtures/obsidian-big.ts，小一号），导完关掉导入窗口；
// 底栏写「建索引 N/M」带一条细进度，数往上走；点开有详情（阶段、进度、已用、约剩：量够 15 秒才按最近半分钟估），能暂停、继续（2026-11-27 用户定），
// 建完这一项和详情都自己没了，不弹「建好了」。B 浮岛书桌也单独写出来，不收进「后台 N 件」。
// 自动化回归为了稳用假 AI（梦游、整理不问真的）；建索引用的是包里真的本机模型。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch } from './app'
import { makeObsidianBig } from './fixtures/obsidian-big'

const JOB = /^建索引 (\d+)\/(\d+)$/
const PAUSED = /^建索引 (\d+)\/(\d+) · 已暂停$/

async function importBig(page: Page) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('导入笔记')
  await page.getByRole('option', { name: /导入笔记…/ }).click()
  const sheet = page.getByRole('dialog', { name: '导入笔记' })
  await sheet.getByRole('button', { name: /^Markdown 文件夹/ }).click()
  await sheet.getByRole('button', { name: /^导入 \d+ 篇$/ }).click()
  await expect(sheet.getByTestId('import-result')).toBeVisible({ timeout: 10 * 60_000 })
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
}

function start(f: 'a' | 'b') {
  const src = join(mkdtempSync(join(tmpdir(), 'cn-idx-bar-')), '样本Obsidian库')
  makeObsidianBig(src, { notes: 900, images: 60, pdfs: 60 })
  return launch({ '收件箱/欢迎.md': '# 欢迎\n\n新建的库。\n' }, { CN_IMPORT_DIR: src, CN_AI_FAKE: '1' }, (vault) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'mint', frame: f, winBg: 'aurora' }, editor: { semantic: true } }))
  })
}

const ready = (page: Page) => page.evaluate(() => Promise.all([window.cnSearch.status(), window.cn.embedStatus()]).then(([s, e]) => s.phase === 'ready' && e.phase !== 'indexing' && e.phase !== 'downloading' && e.phase !== 'verifying'))

test('导入样本库以后：底栏「建索引 N/M」带细进度，数往上走，点开看详情，建完自己没了', async () => {
  test.setTimeout(15 * 60_000)
  const run = await start('a')
  const { page } = run
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    // 打开库那一阵的索引先建完（只有一篇），再导入
    await expect.poll(() => ready(page), { timeout: 120_000 }).toBe(true)
    await importBig(page)
    const job = page.getByTestId('job-index')
    await expect(job).toBeVisible({ timeout: 60_000 })
    await expect(job).toHaveText(JOB, { timeout: 60_000 })
    const nums = async () => {
      const m = JOB.exec((await job.innerText()).trim())
      return m ? { done: Number(m[1]), total: Number(m[2]) } : null
    }
    const first = (await nums())!
    expect(first.total).toBeGreaterThan(0)
    // 细进度：一条 progressbar，跟着数走
    const bar = job.getByRole('progressbar')
    await expect(bar).toBeVisible()
    expect(Number(await bar.getAttribute('aria-valuemax'))).toBe(first.total)
    // 数往上走（同一层里往上，换层了总数变也算在走）
    await expect.poll(async () => {
      const n = await nums()
      return !!n && (n.total !== first.total || n.done > first.done)
    }, { timeout: 120_000 }).toBe(true)
    // 底栏这一项和旁边「都提交了」那一项一样：同样的字号、字色、高、左右留白
    const look = (el: Element) => {
      const c = getComputedStyle(el)
      return [c.fontSize, c.color, c.paddingLeft, c.paddingRight, Math.round(el.getBoundingClientRect().height)]
    }
    expect(await job.evaluate(look)).toEqual(await page.getByTestId('git-changed').evaluate(look))

    // 点开：阶段、进度、已用、约剩；没有暂停；不写旁白（DESIGN.md「界面文字」）
    await job.click()
    const detail = page.getByTestId('index-detail')
    await expect(detail).toBeVisible()
    await expect(detail.locator('.mh')).toHaveText('搜索索引')
    await expect(detail.locator('dt').first()).toHaveText('阶段')
    await expect(detail.locator('dt').nth(1)).toHaveText('进度')
    await expect(detail.locator('dt').nth(2)).toHaveText('已用')
    await expect(detail.locator('dd').first()).toHaveText(/^(全文 · PDF|向量|向量 · 换模型重建)$/)
    await expect(detail.locator('dd').nth(1)).toHaveText(/^\d+\/\d+ (段|个PDF)$/)
    await expect(detail.locator('.mtx')).toHaveCount(0)
    await expect(detail.getByRole('button', { name: /暂停/ })).toHaveCount(0)
    const used = async () => (await detail.locator('dt:has-text("已用") + dd').innerText()).trim()
    const u0 = await used()
    // 「已用」自己在走（详情开着时每秒走一下）
    await expect.poll(used, { timeout: 5000 }).not.toBe(u0)
    // 约剩：这一阶段量够 15 秒才写，按最近半分钟的快慢估（2026-11-27 用户定），开头不写
    await expect(detail.locator('dt:has-text("约剩") + dd')).toHaveText(/^(\d+(\.\d)? (分钟|小时)|不到 1 分钟)$/, { timeout: 60_000 })
    // 暂停（2026-11-27 用户要能暂停）：底栏写「· 已暂停」、不转圈、数不动，详情里写「已暂停」、约剩不写、按钮换成「继续」，弹层还开着
    await detail.getByRole('menuitem', { name: '暂停' }).click()
    await expect(job).toHaveText(PAUSED)
    await expect(detail.locator('.mh')).toHaveText('搜索索引 · 已暂停')
    await expect(detail.locator('dt:has-text("约剩")')).toHaveCount(0)
    await expect(job.locator('.spin')).toHaveCount(0)
    const held = (await job.innerText()).trim()
    const usedAt = await used()
    await page.waitForTimeout(3000)
    expect((await job.innerText()).trim()).toBe(held)
    // 暂停着「已用」也不走
    expect(await used()).toBe(usedAt)
    // 暂停着照常能搜：搜索进程照样回话（PDF 里找字那一层）
    expect(await page.evaluate(() => window.cnSearch.status().then((s) => s.paused))).toBe(true)
    expect(Array.isArray(await page.evaluate(() => window.cnSearch.pdfText('the')))).toBe(true)
    await detail.getByRole('menuitem', { name: '继续' }).click()
    await expect(job).toHaveText(JOB)
    await expect(detail.locator('.mh')).toHaveText('搜索索引')
    const resumed = (await nums())!
    await expect.poll(async () => {
      const n = await nums()
      return !!n && (n.total !== resumed.total || n.done > resumed.done)
    }, { timeout: 60_000 }).toBe(true)
    // 再点一下收起
    await job.click()
    await expect(detail).toHaveCount(0)
    await job.click()
    await expect(detail).toBeVisible()

    // 建完：这一项、开着的详情都自己没了，底栏不说「建好了」
    await expect.poll(() => ready(page), { timeout: 10 * 60_000, intervals: [1000] }).toBe(true)
    await expect(job).toHaveCount(0)
    await expect(detail).toHaveCount(0)
    await expect(page.locator('footer.status')).not.toContainText(/建好|索引/)
  } finally {
    await run.close()
  }
})

test('B 浮岛书桌：建索引那一项也单独写在底栏（不收进「后台 N 件」），点开一样有详情', async () => {
  test.setTimeout(15 * 60_000)
  const run = await start('b')
  const { page } = run
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect.poll(() => ready(page), { timeout: 120_000 }).toBe(true)
    await importBig(page)
    const job = page.getByTestId('job-index')
    await expect(job).toHaveText(JOB, { timeout: 60_000 })
    await expect(job.getByRole('progressbar')).toBeVisible()
    await expect(page.locator('footer.status')).not.toContainText(/后台任务 · \d+/)
    await job.click()
    await expect(page.getByTestId('index-detail').getByRole('menuitem', { name: '暂停' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('index-detail')).toHaveCount(0)
    await expect(job).toHaveCount(0, { timeout: 10 * 60_000 })
  } finally {
    await run.close()
  }
})
