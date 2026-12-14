/**
 * 中文标点挨着 ** 也能加粗（task-87ztb）：文档编辑器、AI 回答里「**下一步：**读」「**一半。**基础」画成加粗，** 不露出来；
 * 打开再保存文件一个字节不变。假 AI 照原样吐（CN_FAKE_SCRIPT），窗口不上屏（CN_E2E=1）。
 * 交付截图：CN_SHOTS=<目录> [CN_SHOT_TAG=修前|修后] npx playwright test e2e/87ztb-cjk-bold.spec.ts
 * 修前图拿 754fa5cc5 编好的那一份跑同一个脚本：CN_E2E_MAIN=<那一份>/out/main/index.js（修前只截图，不断言）
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, pane, type Running, sendButton } from './app'
import { CJK_BOLD, CJK_STRIKE, CM_KEEP, CM_KEEP_STRIKE } from '../../../packages/format/test/emphasis-samples'

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'
test.setTimeout(3 * 60_000)

/** 截图用的笔记：测试库自己写的字，各种标点都有 */
const NOTE = `# 进度与计划

**数据清洗做完了一半。**剩下的是缺失值和异常值。

**下一步：**读两篇综述，再定实验方案。

**为什么先读综述？**因为方法太多，先看全貌。

这周的重点是**「对照组」**的设计，**（暂定）**每组 30 人。

**问卷先过伦理审查！**不然不能发。

**说到底……**还是样本量的问题。

*注意，*斜体也一样：*先预约。*再去机房。

英文混排：**Note：**样本量按 power analysis 算，**foo**bar 照旧加粗。
`
/** NOTE 里该画成加粗、斜体的几处 */
const NOTE_BOLD = ['数据清洗做完了一半。', '下一步：', '为什么先读综述？', '「对照组」', '（暂定）', '问卷先过伦理审查！', '说到底……', 'Note：', 'foo']
const NOTE_EM = ['注意，', '先预约。']

/** 假 AI 的回答：同样几种写法，外加一句乘方（2 ** 3 ** 2，** 两边是空格，CommonMark 不算加粗） */
const ANSWER = `**结论：**这周先把数据清洗做完。

1. **下一步：**读两篇综述。
2. **为什么？**方法太多，先看全貌。
3. **「对照组」**每组 30 人，**（暂定）**。

**一句话总结……**样本量够了再发问卷。*注意，*先过伦理审查。

顺带一提：Python 里 2 ** 3 ** 2 等于 512。`
const ANSWER_BOLD = ['结论：', '下一步：', '为什么？', '「对照组」', '（暂定）', '一句话总结……']

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

function skin(name: string) {
  return (v: string) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: name, frame: 'b' } }))
  }
}

async function ask(page: Page, q: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  const n = await chat(page).getByTestId('ai-msg').count()
  await box.fill(q)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg')).toHaveCount(n + 1)
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
}

/** 窗口截一块（capturePage，两倍像素） */
async function winShot(run: Running, file: string, clip: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c)).toPNG().toString('base64'), clip)
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

/**
 * 文档里看得到的东西：CodeMirror 只画看得见的那几屏，从上往下滚一遍收齐。
 * lines 是每一行看得到的字，strong / em 是画成加粗、斜体的字（live-preview 的 cm-strong / cm-em，记号藏着）
 */
async function shown(page: Page) {
  const body = pane(page).locator('.body:has(.cm-editor)')
  const lines = new Set<string>()
  const strong = new Set<string>()
  const em = new Set<string>()
  const strike = new Set<string>()
  const max = await body.evaluate((e) => e.scrollHeight - e.clientHeight)
  for (let y = 0; ; y += 300) {
    await body.evaluate((e, top) => (e.scrollTop = top), Math.min(y, max))
    await page.waitForTimeout(150)
    const now = await pane(page)
      .locator('.cm-content')
      .evaluate((el) => ({
        lines: [...el.querySelectorAll('.cm-line')].map((e) => e.textContent ?? ''),
        strong: [...el.querySelectorAll('.cm-strong')].map((e) => e.textContent ?? ''),
        em: [...el.querySelectorAll('.cm-em')].map((e) => e.textContent ?? ''),
        strike: [...el.querySelectorAll('.cm-strike')].map((e) => e.textContent ?? ''),
      }))
    now.lines.forEach((l) => lines.add(l))
    now.strong.forEach((l) => strong.add(l))
    now.em.forEach((l) => em.add(l))
    now.strike.forEach((l) => strike.add(l))
    if (y >= max) break
  }
  await body.evaluate((e) => (e.scrollTop = 0))
  return { lines: [...lines], strong: [...strong], em: [...em], strike: [...strike] }
}

/** 光标不在正文里（记号只在光标那一行露出来） */
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

function fakeScript(answer = ANSWER) {
  const script = join(mkdtempSync(join(tmpdir(), 'cn-87ztb-')), 'script.json')
  writeFileSync(script, JSON.stringify([{ say: '这周的计划', steps: [{ say: answer }] }]))
  return script
}

