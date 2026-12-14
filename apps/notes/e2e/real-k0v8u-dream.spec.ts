// 梦游界面重新设计（task-k0v8u）：用本机登录的真 AI 像用户一样走一遍。样本库 e2e/fixtures/dream205.ts（demo 那份，编的），
// 测试模式、临时库、临时设置目录，窗口不上屏；梦游用 Claude Code · Sonnet · Medium。只把「现在」定在样本库那一晚（CN_DREAM_NOW），别的都是真的。
// 首页「现在梦游」→ 四步打勾 →「查看报告」→ 点一条双链 ⌘↵ 收下 → 收进「已处理」→ 冲突那条「编辑」改没跟着改的那句、保存 →「时间线」→
// 词条「创建词条」→ 周记 → 统计弹层 → 图标栏「生长」。要联网、花一点额度，平时跳过：
//   env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_SSE_PORT -u CLAUDE_API_KEY_1 -u CLAUDE_API_KEY_2 -u CLAUDE_API_KEY_3 -u CN_TEST_ANTHROPIC_API_KEY \
//     CN_REAL_AI=1 CN_SHOTS=<文件夹> npx playwright test e2e/real-k0v8u-dream.spec.ts
// （在 Claude Code 的终端里跑要去掉父会话的 CLAUDECODE、CLAUDE_CODE_* 环境变量；用本机登录的订阅账号，CLAUDE_CONFIG_DIR 照留。）
import { expect, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, leftView, type Running } from './app'
import { DREAM205_LAST, PLAN, prepareDream205 } from './fixtures/dream205'

test.skip(!process.env.CN_REAL_AI, '真 AI 才跑：CN_REAL_AI=1')
test.setTimeout(40 * 60_000)

const SHOTS = process.env.CN_SHOTS
async function shot(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(b64, 'base64'))
}

