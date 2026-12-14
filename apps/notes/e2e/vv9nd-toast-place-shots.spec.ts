// 提示按四类放（task-vv9nd）交付页的截图：B 浮岛书桌，浅色天青、深色深湖，1440 × 887，临时库，假 AI。同一份脚本截修前、修后：
// 修前拿开发版编好的那一份跑（CN_E2E_MAIN=<开发版>/apps/notes/out/main/index.js CN_SHOT_TAG=before），修后拿这一版（CN_SHOT_TAG=after）。
// 真点出来七处：中间栏「更多 › 导出 PDF…」、右栏 AI 回答下面「插进文档」、左栏文件树右键「从图标栏移除」（刚做完的结果）；
// 底栏「提交」、同步没有远程仓库（后台在跑的）；手机请求全能模式（等你处理的）；文档里打字时外面改了同一段（出错挡住某一篇的）。
// 每张记下提示在哪（boxes-<色>-<tag>.json），交付页框出来。只在给了 CN_SHOTS 时跑：
// CN_SHOTS=<文件夹> npx playwright test e2e/vv9nd-toast-place-shots.spec.ts
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pairWith, wantFull } from '../src/main/mobile-ai/client'
import { parsePairLink } from '../src/main/mobile-ai/protocol'
import { acts, gitAct, launch, leftView, openAi, openNote, pane, type Running, sendButton } from './app'
import { armMenus, pickMenu } from './menu'

const SHOTS = process.env.CN_SHOTS
test.skip(!SHOTS, '只在截交付页的图时跑（给 CN_SHOTS）')
const TAG = process.env.CN_SHOT_TAG ?? 'after'

const FILES = {
  '周记/2026-W47.md': '# 2026-W47\n\n这周把冰岛的行程定下来了，住的还差两晚没订。\n\n## 冰岛\n\n- [x] 订机票\n- [ ] 租四驱车\n- [ ] 买防水外套\n\n11 月白天只有 6 个小时左右，每天开车别超过 4 小时，天黑前到住处。\n',
  '写作/旅行.md': '# 旅行\n\n第一段。\n\n第二段。\n\n第三段。\n',
}
const settings = (appearance: Record<string, unknown>) => (v: string) => {
  const ud = join(dirname(v), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, ...appearance } }))
}
const boxes: Record<string, unknown> = {}
async function shot(run: Running, name: string, texts: string[], hit?: number[] | null) {
  await run.page.waitForTimeout(600)
  // 说这句话的那一块：弹出提示、底栏那一格、底栏小牌、那一篇顶上那一条
  boxes[name] = {
    at: await run.page.evaluate((texts) => {
      const els = [...document.querySelectorAll('.cn-toast, .cn-toast-bar, [data-testid=git-changed], [data-testid=phone-want], [data-testid=pane-alert]')]
      const el = els.find((e) => texts.some((t) => e.textContent?.includes(t)) && e.getBoundingClientRect().width > 0)
      const r = el?.getBoundingClientRect()
      return r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] : null
    }, texts),
    hit: hit ?? null,
  }
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS!, `${name}-${TAG}.png`), Buffer.from(b64, 'base64'))
}
const boxOf = async (page: Page, sel: string) => {
  const b = await page.locator(sel).first().boundingBox()
  return b && [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]
}
/** 等到这句话出来（弹出提示、底栏、顶上那一条哪儿都算） */
const said = (page: Page, text: string | RegExp) => expect(page.getByText(text, { exact: false }).first()).toBeVisible({ timeout: 60_000 })
/** 等上一句收起，免得下一张图里还挂着 */
const quiet = (page: Page) => page.waitForTimeout(10_500)

