// AI 读白板看得到手写、删和整篇替换有手写的白板先问（task-7e7ls）。12-13 用户让 AI 整理库，AI 只看 md，
// 把三块只有手写的白板当成空的删了（note_delete），事后才发现。照用户的路走：测试库里放一块只有手写的白板，
// 让 AI 读它（回答里知道有手写、拿到缩略图）；让 AI 删它、用命令行 rm 它、整篇盖掉它：都先问，点「拒绝」文件一点没变，点「允许…」才动。
// 没有手写的照旧直接删，不多问。一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1）、临时库。
// CN_SHOTS=<目录>：截交付页的图；CN_E2E_MAIN=<开发版 out/main/index.js> 跑修之前的样子（只跑第一条，看出它不问就删了）
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAi, sendButton } from './app'

const INK = readFileSync(join(__dirname, '../../apple/CanvasNotesUITests/Fixtures/ink-demo.ink'), 'utf8')
const STROKES = INK.split('\n').filter((l) => l.startsWith('{"id"')).length
const BOARD = '项目/study project 2/计划与调研/未命名白板.md'
const BOARD_MD = '---\ntype: board\ncolor: #5A8F8A\n---\n'
const INK_PATH = '附件/项目/study project 2/计划与调研/未命名白板/笔迹.ink'
const files = {
  [BOARD]: BOARD_MD,
  [INK_PATH]: INK,
  '项目/study project 2/计划与调研/第一条.md': '---\n状态: 未开始\n---\n',
  '项目/study project 2/计划与调研/小论文计划.md': '# 小论文计划\n\n读 ASCERTAIN。\n',
}
const SHOTS = process.env.CN_SHOTS ?? ''
const BEFORE = !!process.env.CN_E2E_MAIN

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const git = (vault: string, ...args: string[]) => execFileSync('git', ['-C', vault, ...args], { encoding: 'utf8' }).trim()

async function send(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
}
async function answered(page: Page) {
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
  return chat(page).getByTestId('ai-msg').last()
}
async function shot(page: Page, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.waitForTimeout(300)
  await chat(page).screenshot({ path: join(SHOTS, name) })
}
/** 白板和它的手写原样在：两个文件一个字节不差 */
function intact(vault: string) {
  expect(readFileSync(join(vault, BOARD), 'utf8')).toBe(BOARD_MD)
  expect(readFileSync(join(vault, INK_PATH), 'utf8')).toBe(INK)
}

test('让 AI 删一块只有手写的白板：先问；点「拒绝」两个文件一点没变；再说一次点「允许删除」才删，连手写一起进废纸篓、一次提交', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openAi(page)
    const head = git(vault, 'rev-parse', 'HEAD')
    await send(page, `删掉「${BOARD}」`)
    const msg = await answered(page)
    if (BEFORE) {
      // 修之前：一句不问就删了，手写跟着进了废纸篓
      await shot(page, 'before-删除.png')
      expect(existsSync(join(vault, INK_PATH))).toBe(false)
      return
    }
    await expect(msg.locator('.txt')).toHaveText(`要我删除《未命名白板》吗？上面有手写 ${STROKES} 笔`)
    await expect(msg.getByTestId('ai-step')).toHaveText([`等你点头：删除《未命名白板》（手写 ${STROKES} 笔）`])
    await expect(msg.getByTestId('ai-step')).toHaveClass(/\bask\b/)
    const bar = chat(page).getByTestId('ai-ask-bar')
    await expect(bar.locator('button')).toHaveText(['拒绝', '允许删除'])
    await shot(page, 'after-删除先问.png')
    intact(vault)
    // 点「拒绝」：AI 不做；两个文件原样，没有新提交
    await bar.getByRole('button', { name: '拒绝' }).click()
    await expect((await answered(page)).locator('.txt')).toHaveText('好，不做了。')
    intact(vault)
    expect(git(vault, 'rev-parse', 'HEAD')).toBe(head)
    expect(git(vault, 'status', '--porcelain')).toBe('')
    // 再说一次，点「允许删除」：AI 带 confirmed 再调，真删了，手写一起进了废纸篓，一次提交
    await send(page, `删掉「${BOARD}」`)
    await answered(page)
    await expect(bar.locator('button')).toHaveText(['拒绝', '允许删除'])
    await bar.getByRole('button', { name: '允许删除' }).click()
    await expect((await answered(page)).locator('.txt')).toContainText('移到了废纸篓', { timeout: 30_000 })
    expect(existsSync(join(vault, BOARD))).toBe(false)
    expect(existsSync(join(vault, INK_PATH))).toBe(false)
    expect(readdirSync(run.trash).some((f) => f.endsWith('未命名白板.md'))).toBe(true)
    expect(git(vault, 'log', '-1', '--format=%s')).toBe('AI：允许删除')
    expect(git(vault, 'show', '--name-status', '--format=', 'HEAD')).toContain(INK_PATH)
    // 没有手写、图片的（数据库里空的那条）：照旧直接删，不问
    await send(page, '删掉「项目/study project 2/计划与调研/第一条.md」')
    await expect((await answered(page)).locator('.txt')).toContainText('移到了废纸篓')
    await expect(bar).toHaveCount(0)
  } finally {
    await run.app.close()
  }
})