test('真 AI 梦游一晚，像用户一样走一遍新报告、冲突编辑、时间线、词条、周记、统计、生长', async () => {
  const run = await launch(DREAM205_LAST, { CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (vault) => {
    prepareDream205(vault)
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(join(ud, 'ai'), { recursive: true })
    // 自己梦游关掉（测试模式下闲时也会真跑），能动的文件夹同 dream205Settings；界面风格 A、薄荷主题（和 demo 同一套颜色）
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'mint', frame: 'a' }, dream: { auto: false, folders: ['收件箱', '阅读', '剪藏', '周记', '项目', '生活', '写作'] } }))
    const pick = { engine: 'claude', model: 'sonnet', effort: 'medium' }
    writeFileSync(join(ud, 'ai', 'settings.json'), JSON.stringify({ engine: 'claude', prefs: { default: pick, features: { dream: pick, chat: pick, quick: pick } } }))
  })
  const { page, vault } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    // ---------- 首页：现在梦游，四步打勾 ----------
    await page.getByRole('button', { name: '首页', exact: true }).first().click()
    const card = page.getByTestId('dream-card')
    await card.getByRole('button', { name: '立即梦游' }).click()
    await expect(card.locator('[data-testid="dream-step"][data-state="run"]')).toHaveCount(1, { timeout: 60_000 })
    await shot(run, 'real-01-running')
    await expect(card.getByRole('button', { name: '查看报告' })).toBeVisible({ timeout: 30 * 60_000 })
    await shot(run, 'real-02-done')
    const rep = (await page.evaluate(() => window.cn.dreamReport()))!
    console.log('梦游出来的：\n' + rep.items.map((i) => `${i.group} | ${i.title} | say=${i.say ?? ''} | own=${i.own?.text ?? ''}`).join('\n'))
    console.log('说明：' + rep.notes.join('；'))
    console.log('统计：' + JSON.stringify(rep.stats))
    expect(rep.notes.filter((n) => /没答完|没登录|出错|额度/.test(n)), 'AI 没答完').toEqual([])
    expect(rep.items.length, '一条都没有').toBeGreaterThan(0)
    // AI 一句都在 20 字以内
    for (const i of rep.items) if (i.say) expect([...i.say].length, `${i.title} 的 AI 一句太长`).toBeLessThanOrEqual(20)

    // ---------- 查看报告 ----------
    await card.getByRole('button', { name: '查看报告' }).click()
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    await expect(panel.getByTestId('dream-item')).toHaveCount(rep.items.length)
    await shot(run, 'real-03-report')
    const head = page.getByTestId('dream-head')

    // ---------- 一条双链：⌘↵ 收下，收进「已处理 · 1」，文件真改了 ----------
    const link = rep.items.find((i) => i.group === 'link' && i.own?.words?.length)
    if (link) {
      await panel.locator(`[data-testid="dream-item"][data-group="link"]`).first().click()
      await expect(page.getByTestId('dream-own')).toBeVisible()
      await shot(run, 'real-04-link')
      const first = rep.items.filter((i) => i.group === 'link')[0]!
      await page.keyboard.press('Meta+Enter')
      await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1', { timeout: 60_000 })
      await expect.poll(() => readFileSync(join(vault, first.own?.path ?? first.files[0]!), 'utf8')).toMatch(/\[\[/)
      await shot(run, 'real-05-link-taken')
    } else console.log('这晚没有原句里变链接的双链')

    // ---------- 冲突：编辑没跟着改的那句、保存、时间线 ----------
    const clash = rep.items.find((i) => i.group === 'clash' && i.clash?.quotes.some((q) => q.stale))
    if (clash) {
      await panel.locator('[data-testid="dream-item"][data-group="clash"]').first().click()
      await expect(page.getByTestId('dream-clash')).toBeVisible()
      await shot(run, 'real-06-clash')
      const stale = clash.clash!.quotes.find((q) => q.stale)!
      // 打开报告时的那一条可能不是第一条：照中间开着的那条找
      const shown = (await head.locator('h1').textContent())!
      const it = rep.items.find((i) => i.group === 'clash' && i.clash?.topic === shown) ?? clash
      const st = it.clash!.quotes.find((q) => q.stale)!
      await page.getByTestId('dream-edit').click()
      const input = page.getByTestId('dream-edit-input')
      await input.fill(st.text.replace(/[。.]?$/, '') + '（已改，照最新的定）。')
      await shot(run, 'real-07-clash-editing')
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('toast')).toContainText('已保存', { timeout: 60_000 })
      await expect.poll(() => readFileSync(join(vault, st.path), 'utf8')).toContain('（已改，照最新的定）')
      await shot(run, 'real-08-clash-saved')
      await page.getByTestId('toast').getByRole('button', { name: '时间线' }).click()
      await expect(page.locator('.tl-it').first()).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(4000)
      await shot(run, 'real-09-timeline')
      console.log(`冲突「${it.clash!.topic}」改的是 ${st.path} 第 ${st.line} 行；原来没跟着改的是 ${stale.path} 第 ${stale.line} 行`)
    } else console.log('这晚没有冲突')
    expect(readFileSync(join(vault, PLAN), 'utf8')).toBeTruthy()

    // ---------- 词条：预览、创建词条 ----------
    if (!(await panel.isVisible())) await leftView(page, '梦游报告')
    const entry = rep.items.find((i) => i.group === 'entry')
    if (entry) {
      await panel.locator('[data-testid="dream-item"][data-group="entry"]').first().click()
      await expect(page.getByTestId('dream-entry-preview')).toBeVisible()
      await shot(run, 'real-10-entry')
      const doneBefore = Number((await panel.getByTestId('dream-done-head').textContent().catch(() => null))?.match(/\d+/)?.[0] ?? 0)
      await head.getByTestId('dream-change-bar').locator('[data-act="accept"]').click()
      // 收下做完 0.7 秒后中间就走到下一条了：看「已处理 · N」多了一条、词条页真建出来
      await expect(panel.getByTestId('dream-done-head')).toHaveText(`已处理 · ${doneBefore + 1}`, { timeout: 120_000 })
      const name = entry.entry!.name
      await expect.poll(() => page.evaluate((n) => window.cn.dreamReport().then((r) => r!.items.find((i) => i.group === 'entry' && i.entry?.name === n)?.state), name)).toBe('taken')
      await shot(run, 'real-11-entry-made')
    } else console.log('这晚没有建议词条')

    // ---------- 周记 ----------
    const week = rep.items.find((i) => i.group === 'week')
    if (week) {
      await panel.locator('[data-testid="dream-item"][data-group="week"]').first().click()
      await expect(page.getByTestId('dream-week')).toBeVisible()
      await shot(run, 'real-12-week')
    } else console.log('这晚没有周记')

    // ---------- 统计弹层 ----------
    await panel.getByTestId('dream-stats').click()
    await expect(page.getByTestId('dream-stats-pop')).toBeVisible()
    await shot(run, 'real-13-stats')
    await page.keyboard.press('Escape')

    // ---------- 生长 ----------
    await leftView(page, '生长')
    await page.waitForTimeout(6000)
    await shot(run, 'real-14-growth')
  } finally {
    await run.close()
  }
})
