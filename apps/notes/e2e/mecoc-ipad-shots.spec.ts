// iPad 补齐第三批第四路（task-mecoc）交付页的 Mac 对照图：和 iPad Air 11 横放同一个尺寸（1180 × 820），天青、深湖各一套。
// 设置 › 软件家族（画布今日装着）；AI「记录到笔记」→「新建笔记…」展开、点「位置」弹选择文件夹；关着记笔记问一句点「插进文档」以后那篇。
// 库和 iPad 的样例库同一篇（写作/去冰岛之前.md）。平时跳过：CN_SHOTS=<目录> npx playwright test e2e/mecoc-ipad-shots.spec.ts
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running, sendButton } from './app'

const SHOTS = process.env.CN_SHOTS
test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
test.setTimeout(5 * 60_000)

const FILES: Record<string, string> = {
  '写作/去冰岛之前.md': '# 去冰岛之前\n\n写给自己的一封信。\n',
  '生活/冰岛旅游.md': '# 冰岛旅游\n\n六月出发。\n',
  '收件箱/随手记.md': '# 随手记\n',
}
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const noteMenu = (page: Page) => page.getByTestId('ai-note-menu')
const picker = (page: Page) => page.getByRole('dialog', { name: '移到' })

function skin(name: string) {
  return (v: string) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: name } }))
  }
}

async function winShot(run: Running, file: string) {
  await run.page.mouse.move(2, 2)
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

for (const [tone, name] of [
  ['sky', '天青'],
  ['petrol', '深湖'],
] as const) {
  test(`Mac 对照图（${name}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const installed = join(mkdtempSync(join(tmpdir(), 'cn-mecoc-')), 'installed.json')
    writeFileSync(installed, JSON.stringify({ 'canvas-today': '0.3.0' }))
    const run = await launch(FILES, { CN_AI_FAKE: '1', CN_FAMILY_INSTALLED_FILE: installed }, skin(tone))
    try {
      const { page, app } = run
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1180, 820))
      // 设置 › 软件家族
      await page.keyboard.press('Meta+Comma')
      const dlg = page.getByRole('dialog', { name: '设置' })
      await dlg.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '软件家族', exact: true }).click()
      await expect(dlg.getByRole('heading', { name: '软件家族' })).toBeVisible()
      await winShot(run, `mac-settings-family-${tone}.png`)
      await dlg.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '对外接口', exact: true }).click()
      await winShot(run, `mac-settings-mcp-${tone}.png`)
      await page.keyboard.press('Escape')
      await expect(dlg).toHaveCount(0)

      // AI：关着记笔记问一句
      await openNote(page, '去冰岛之前')
      await openAi(page)
      const box = chat(page).getByRole('textbox', { name: '问 AI' })
      await box.fill('冰岛几月去好？')
      await box.press('Enter')
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
      // 记录到笔记 →「新建笔记…」展开 → 选择文件夹
      await chat(page).getByTestId('ai-note-target').click()
      await expect(noteMenu(page)).toBeVisible()
      await winShot(run, `mac-ainote-menu-${tone}.png`)
      await noteMenu(page).getByTestId('ai-note-to-new').click()
      await expect(noteMenu(page).getByTestId('ai-note-new')).toBeVisible()
      await winShot(run, `mac-ainote-new-${tone}.png`)
      await noteMenu(page).locator('.fchip').click()
      await expect(picker(page)).toBeVisible()
      await winShot(run, `mac-folder-picker-${tone}.png`)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await expect(noteMenu(page)).toHaveCount(0)
      // 插进文档
      const msg = chat(page).getByTestId('ai-msg').last()
      await msg.hover()
      await msg.getByTestId('ai-ans-acts').getByRole('button', { name: '插进文档' }).click()
      await expect(page.getByText('已插入《去冰岛之前》')).toBeVisible()
      await winShot(run, `mac-insert-${tone}.png`)
    } finally {
      await run.close()
    }
  })
}