test.describe('照用户的路走', () => {
  test.skip(!!SHOTS, '截图时只跑截图那一条')

  test('文档：中文标点挨着 ** 的加粗、斜体、挨着 ~~ 的删除线画出来，记号不露；CommonMark 原来的照旧；打开、⌘S、打字再删，文件一个字节不变', async () => {
    const md = `${NOTE}\n${CJK_BOLD.join('\n\n')}\n\n${CJK_STRIKE.join('\n\n')}\n\n${CM_KEEP.map((x) => `- ${x.md}`).join('\n')}\n${CM_KEEP_STRIKE.map((x) => `- ${x.md}`).join('\n')}\n`
    const run = await launch({ '进度与计划.md': md })
    const { page, vault } = run
    try {
      await openNote(page, '进度与计划')
      await blur(page)
      const { lines, strong, em, strike } = await shown(page)
      // 删除线：同样几种写法出删除线，~~ 不露；GFM 原来不算的照旧露着
      for (const st of CJK_STRIKE) expect(strike, st).toContain(st.slice(st.indexOf('~~') + 2, st.lastIndexOf('~~')))
      for (const { md: m, strike: on } of CM_KEEP_STRIKE) {
        if (on) expect(lines.some((l) => l.includes(m.replace(/~~/g, '')) && !l.includes('~')), m).toBe(true)
        else expect(lines.some((l) => l.includes(m)), m).toBe(true)
      }
      for (const b of [...NOTE_BOLD, ...CJK_BOLD.map((s) => s.slice(s.indexOf('**') + 2, s.lastIndexOf('**')))]) expect(strong, b).toContain(b)
      for (const e of NOTE_EM) expect(em).toContain(e)
      // 加粗是真的粗：字重 600 以上
      const weight = await pane(page).locator('.cm-content .cm-strong').first().evaluate((e) => Number(getComputedStyle(e).fontWeight))
      expect(weight).toBeGreaterThanOrEqual(600)
      // CommonMark 原来的几句照旧：加粗的 ** 藏起来，不加粗的原样露着
      for (const { md: m, bold } of CM_KEEP) {
        if (bold) expect(lines.some((l) => l.includes(m.replace(/\*\*/g, '')) && !l.includes('*')), m).toBe(true)
        else expect(lines.some((l) => l.includes(m)), m).toBe(true)
      }
      // 用户那两句、笔记里的两句：整行看得到的字里没有 *
      for (const head of ['数据清洗做完了一半。剩下', '下一步：读两篇', '离跑出第一组结果大概走了一半。基础够了', '下一步：读 14 ASCERTAIN']) {
        const l = lines.find((x) => x.startsWith(head))
        expect(l, head).toBeDefined()
        expect(l).not.toContain('*')
      }
      await page.screenshot({ path: 'test-results/87ztb-editor.png' })
      // 打开再保存：⌘S、打一个字再删、等自动保存，文件一个字节不变
      await pane(page).locator('.cm-line', { hasText: '下一步：读两篇' }).click()
      await page.keyboard.press('End')
      await page.keyboard.type('x')
      await page.keyboard.press('Backspace')
      await page.keyboard.press('Meta+s')
      await page.waitForTimeout(1500)
      expect(readFileSync(join(vault, '进度与计划.md'), 'utf8')).toBe(md)
    } finally {
      await run.close()
    }
  })

  test('AI 回答：中文标点挨着 ** 的加粗、挨着 ~~ 的删除线画出来，记号不露；2 ** 3 ** 2 照原样（不当加粗）', async () => {
    const run = await launch({ '进度与计划.md': NOTE }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: fakeScript(`${ANSWER}\n\n~~旧方案。~~换掉了。`), CN_FAKE_SAY_MS: '0' })
    const { page } = run
    try {
      await openNote(page, '进度与计划')
      await openAi(page)
      await ask(page, '这周的计划怎么排')
      const ans = chat(page).getByTestId('ai-msg').last()
      const bold = await ans.locator('.md b').evaluateAll((els) => els.map((e) => e.textContent ?? ''))
      expect(bold).toEqual(ANSWER_BOLD)
      expect(await ans.locator('.md i').evaluateAll((els) => els.map((e) => e.textContent ?? ''))).toEqual(['注意，'])
      const text = await ans.locator('.md').innerText()
      expect(text).toContain('2 ** 3 ** 2 等于 512')
      expect(text.replace('2 ** 3 ** 2', '')).not.toContain('*')
      expect(await ans.locator('.md s').evaluateAll((els) => els.map((e) => e.textContent ?? ''))).toEqual(['旧方案。'])
      expect(text).not.toContain('~')
      await page.screenshot({ path: 'test-results/87ztb-ai.png' })
    } finally {
      await run.close()
    }
  })
})

for (const [tone, skinName] of [
  ['浅色', 'mint'],
  ['深色', 'pine'],
] as const) {
  test(`交付截图（${tone}）`, async () => {
    test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
    mkdirSync(SHOTS!, { recursive: true })
    const run = await launch({ '进度与计划.md': NOTE }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: fakeScript(), CN_FAKE_SAY_MS: '0' }, skin(skinName))
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await page.waitForTimeout(300)
      await openNote(page, '进度与计划')
      await blur(page)
      const center = page.locator('main.center')
      const c = (await center.boundingBox())!
      await winShot(run, `编辑器-${TAG}-${tone}.png`, { x: Math.round(c.x), y: Math.round(c.y), width: Math.round(c.width), height: Math.min(560, Math.round(c.height)) })
      await openAi(page)
      await ask(page, '这周的计划怎么排')
      const col = page.locator('.win .dcol').filter({ has: page.getByTestId('dtab-ai') })
      const b = (await col.boundingBox())!
      await winShot(run, `AI回答-${TAG}-${tone}.png`, { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.min(640, Math.round(b.height)) })
    } finally {
      await run.close()
    }
  })
}