for (const tone of ['light', 'dark'] as const) {
  test(`提示按四类放：${tone === 'light' ? '浅色天青' : '深色深湖'}`, async () => {
    test.setTimeout(300_000)
    mkdirSync(SHOTS!, { recursive: true })
    const run = await launch(FILES, { CN_AI_FAKE: '1', CN_MAC_NAME: '测试 Mac' }, settings({ skin: tone === 'light' ? 'sky' : 'petrol', frame: 'b' }))
    const { page, vault } = run
    const out = mkdtempSync(join(tmpdir(), 'cn-vv9nd-'))
    const n = (s: string) => `${s}-${tone}`
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
      await run.app.evaluate(({ dialog }, out) => {
        dialog.showSaveDialog = (async (...args: unknown[]) => {
          const opts = args.find((a): a is Electron.SaveDialogOptions => !!a && typeof a === 'object' && 'defaultPath' in a)!
          return { canceled: false, filePath: `${out}/${opts.defaultPath!.split('/').pop()}` }
        }) as typeof dialog.showSaveDialog
      }, out)
      await armMenus(run)
      await openNote(page, '2026-W47')
      await page.waitForTimeout(1500)

      // 1 中间栏：更多 › 导出 PDF…
      await pane(page).locator('.cm-content').getByText('这周把冰岛的行程定下来了').click()
      const hit1 = await boxOf(page, '[data-testid=tab-acts] [aria-label="更多"]')
      await acts(page).getByRole('button', { name: '更多' }).click()
      await pickMenu(run, '导出 PDF…')
      await said(page, '已导出 PDF')
      await page.mouse.move(700, 300)
      await shot(run, n('center'), ['已导出 PDF'], hit1)
      await quiet(page)

      // 2 右栏 AI：回答下面「插进文档」
      await pane(page).locator('.cm-content').getByText('这周把冰岛的行程定下来了').click()
      await page.keyboard.press('End')
      await openAi(page)
      const chat = page.getByRole('complementary', { name: 'AI 对话' })
      const box = chat.getByRole('textbox', { name: '问 AI' })
      await box.fill('把这周总结成三句话')
      await box.press('Enter')
      await expect(sendButton(chat)).toBeVisible({ timeout: 30_000 })
      const msg = chat.getByTestId('ai-msg').last()
      await msg.hover()
      const ins = msg.getByTestId('ai-ans-acts').getByRole('button', { name: '插进文档' })
      const ib = (await ins.boundingBox())!
      await ins.click()
      await said(page, '已插入《2026-W47》')
      await page.mouse.move(700, 300)
      await shot(run, n('ai'), ['已插入《2026-W47》'], [Math.round(ib.x), Math.round(ib.y), Math.round(ib.width), Math.round(ib.height)])
      await quiet(page)

      // 3 底栏：未提交的改动 › 提交（AI 插进去的那段还没提交）
      const hit3 = await boxOf(page, '[data-testid=git-changed]')
      await gitAct(page, '提交')
      await page.keyboard.press('Escape')
      await said(page, '已提交')
      await page.mouse.move(700, 300)
      await shot(run, n('commit'), ['已提交'], hit3)
      await quiet(page)

      // 4 底栏：同步（这个库没有远程仓库）
      await pane(page).locator('.cm-content').getByText('这周把冰岛的行程定下来了').click()
      await page.keyboard.press('End')
      await page.keyboard.type('还差租车。')
      const hit4 = await boxOf(page, '[data-testid=git-changed]')
      await gitAct(page, '同步')
      await page.keyboard.press('Escape')
      await said(page, '此库没有远程仓库')
      await page.mouse.move(700, 300)
      await shot(run, n('sync'), ['此库没有远程仓库'], hit4)
      await quiet(page)

      // 5 左栏：文件树右键「从图标栏移除」（左栏自己的操作，照旧在左栏最下面）
      await leftView(page, '文件')
      const zj = page.locator('aside.side').getByRole('tree').getByRole('treeitem').filter({ has: page.locator('.truncate', { hasText: /^周记$/ }) }).first()
      const zb = (await zj.locator('.truncate').first().boundingBox())!
      await zj.click({ button: 'right' })
      await pickMenu(run, '从图标栏移除')
      await said(page, '从图标栏移除')
      await page.mouse.move(700, 300)
      await shot(run, n('left'), ['从图标栏移除'], [Math.round(zb.x) - 24, Math.round(zb.y) - 4, Math.round(zb.width) + 32, Math.round(zb.height) + 8])
      await quiet(page)

      // 6 文档里打字时外面改了同一段
      await openNote(page, '旅行')
      await pane(page).locator('.cm-line', { hasText: '第二段。' }).click()
      await page.keyboard.press('End')
      const typing = page.keyboard.type('我正在改这一段', { delay: 120 })
      await page.waitForTimeout(400)
      writeFileSync(join(vault, '写作/旅行.md'), FILES['写作/旅行.md'].replace('第二段。', '第二段，同步过来的改动'))
      await typing
      await said(page, '同一段在外部被修改')
      const hit6 = await boxOf(page, '.cm-line:has-text("我正在改这一段")')
      await page.mouse.move(700, 300)
      await shot(run, n('conflict'), ['同一段在外部被修改'], hit6)
      await quiet(page)

      // 7 手机请求全能模式（设置 › AI 里配好一台、关了它的全能模式，手机上点「请 Mac 打开」）
      await page.keyboard.press('Meta+,')
      const dlg = page.getByRole('dialog', { name: '设置' })
      await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: 'AI', exact: true }).click()
      const grp = dlg.getByRole('group', { name: 'iPhone 和 iPad' })
      await grp.getByRole('switch', { name: '允许 iPhone / iPad 使用本机的 AI' }).click()
      const qr = grp.getByRole('img', { name: '配对二维码' })
      await expect(qr).toBeVisible()
      const link = parsePairLink((await qr.getAttribute('data-link'))!)
      const phone = await pairWith(link, `http://127.0.0.1:${link.port}`, '小手机', 'iPhone')
      const full = grp.locator('[data-row^="mobileAiDev-"]').getByRole('switch', { name: 'iPhone「小手机」能用全能模式' })
      await full.click()
      await expect(full).toHaveAttribute('aria-checked', 'false')
      await page.keyboard.press('Escape')
      await expect(dlg).toHaveCount(0)
      await quiet(page)
      expect(await wantFull(phone, 'device')).toMatchObject({ t: 'ok' })
      await said(page, /全能模式请求|请求开启全能模式/)
      await page.mouse.move(700, 300)
      await shot(run, n('phone'), ['全能模式请求', '请求开启全能模式'])
      writeFileSync(join(SHOTS!, `boxes-${tone}-${TAG}.json`), JSON.stringify(boxes, null, 1))
    } finally {
      await run.close()
    }
  })
}