test('让 AI 读这块白板：回答里知道有手写几笔，拿到了一张缩略图', async () => {
  test.skip(BEFORE)
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await openAi(page)
    await send(page, `看白板「${BOARD}」`)
    const msg = await answered(page)
    await expect(msg.locator('.txt')).toHaveText(`这块白板上有 0 张卡，还有手写 ${STROKES} 笔，收到缩略图 1 张。`)
    await expect(msg.getByTestId('ai-step')).toHaveText(['看白板上有什么'])
    await shot(page, 'after-读白板.png')
  } finally {
    await run.app.close()
  }
})

test('全能模式下 AI 自己 rm、自己整篇写：先问；拒绝不动；允许才做', async () => {
  test.skip(BEFORE)
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openAi(page)
    await expect(chat(page).getByRole('switch', { name: '全能模式' })).toHaveAttribute('aria-checked', 'true')
    const bar = chat(page).getByTestId('ai-ask-bar')
    // 命令行 rm：步骤行是「等你点头」，没跑
    await send(page, `跑命令「rm '${BOARD}'」`)
    let msg = await answered(page)
    await expect(msg.locator('.txt')).toHaveText(`要我删除《未命名白板》吗？上面有手写 ${STROKES} 笔`)
    // 步骤行后面跟着那一行命令（等宽，和别的命令行步骤一样）
    await expect(msg.getByTestId('ai-step')).toHaveText([`等你点头：删除《未命名白板》（手写 ${STROKES} 笔）rm '${BOARD}'`])
    await expect(bar.locator('button')).toHaveText(['拒绝', '允许删除'])
    await shot(page, 'after-rm先问.png')
    intact(vault)
    await bar.getByRole('button', { name: '拒绝' }).click()
    await expect((await answered(page)).locator('.txt')).toHaveText('好，不做了。')
    intact(vault)
    // 整篇写（Claude Code 的 Write）：先问替换；拒绝不动
    await send(page, `自己写文件「${BOARD}」「# 整理好了」`)
    msg = await answered(page)
    await expect(msg.locator('.txt')).toHaveText(`要我整篇替换《未命名白板》吗？上面有手写 ${STROKES} 笔`)
    await expect(msg.getByTestId('ai-step')).toHaveText([new RegExp(`^等你点头：替换《未命名白板》（手写 ${STROKES} 笔）`)])
    await expect(bar.locator('button')).toHaveText(['拒绝', '允许替换'])
    await shot(page, 'after-整篇写先问.png')
    await bar.getByRole('button', { name: '拒绝' }).click()
    await answered(page)
    intact(vault)
    // 再来一次 rm，点「允许删除」：下一轮同一步放行，真删了
    await send(page, `跑命令「rm '${BOARD}'」`)
    await answered(page)
    await bar.getByRole('button', { name: '允许删除' }).click()
    await expect((await answered(page)).locator('.txt')).toHaveText('做好了。')
    expect(existsSync(join(vault, BOARD))).toBe(false)
    // 没有手写的：rm 照旧直接跑
    await send(page, "跑命令「rm '项目/study project 2/计划与调研/第一条.md'」")
    await expect((await answered(page)).locator('.txt')).toHaveText('跑好了。')
    expect(existsSync(join(vault, '项目/study project 2/计划与调研/第一条.md'))).toBe(false)
  } finally {
    await run.app.close()
  }
})
