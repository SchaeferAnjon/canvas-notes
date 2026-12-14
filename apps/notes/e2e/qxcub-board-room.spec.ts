/**
 * 白板顶上那条不压右上角那组按钮（task-qxcub）：白板自己的 AI 提示条（「AI 正在改这块白板」）和「AI 正在编辑《…》」
 * 都放进白板顶上那一排，在右上角那组（消失笔、比例、收件箱）左边剩下的地方居中，放不下时字截短带省略号，「停止」完整、点得到。
 * 窗口 1440、1200、960 宽，左右两栏都开着，篇名很长。一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1），真点。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, sendButton, tabOn } from './app'

const LONG = '情绪识别论文第二轮实验的进度与计划和组会要讲的几件事情汇总'
const BOARD = '---\ntype: board\n---\n# 组会白板\n\n## 这周\n\n读完 SAGE。\n\n## 下周\n\n跑通切窗。\n'
const ai = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const slot = (page: Page) => page.locator('main.center > .cslot:not([hidden])')

async function send(page: Page, text: string) {
  const box = ai(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
}

/** 顶上那条和右上角每一颗按钮相不相交、「停止」完整不完整、点不点得到 */
function room(page: Page) {
  return slot(page).evaluate((s) => {
    const bar = [...s.querySelectorAll<HTMLElement>('[data-testid="ai-actbar"]')].find((b) => b.offsetParent !== null)
    if (!bar) return null
    const b = bar.getBoundingClientRect()
    const hit = (r: DOMRect) => r.left < b.right - 0.5 && r.right > b.left + 0.5 && r.top < b.bottom - 0.5 && r.bottom > b.top + 0.5
    const buttons = [...s.querySelectorAll<HTMLElement>('.db-top > .db-corner button, .db-top > .db-corner [role="button"]')].filter((x) => x.offsetParent !== null)
    const stop = bar.querySelector<HTMLElement>('.ai-stop')
    const sr = stop?.getBoundingClientRect()
    const at = sr ? document.elementFromPoint(sr.left + sr.width / 2, sr.top + sr.height / 2) : null
    const text = bar.querySelector<HTMLElement>('.ai-jump, .said')
    return {
      buttons: buttons.length,
      hits: buttons.filter((x) => hit(x.getBoundingClientRect())).map((x) => x.textContent?.trim() || x.getAttribute('aria-label') || '?'),
      stopWhole: !!stop && !!sr && sr.left >= b.left && sr.right <= b.right && stop.scrollWidth <= stop.clientWidth + 1,
      stopHit: !!stop && !!at && stop.contains(at),
      cut: !!text && text.scrollWidth > text.clientWidth + 1,
      w: Math.round(b.width),
    }
  })
}

test('白板顶上那条（白板自己的、「AI 正在编辑《…》」）在 1440、1200、960 宽、两边栏都开时不压右上角按钮，篇名截短，「停止」完整点得到', async () => {
  const gate = join(mkdtempSync(join(tmpdir(), 'cn-hold-')), '放行')
  const run = await launch({ '组会白板.md': BOARD, [`${LONG}.md`]: `# ${LONG}\n\n第一段。\n\n第二段。\n` }, { CN_AI_FAKE: '1', CN_FAKE_HOLD: gate })
  const { page, app, vault } = run
  const widths = [1440, 1200, 960] as const
  const size = async (w: number) => {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, 900), w)
    await page.waitForTimeout(700)
  }
  try {
    await page.keyboard.press('Meta+o')
    await page.keyboard.type('组会白板')
    await page.waitForTimeout(200)
    await page.keyboard.press('Enter')
    await expect(tabOn(page)).toHaveText('组会白板')
    await expect(slot(page).getByTestId('doc-board')).toBeVisible()
    await page.keyboard.press('Meta+j')
    await expect(page.locator('aside.side')).toBeVisible()
    await expect(ai(page)).toBeVisible()

    // 1. 白板自己的 AI 提示条：AI 改这块白板（还在答）
    rmSync(gate, { force: true })
    await send(page, `自己改文件「组会白板.md」「${BOARD}\n## 再下周\n\n写方法一节。\n」`)
    await expect(slot(page).getByTestId('ai-actbar')).toContainText('AI 正在改这块白板', { timeout: 15_000 })
    for (const w of widths) {
      await size(w)
      const r = await room(page)
      expect(r, `${w} 宽`).not.toBeNull()
      expect(r!.buttons, `${w} 宽：右上角有按钮`).toBeGreaterThan(1)
      expect(r!.hits, `${w} 宽：白板自己的提示条压到 ${r!.hits.join('、')}`).toEqual([])
      expect(r!.stopWhole, `${w} 宽：「停止」完整`).toBe(true)
      expect(r!.stopHit, `${w} 宽：「停止」点得到`).toBe(true)
    }
    writeFileSync(gate, '')
    await expect(sendButton(ai(page))).toBeVisible({ timeout: 20_000 })

    // 2. 「AI 正在编辑《…》」：白板开着，AI 改另一篇篇名很长的
    await size(1440)
    rmSync(gate, { force: true })
    await send(page, `自己改文件「${LONG}.md」「# ${LONG}\n\n第一段，改了。\n\n第二段。\n」`)
    await expect.poll(() => readFileSync(join(vault, `${LONG}.md`), 'utf8'), { timeout: 15_000 }).toContain('第一段，改了。')
    await expect(slot(page).getByTestId('ai-actbar')).toContainText('AI 正在编辑《', { timeout: 15_000 })
    for (const w of widths) {
      await size(w)
      const r = await room(page)
      expect(r, `${w} 宽`).not.toBeNull()
      expect(r!.hits, `${w} 宽：「AI 正在编辑《…》」压到 ${r!.hits.join('、')}`).toEqual([])
      expect(r!.stopWhole, `${w} 宽：「停止」完整`).toBe(true)
      expect(r!.stopHit, `${w} 宽：「停止」点得到`).toBe(true)
      // 篇名很长：窄的时候截短带省略号
      if (w < 1440) expect(r!.cut, `${w} 宽：篇名截短`).toBe(true)
    }
    // 窄的时候「停止」照样点得到：点了这一轮停下
    await slot(page).getByTestId('ai-actbar').getByRole('button', { name: /停止/ }).click()
    await expect(slot(page).getByTestId('ai-actbar')).toContainText(/停止/)
    writeFileSync(gate, '')
    await expect(sendButton(ai(page))).toBeVisible({ timeout: 20_000 })
    await expect(ai(page).getByTestId('ai-msg').last()).toContainText('已停止')
  } finally {
    await run.close()
  }
})
