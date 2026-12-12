// bug 一批 1125b 之 10：右栏 AI 顶上「这是在《s》问的 · 切到《情绪识别…》」，地方名只露一个字母（那一行排不开，名字只剩几像素）。
// 2026-12-12 起那一行去掉了（偏好「AI 看得到跟着眼前文档」）：在哪问的看对话胶囊，中间这篇写在「看得到」那一行，
// 「切换到《X》的 AI ⌥⌘J」「这页有 N 段对话 · 打开」在「看得到」⌄ 单子里。这里照旧守着名字露得出来：
// 换页后胶囊上的地方名露全（放不下的长名字截短带省略号、悬停看全），「看得到」写中间这篇、长了截短带省略号，
// 右栏拉到最窄（300）时这一行不出横向滚动，⌄ 单子里动作的字整句露出（折行，不截），点了切过去。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { launch, openNote, seenAct, seenActText, widenRight } from './app'

const SHOTS = '/private/tmp/canvas-notes-visual/162-bug一批1125b'
const LONG = '情绪识别与可穿戴生理信号多模态数据集调研笔记第二版'
const files = {
  'study project 2/study project 2.md': '# study project 2\n\n项目首页。\n',
  'study project 2/计划与调研/情绪识别论文清单.md': '# 情绪识别论文清单\n\n1. 第一篇。\n',
  [`study project 2/${LONG}.md`]: `# ${LONG}\n\n正文。\n`,
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

async function ask(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toHaveText('这是测试回答（Claude Code）。', { timeout: 15_000 })
}

/** 胶囊里地方名那一截：露出来的宽、整段要的宽 */
const pill = (page: Page) =>
  chat(page)
    .getByTestId('ai-conv')
    .locator('.t')
    .evaluate((el) => ({ shown: el.clientWidth, need: el.scrollWidth, text: el.textContent }))

/** 「看得到」那一行：名字露出来的宽、要的宽、省略号、整行有没有横向溢出、悬停全称 */
const seen = (page: Page) =>
  chat(page)
    .getByTestId('ai-sees')
    .evaluate((el) => {
      const nm = el.querySelector<HTMLElement>('.seen-nm')!
      const row = el.querySelector<HTMLElement>('.seen-row')!
      return {
        text: nm.textContent,
        shown: nm.clientWidth,
        need: nm.scrollWidth,
        ell: getComputedStyle(nm).textOverflow,
        spill: row.scrollWidth > row.clientWidth + 1,
        tip: el.querySelector('.seen-main')!.getAttribute('data-tip'),
      }
    })

/** ⌄ 单子里「切换到…」那一行：展开以后整句露没露出来（不截、不溢出） */
async function actFits(page: Page): Promise<boolean> {
  const strip = chat(page).getByTestId('ai-sees')
  await strip.locator('.seen-chev').click()
  const act = strip.getByTestId('ai-follow')
  await expect(act).toBeVisible()
  const fits = await act.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= el.closest('aside')!.getBoundingClientRect().right + 0.5)
  await strip.locator('.seen-chev').click()
  return fits
}

test('换页后胶囊上的地方名露全、「看得到」写中间这篇；右栏最窄时这一行不溢出、⌄ 单子里「切换到…」整句露出；名字长的截短带省略号，悬停看全；点「切换到…」切过去', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  mkdirSync(SHOTS, { recursive: true })
  try {
    await openNote(page, 'study project 2')
    await page.keyboard.press('Meta+j')
    await ask(page, '这个项目到哪一步了')

    // 1. 换到名字长的那篇（右栏默认宽）：右栏留着刚才那段，胶囊写那段的地方名，露全；「看得到」写这篇
    await openNote(page, '情绪识别论文清单')
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('study project 2')
    await expect(page.getByTestId('ai-away')).toHaveCount(0)
    await expect.poll(() => seenActText(chat(page))).toBe('切换到《情绪识别论文清单》的 AI ⌥⌘J')
    const a = await pill(page)
    console.log('胶囊', a)
    expect(a.text).toBe('study project 2')
    expect(a.need - a.shown).toBeLessThanOrEqual(1)
    const s1 = await seen(page)
    expect(s1).toMatchObject({ text: '情绪识别论文清单', tip: '文档 · 情绪识别论文清单', spill: false })
    expect(s1.need - s1.shown).toBeLessThanOrEqual(1)
    expect(await actFits(page)).toBe(true)
    await chat(page).screenshot({ path: `${SHOTS}/10-row.png` })

    // 2. 右栏拉到最窄（300，用户截图里那么宽）：胶囊名字露全；「看得到」不溢出；⌄ 单子里整句折行露出
    await widenRight(page, -200)
    await expect.poll(() => chat(page).evaluate((el) => el.clientWidth)).toBeLessThanOrEqual(310)
    const narrow = await pill(page)
    console.log('最窄', await chat(page).evaluate((el) => el.clientWidth), narrow)
    expect(narrow.need - narrow.shown).toBeLessThanOrEqual(1)
    expect((await seen(page)).spill).toBe(false)
    expect(await actFits(page)).toBe(true)
    await chat(page).screenshot({ path: `${SHOTS}/10-row-narrow.png` })

    // 3. 地方名特别长、这页有一段对话（还是最窄）：胶囊名字截短带省略号、至少露 5 个字；⌄ 单子里「这页有 1 段对话 · 打开 ⌥⌘J」
    await openNote(page, LONG)
    await page.keyboard.press('Alt+Meta+j')
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(LONG)
    await ask(page, '长名字这篇问一句')
    await openNote(page, 'study project 2')
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(LONG)
    const c = await pill(page)
    console.log('长名字', c)
    expect(c.text).toBe(LONG)
    expect(c.shown).toBeGreaterThanOrEqual(5 * 12)
    expect(c.need).toBeGreaterThan(c.shown)
    await expect(chat(page).getByTestId('ai-conv')).toHaveAttribute('aria-label', `对话：${LONG}`)
    await expect(chat(page).getByTestId('ai-sees').locator('.seen-main')).toHaveAttribute('data-tip', '文档 · study project 2')
    await expect.poll(() => seenActText(chat(page))).toBe('这页有 1 段对话 · 打开 ⌥⌘J')
    expect(await actFits(page)).toBe(true)
    await chat(page).screenshot({ path: `${SHOTS}/10-long.png` })

    // 4. 中间换成名字长的那篇、右栏最窄：「看得到」那句截短带省略号、悬停看全，不溢出
    await page.keyboard.press('Alt+Meta+j')
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('study project 2')
    await openNote(page, LONG)
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('study project 2')
    const s4 = await seen(page)
    console.log('长名字 看得到', s4)
    expect(s4).toMatchObject({ text: LONG, ell: 'ellipsis', spill: false, tip: `文档 · ${LONG}` })
    expect(s4.need).toBeGreaterThan(s4.shown)
    expect(s4.shown).toBeGreaterThanOrEqual(4 * 12)

    // 5. 真点「看得到」⌄ 单子里那一行：切到这页（长名字那篇）的对话
    await seenAct(chat(page))
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(LONG)
    await expect(chat(page).locator('.um')).toHaveText(['长名字这篇问一句'])
    await expect(chat(page).getByTestId('ai-follow')).toHaveCount(0)
  } finally {
    await run.close()
  }
})
